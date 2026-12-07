package com.omnimusic.extractor

import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import org.schabi.newpipe.extractor.Image
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.StreamingService
import org.schabi.newpipe.extractor.exceptions.ExtractionException
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException
import org.schabi.newpipe.extractor.localization.ContentCountry
import org.schabi.newpipe.extractor.localization.Localization
import org.schabi.newpipe.extractor.search.SearchInfo
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import java.io.IOException
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

private val SUPPORTED_SERVICES = listOf(
  "youtube",
  "soundcloud",
  "dailymotion",
  "bandcamp",
  "peertube",
  "mediaccc"
)

class OmniMusicExtractorModule : Module() {
  private val initialized = AtomicBoolean(false)
  private val httpClient: OkHttpClient by lazy { createSafeExtractorHttpClient() }

  private fun ensureNewPipeInitialized() {
    if (initialized.compareAndSet(false, true)) {
      NewPipe.init(
        SafeOkHttpDownloader(httpClient),
        Localization.DEFAULT,
        ContentCountry.DEFAULT
      )
    }
  }

  override fun definition() = ModuleDefinition {
    Name("OmniMusicExtractor")

    Function("isAvailable") {
      true
    }

    Function("getSupportedServices") {
      SUPPORTED_SERVICES
    }

    AsyncFunction("extractAudioStream") Coroutine { rawUrl: String ->
      withContext(Dispatchers.IO) {
        extractAudioStreamInternal(rawUrl)
      }
    }

    AsyncFunction("searchStreams") Coroutine { query: String, serviceKey: String, limit: Int ->
      withContext(Dispatchers.IO) {
        searchStreamsInternal(query, serviceKey, limit)
      }
    }
  }

  private fun extractAudioStreamInternal(rawUrl: String): Map<String, Any?> {
    val validatedUri = try {
      ExtractorSecurityValidator.validateHttpsUrl(rawUrl)
    } catch (ex: ExtractorSecurityException) {
      return failureResult(null, ex.code, ex.message)
    }
    val normalizedUrl = validatedUri.toString()

    // 1. Dailymotion native extractor (HLS audio variant + progressive fallback)
    if (DailymotionNativeExtractor.canHandle(normalizedUrl)) {
      return try {
        val dm = DailymotionNativeExtractor.extract(normalizedUrl, httpClient)
        if (dm.streamUrl == null) {
          failureResult("dailymotion", "METADATA_UNAVAILABLE", dm.errorMessage ?: "Stream unavailable")
        } else {
          mapOf(
            "ok" to true,
            "serviceKey" to "dailymotion",
            "contentId" to dm.videoId,
            "canonicalUrl" to dm.canonicalUrl,
            "title" to dm.title,
            "artist" to dm.artist,
            "thumbnailUrl" to dm.thumbnailUrl,
            "durationMs" to dm.durationMs,
            "streamUrl" to dm.streamUrl,
            "mimeType" to dm.mimeType,
            "bitrateKbps" to null,
            "deliveryMethod" to dm.deliveryMethod,
            "expiresAtIso" to ExtractorSecurityValidator.extractExpiryIsoFromUrl(dm.streamUrl),
            "errorCode" to null,
            "errorMessage" to null
          )
        }
      } catch (ex: ExtractorSecurityException) {
        failureResult("dailymotion", ex.code, ex.message)
      } catch (ex: IOException) {
        failureResult("dailymotion", "TIMEOUT_OR_OFFLINE", ex.message ?: "Network error")
      } catch (ex: Exception) {
        failureResult("dailymotion", "METADATA_UNAVAILABLE", ex.message ?: "Extraction failed")
      }
    }

    // 2. NewPipeExtractor services (YouTube, SoundCloud, Bandcamp, PeerTube, MediaCCC)
    return try {
      ensureNewPipeInitialized()
      val service = NewPipe.getServiceByUrl(normalizedUrl)
      val serviceKey = mapServiceToKey(service)
      val streamInfo = StreamInfo.getInfo(service, normalizedUrl)

      val candidates = mutableListOf<AudioStreamCandidate>()
      for (audio in streamInfo.audioStreams) {
        val url = if (audio.isUrl) audio.content else null
        if (!url.isNullOrBlank()) {
          candidates.add(
            AudioStreamCandidate(
              url = url,
              mimeType = audio.format?.mimeType,
              formatSuffix = audio.format?.suffix,
              bitrateKbps = audio.averageBitrate,
              deliveryMethod = audio.deliveryMethod.name,
              isAudioOnly = true
            )
          )
        }
      }

      // Live streams or HLS-only streams expose an HLS playlist URL
      val hlsUrl = streamInfo.hlsUrl
      if (!hlsUrl.isNullOrBlank()) {
        candidates.add(
          AudioStreamCandidate(
            url = hlsUrl,
            mimeType = "application/vnd.apple.mpegurl",
            formatSuffix = "m3u8",
            bitrateKbps = 128,
            deliveryMethod = "HLS",
            isAudioOnly = false
          )
        )
      }

      // Fallback to muxed video+audio progressive streams if audio-only list is empty
      for (video in streamInfo.videoStreams) {
        val url = if (video.isUrl) video.content else null
        if (!url.isNullOrBlank()) {
          candidates.add(
            AudioStreamCandidate(
              url = url,
              mimeType = video.format?.mimeType,
              formatSuffix = video.format?.suffix,
              bitrateKbps = 96,
              deliveryMethod = video.deliveryMethod.name,
              isAudioOnly = false
            )
          )
        }
      }

      val selected = AudioStreamSelector.selectBestStream(candidates)
        ?: return failureResult(serviceKey, "METADATA_UNAVAILABLE", "No playable audio stream found.")

      val durationMs = if (streamInfo.duration > 0) streamInfo.duration * 1000L else null
      val canonicalUrl = validateOptionalHttps(streamInfo.url) ?: normalizedUrl

      mapOf(
        "ok" to true,
        "serviceKey" to serviceKey,
        "contentId" to streamInfo.id?.takeIf { it.isNotBlank() },
        "canonicalUrl" to canonicalUrl,
        "title" to ExtractorSecurityValidator.sanitizeMetadataText(streamInfo.name),
        "artist" to ExtractorSecurityValidator.sanitizeMetadataText(streamInfo.uploaderName),
        "thumbnailUrl" to pickBestThumbnail(streamInfo.thumbnails),
        "durationMs" to durationMs,
        "streamUrl" to selected.url,
        "mimeType" to selected.mimeType,
        "bitrateKbps" to if (selected.bitrateKbps > 0) selected.bitrateKbps else null,
        "deliveryMethod" to selected.deliveryMethod,
        "expiresAtIso" to ExtractorSecurityValidator.extractExpiryIsoFromUrl(selected.url),
        "errorCode" to null,
        "errorMessage" to null
      )
    } catch (ex: ReCaptchaException) {
      failureResult(null, "METADATA_UNAVAILABLE", ex.message ?: "Provider rate limit / verification required")
    } catch (ex: ExtractionException) {
      failureResult(null, "UNSUPPORTED_PROVIDER", ex.message ?: "Unsupported or unextractable stream")
    } catch (ex: IOException) {
      failureResult(null, "TIMEOUT_OR_OFFLINE", ex.message ?: "Network error")
    } catch (ex: Exception) {
      failureResult(null, "METADATA_UNAVAILABLE", ex.message ?: "Extraction failed")
    }
  }

  private fun searchStreamsInternal(
    query: String,
    serviceKey: String,
    limit: Int
  ): Map<String, Any?> {
    val trimmed = query.trim()
    val normalizedKey = serviceKey.trim().lowercase(Locale.ROOT)
    if (trimmed.isEmpty()) {
      return mapOf(
        "ok" to true,
        "serviceKey" to normalizedKey,
        "items" to emptyList<Map<String, Any?>>(),
        "errorCode" to null,
        "errorMessage" to null
      )
    }

    val safeLimit = limit.coerceIn(1, 20)

    if (normalizedKey == "dailymotion") {
      return try {
        val dmItems = DailymotionNativeExtractor.search(trimmed, safeLimit, httpClient)
        mapOf(
          "ok" to true,
          "serviceKey" to "dailymotion",
          "items" to dmItems.map { item ->
            mapOf(
              "serviceKey" to "dailymotion",
              "contentId" to item.videoId,
              "url" to item.canonicalUrl,
              "title" to item.title,
              "artist" to item.artist,
              "thumbnailUrl" to item.thumbnailUrl,
              "durationMs" to item.durationMs
            )
          },
          "errorCode" to null,
          "errorMessage" to null
        )
      } catch (ex: IOException) {
        searchFailure("dailymotion", "TIMEOUT_OR_OFFLINE", ex.message ?: "Network error")
      } catch (ex: Exception) {
        searchFailure("dailymotion", "METADATA_UNAVAILABLE", ex.message ?: "Search failed")
      }
    }

    val service = resolveServiceByKey(normalizedKey)
      ?: return searchFailure(normalizedKey, "UNSUPPORTED_PROVIDER", "Unsupported search service: $normalizedKey")

    return try {
      ensureNewPipeInitialized()
      val queryHandler = service.searchQHFactory.fromQuery(trimmed)
      val searchInfo = SearchInfo.getInfo(service, queryHandler)
      val items = searchInfo.relatedItems
        .filterIsInstance<StreamInfoItem>()
        .take(safeLimit)
        .mapNotNull { item ->
          val itemUrl = validateOptionalHttps(item.url) ?: return@mapNotNull null
          val title = ExtractorSecurityValidator.sanitizeMetadataText(item.name) ?: return@mapNotNull null
          val durationMs = if (item.duration > 0) item.duration * 1000L else null
          mapOf(
            "serviceKey" to normalizedKey,
            "contentId" to extractContentIdHint(normalizedKey, itemUrl),
            "url" to itemUrl,
            "title" to title,
            "artist" to ExtractorSecurityValidator.sanitizeMetadataText(item.uploaderName),
            "thumbnailUrl" to pickBestThumbnail(item.thumbnails),
            "durationMs" to durationMs
          )
        }

      mapOf(
        "ok" to true,
        "serviceKey" to normalizedKey,
        "items" to items,
        "errorCode" to null,
        "errorMessage" to null
      )
    } catch (ex: ReCaptchaException) {
      searchFailure(normalizedKey, "METADATA_UNAVAILABLE", ex.message ?: "Rate limited")
    } catch (ex: IOException) {
      searchFailure(normalizedKey, "TIMEOUT_OR_OFFLINE", ex.message ?: "Network error")
    } catch (ex: Exception) {
      searchFailure(normalizedKey, "METADATA_UNAVAILABLE", ex.message ?: "Search failed")
    }
  }

  private fun mapServiceToKey(service: StreamingService): String {
    return when (service.serviceId) {
      ServiceList.YouTube.serviceId -> "youtube"
      ServiceList.SoundCloud.serviceId -> "soundcloud"
      ServiceList.Bandcamp.serviceId -> "bandcamp"
      ServiceList.PeerTube.serviceId -> "peertube"
      ServiceList.MediaCCC.serviceId -> "mediaccc"
      else -> service.serviceInfo.name.lowercase(Locale.ROOT)
    }
  }

  private fun resolveServiceByKey(serviceKey: String): StreamingService? {
    return when (serviceKey) {
      "youtube" -> ServiceList.YouTube
      "soundcloud" -> ServiceList.SoundCloud
      "bandcamp" -> ServiceList.Bandcamp
      "peertube" -> ServiceList.PeerTube
      "mediaccc" -> ServiceList.MediaCCC
      else -> null
    }
  }

  private fun pickBestThumbnail(thumbnails: List<Image>?): String? {
    if (thumbnails.isNullOrEmpty()) return null
    val valid = thumbnails.mapNotNull { img ->
      val safeUrl = validateOptionalHttps(img.url) ?: return@mapNotNull null
      val area = (img.width.coerceAtLeast(0).toLong()) * (img.height.coerceAtLeast(0).toLong())
      safeUrl to area
    }
    return valid.maxByOrNull { it.second }?.first ?: valid.lastOrNull()?.first
  }

  private fun extractContentIdHint(serviceKey: String, url: String): String? {
    return try {
      val uri = ExtractorSecurityValidator.validateHttpsUrl(url)
      when (serviceKey) {
        "youtube" -> {
          val query = uri.rawQuery.orEmpty()
          query.split('&')
            .firstOrNull { it.startsWith("v=") }
            ?.substringAfter("v=")
            ?.takeIf { it.length == 11 }
        }
        "soundcloud" -> {
          val segs = (uri.path ?: "").split('/').filter { it.isNotEmpty() }
          if (segs.size >= 2) "${segs[0]}/${segs[1]}" else null
        }
        else -> url
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun validateOptionalHttps(raw: String?): String? {
    if (raw.isNullOrBlank()) return null
    return try {
      ExtractorSecurityValidator.validateHttpsUrl(raw).toString()
    } catch (_: ExtractorSecurityException) {
      null
    }
  }

  private fun failureResult(
    serviceKey: String?,
    errorCode: String,
    errorMessage: String
  ): Map<String, Any?> {
    return mapOf(
      "ok" to false,
      "serviceKey" to serviceKey,
      "contentId" to null,
      "canonicalUrl" to null,
      "title" to null,
      "artist" to null,
      "thumbnailUrl" to null,
      "durationMs" to null,
      "streamUrl" to null,
      "mimeType" to null,
      "bitrateKbps" to null,
      "deliveryMethod" to null,
      "expiresAtIso" to null,
      "errorCode" to errorCode,
      "errorMessage" to errorMessage
    )
  }

  private fun searchFailure(
    serviceKey: String,
    errorCode: String,
    errorMessage: String
  ): Map<String, Any?> {
    return mapOf(
      "ok" to false,
      "serviceKey" to serviceKey,
      "items" to emptyList<Map<String, Any?>>(),
      "errorCode" to errorCode,
      "errorMessage" to errorMessage
    )
  }
}
