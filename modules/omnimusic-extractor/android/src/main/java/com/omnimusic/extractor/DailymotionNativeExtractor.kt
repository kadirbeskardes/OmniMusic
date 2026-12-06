package com.omnimusic.extractor

import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.Locale

data class DailymotionParsedMetadata(
  val videoId: String,
  val canonicalUrl: String,
  val title: String?,
  val artist: String?,
  val thumbnailUrl: String?,
  val durationMs: Long?,
  val streamUrl: String?,
  val mimeType: String?,
  val deliveryMethod: String?,
  val errorMessage: String?
)

data class DailymotionSearchItem(
  val videoId: String,
  val canonicalUrl: String,
  val title: String,
  val artist: String?,
  val thumbnailUrl: String?,
  val durationMs: Long?
)

/**
 * Pure Kotlin + OkHttp extractor for Dailymotion public video/audio streams and catalog search.
 * Resolves HLS (.m3u8) audio-only variants when present in the master playlist, falling back to
 * the master HLS playlist or progressive MP4 stream for ExoPlayer playback.
 */
object DailymotionNativeExtractor {
  private val VIDEO_ID_REGEX = Regex("^[a-zA-Z0-9]{5,12}$")
  private val ALLOWED_HOSTS = setOf("dailymotion.com", "www.dailymotion.com", "dai.ly")
  private val METADATA_HOSTS = listOf("www.dailymotion.com", "dailymotion.com")
  private val API_HOSTS = listOf("api.dailymotion.com")
  private val HLS_AUDIO_URI_REGEX = Regex("""#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*URI="([^"]+)"""")
  private val HLS_DEFAULT_AUDIO_URI_REGEX =
    Regex("""#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*DEFAULT=YES[^\n]*URI="([^"]+)"""")

  fun canHandle(url: String): Boolean {
    return try {
      val uri = ExtractorSecurityValidator.validateHttpsUrl(url)
      val host = uri.host?.lowercase(Locale.ROOT) ?: return false
      ALLOWED_HOSTS.contains(host)
    } catch (_: ExtractorSecurityException) {
      false
    }
  }

  fun extractVideoId(rawUrl: String): String? {
    val uri = try {
      ExtractorSecurityValidator.validateHttpsUrl(rawUrl)
    } catch (_: ExtractorSecurityException) {
      return null
    }
    val host = uri.host?.lowercase(Locale.ROOT) ?: return null
    if (!ALLOWED_HOSTS.contains(host)) {
      return null
    }
    val segments = (uri.path ?: "").split('/').filter { it.isNotEmpty() }
    val candidate = when {
      host == "dai.ly" -> segments.firstOrNull()
      segments.size >= 2 && (segments[0] == "video" || segments[0] == "embed") -> {
        if (segments[0] == "embed" && segments.getOrNull(1) == "video") {
          segments.getOrNull(2)
        } else {
          segments.getOrNull(1)
        }
      }
      else -> null
    }
    return if (candidate != null && VIDEO_ID_REGEX.matches(candidate)) candidate else null
  }

  fun parsePlayerMetadataJson(videoId: String, jsonText: String): DailymotionParsedMetadata {
    val canonicalUrl = "https://www.dailymotion.com/video/$videoId"
    val root = JSONObject(jsonText)

    val errorObj = root.optJSONObject("error")
    if (errorObj != null) {
      val msg = ExtractorSecurityValidator.sanitizeMetadataText(
        errorObj.optString("title").ifBlank { errorObj.optString("message") }
      ) ?: "Dailymotion video is unavailable."
      return DailymotionParsedMetadata(
        videoId = videoId,
        canonicalUrl = canonicalUrl,
        title = null,
        artist = null,
        thumbnailUrl = null,
        durationMs = null,
        streamUrl = null,
        mimeType = null,
        deliveryMethod = null,
        errorMessage = msg
      )
    }

    val title = ExtractorSecurityValidator.sanitizeMetadataText(root.optString("title"))
    val ownerObj = root.optJSONObject("owner")
    val artist = ExtractorSecurityValidator.sanitizeMetadataText(
      ownerObj?.optString("screenname").takeIf { !it.isNullOrBlank() }
        ?: ownerObj?.optString("username")
    )

    val durationSec = root.optDouble("duration", -1.0)
    val durationMs = if (durationSec > 0 && durationSec.isFinite()) {
      (durationSec * 1000.0).toLong()
    } else {
      null
    }

    val postersObj = root.optJSONObject("posters")
    val rawThumb = postersObj?.optString("720").takeIf { !it.isNullOrBlank() }
      ?: postersObj?.optString("480").takeIf { !it.isNullOrBlank() }
      ?: postersObj?.optString("240").takeIf { !it.isNullOrBlank() }
      ?: root.optString("filmstrip_60_url").takeIf { it.isNotBlank() }
    val thumbnailUrl = rawThumb?.let { validateOptionalHttps(it) }

    val qualitiesObj = root.optJSONObject("qualities")
    var chosenStreamUrl: String? = null
    var chosenMimeType: String? = null
    var chosenDelivery: String? = null

    if (qualitiesObj != null) {
      // 1. Prefer HLS master manifest under "auto" (contains adaptive audio track)
      val autoArr = qualitiesObj.optJSONArray("auto")
      val hlsCandidate = findStreamInQualityArray(autoArr, preferHls = true)
      if (hlsCandidate != null) {
        chosenStreamUrl = hlsCandidate.first
        chosenMimeType = hlsCandidate.second
        chosenDelivery = "HLS"
      }

      // 2. Fallback to lowest-bandwidth progressive MP4 if HLS is absent (saves data for audio playback)
      if (chosenStreamUrl == null) {
        val preferredOrder = listOf("240", "380", "480", "720", "1080", "auto")
        for (qualityKey in preferredOrder) {
          val arr = qualitiesObj.optJSONArray(qualityKey) ?: continue
          val candidate = findStreamInQualityArray(arr, preferHls = false)
          if (candidate != null) {
            chosenStreamUrl = candidate.first
            chosenMimeType = candidate.second
            chosenDelivery = if (candidate.second.contains("mpegurl", ignoreCase = true)) {
              "HLS"
            } else {
              "PROGRESSIVE_HTTP"
            }
            break
          }
        }
      }
    }

    return DailymotionParsedMetadata(
      videoId = videoId,
      canonicalUrl = canonicalUrl,
      title = title,
      artist = artist,
      thumbnailUrl = thumbnailUrl,
      durationMs = durationMs,
      streamUrl = chosenStreamUrl,
      mimeType = chosenMimeType,
      deliveryMethod = chosenDelivery,
      errorMessage = if (chosenStreamUrl == null) "No playable audio/HLS stream found." else null
    )
  }

  /**
   * Inspects an HLS master playlist for a dedicated audio-only rendition (#EXT-X-MEDIA:TYPE=AUDIO).
   * Resolves relative URIs safely against the master manifest URL.
   */
  fun extractAudioVariantFromHlsMaster(masterPlaylistText: String, masterPlaylistUrl: String): String? {
    val match = HLS_DEFAULT_AUDIO_URI_REGEX.find(masterPlaylistText)
      ?: HLS_AUDIO_URI_REGEX.find(masterPlaylistText)
      ?: return null
    val rawUri = match.groupValues.getOrNull(1)?.trim() ?: return null
    if (rawUri.isEmpty()) {
      return null
    }
    return try {
      val resolved = URI(masterPlaylistUrl).resolve(rawUri).toString()
      ExtractorSecurityValidator.validateHttpsUrl(resolved).toString()
    } catch (_: Exception) {
      null
    }
  }

  fun parseSearchResponseJson(jsonText: String): List<DailymotionSearchItem> {
    val root = JSONObject(jsonText)
    val list = root.optJSONArray("list") ?: return emptyList()
    val results = mutableListOf<DailymotionSearchItem>()
    for (index in 0 until list.length()) {
      val item = list.optJSONObject(index) ?: continue
      val id = item.optString("id").trim()
      if (!VIDEO_ID_REGEX.matches(id)) continue
      val title = ExtractorSecurityValidator.sanitizeMetadataText(item.optString("title")) ?: continue
      val artist = ExtractorSecurityValidator.sanitizeMetadataText(
        item.optString("owner.screenname").ifBlank { item.optString("owner.username") }
      )
      val durationSec = item.optDouble("duration", -1.0)
      val durationMs = if (durationSec > 0 && durationSec.isFinite()) {
        (durationSec * 1000.0).toLong()
      } else {
        null
      }
      val thumb = validateOptionalHttps(
        item.optString("thumbnail_480_url").ifBlank { item.optString("thumbnail_240_url") }
      )
      results.add(
        DailymotionSearchItem(
          videoId = id,
          canonicalUrl = "https://www.dailymotion.com/video/$id",
          title = title,
          artist = artist,
          thumbnailUrl = thumb,
          durationMs = durationMs
        )
      )
    }
    return results
  }

  fun extract(url: String, client: OkHttpClient): DailymotionParsedMetadata {
    val videoId = extractVideoId(url)
      ?: throw ExtractorSecurityException("INVALID_URL", "Invalid Dailymotion video URL.")
    val metadataUrl = "https://www.dailymotion.com/player/metadata/video/$videoId"
    ExtractorSecurityValidator.validateHttpsUrl(metadataUrl, METADATA_HOSTS)

    val req = Request.Builder()
      .url(metadataUrl)
      .header("Accept", "application/json")
      .header("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/128.0.0.0 Mobile Safari/537.36")
      .build()

    val bodyText = client.newCall(req).execute().use { resp ->
      val finalUrl = resp.request.url.toString()
      ExtractorSecurityValidator.validateHttpsUrl(finalUrl, METADATA_HOSTS)
      if (!resp.isSuccessful) {
        throw ExtractorSecurityException("METADATA_UNAVAILABLE", "Dailymotion HTTP ${resp.code}")
      }
      resp.body?.string() ?: throw ExtractorSecurityException("METADATA_UNAVAILABLE", "Empty response")
    }

    val parsed = parsePlayerMetadataJson(videoId, bodyText)
    val masterUrl = parsed.streamUrl
    if (masterUrl != null && parsed.deliveryMethod == "HLS") {
      // Opportunistically resolve dedicated audio-only HLS rendition to save bandwidth
      val audioOnlyUrl = runCatching {
        ExtractorSecurityValidator.validateHttpsUrl(masterUrl)
        val hlsReq = Request.Builder()
          .url(masterUrl)
          .header("Accept", "application/vnd.apple.mpegurl, text/plain")
          .build()
        client.newCall(hlsReq).execute().use { hlsResp ->
          if (!hlsResp.isSuccessful) return@use null
          val playlistText = hlsResp.body?.string() ?: return@use null
          extractAudioVariantFromHlsMaster(playlistText, hlsResp.request.url.toString())
        }
      }.getOrNull()

      if (audioOnlyUrl != null) {
        return parsed.copy(streamUrl = audioOnlyUrl)
      }
    }

    return parsed
  }

  fun search(query: String, limit: Int, client: OkHttpClient): List<DailymotionSearchItem> {
    val trimmed = query.trim()
    if (trimmed.isEmpty()) return emptyList()
    val safeLimit = limit.coerceIn(1, 20)
    val encoded = URLEncoder.encode(trimmed, StandardCharsets.UTF_8.name())
    val searchUrl =
      "https://api.dailymotion.com/videos?search=$encoded&fields=id,title,owner.screenname,duration,thumbnail_480_url&limit=$safeLimit"
    ExtractorSecurityValidator.validateHttpsUrl(searchUrl, API_HOSTS)

    val req = Request.Builder()
      .url(searchUrl)
      .header("Accept", "application/json")
      .build()

    val bodyText = client.newCall(req).execute().use { resp ->
      ExtractorSecurityValidator.validateHttpsUrl(resp.request.url.toString(), API_HOSTS)
      if (!resp.isSuccessful) {
        throw ExtractorSecurityException("METADATA_UNAVAILABLE", "Dailymotion search HTTP ${resp.code}")
      }
      resp.body?.string() ?: return emptyList()
    }
    return parseSearchResponseJson(bodyText)
  }

  private fun findStreamInQualityArray(
    arr: JSONArray?,
    preferHls: Boolean
  ): Pair<String, String>? {
    if (arr == null) return null
    for (index in 0 until arr.length()) {
      val entry = arr.optJSONObject(index) ?: continue
      val mimeType = entry.optString("type").trim()
      val rawUrl = entry.optString("url").trim()
      val validUrl = validateOptionalHttps(rawUrl) ?: continue
      val isHls = mimeType.contains("mpegurl", ignoreCase = true) ||
        validUrl.contains(".m3u8", ignoreCase = true)
      if (preferHls && !isHls) {
        continue
      }
      return validUrl to mimeType.ifEmpty { if (isHls) "application/vnd.apple.mpegurl" else "video/mp4" }
    }
    return null
  }

  private fun validateOptionalHttps(raw: String?): String? {
    if (raw.isNullOrBlank()) return null
    return try {
      ExtractorSecurityValidator.validateHttpsUrl(raw).toString()
    } catch (_: ExtractorSecurityException) {
      null
    }
  }
}
