package com.omnimusic.extractor

import java.util.Locale

data class AudioStreamCandidate(
  val url: String,
  val mimeType: String?,
  val formatSuffix: String?,
  val bitrateKbps: Int,
  val deliveryMethod: String,
  val isAudioOnly: Boolean
)

/**
 * Selects the best ExoPlayer-compatible HTTPS audio stream from extracted candidates.
 * Prefers progressive audio-only streams (M4A/AAC, WebM/Opus, MP3), then HLS audio,
 * then progressive muxed fallback if audio-only streams are unavailable.
 */
object AudioStreamSelector {

  private fun deliveryPriority(deliveryMethod: String): Int {
    return when (deliveryMethod.uppercase(Locale.ROOT)) {
      "PROGRESSIVE_HTTP" -> 300
      "HLS" -> 200
      "DASH" -> 100
      else -> 0
    }
  }

  private fun formatPriority(mimeType: String?, formatSuffix: String?): Int {
    val mime = mimeType?.lowercase(Locale.ROOT).orEmpty()
    val suffix = formatSuffix?.lowercase(Locale.ROOT).orEmpty()
    return when {
      mime.contains("mp4") || mime.contains("m4a") || suffix == "m4a" -> 40
      mime.contains("webm") || mime.contains("opus") || suffix == "webm" || suffix == "opus" -> 35
      mime.contains("mpeg") || mime.contains("mp3") || suffix == "mp3" -> 30
      mime.contains("ogg") || suffix == "ogg" -> 25
      mime.contains("mpegurl") || suffix == "m3u8" -> 20
      else -> 10
    }
  }

  fun selectBestStream(candidates: List<AudioStreamCandidate>): AudioStreamCandidate? {
    val validCandidates = candidates.filter { candidate ->
      val trimmed = candidate.url.trim()
      if (trimmed.isEmpty()) {
        return@filter false
      }
      // Exclude non-playable delivery methods (e.g. TORRENT)
      if (deliveryPriority(candidate.deliveryMethod) <= 0) {
        return@filter false
      }
      try {
        ExtractorSecurityValidator.validateHttpsUrl(trimmed)
        true
      } catch (_: ExtractorSecurityException) {
        false
      }
    }

    if (validCandidates.isEmpty()) {
      return null
    }

    val audioOnly = validCandidates.filter { it.isAudioOnly }
    val pool = if (audioOnly.isNotEmpty()) audioOnly else validCandidates

    // Prefer direct progressive HTTP or HLS streams over raw DASH segments that require manifest synthesis.
    val exoPlayable = pool.filter {
      val method = it.deliveryMethod.uppercase(Locale.ROOT)
      method == "PROGRESSIVE_HTTP" || method == "HLS"
    }
    val targetPool = if (exoPlayable.isNotEmpty()) exoPlayable else pool

    return targetPool.maxWithOrNull(
      compareBy<AudioStreamCandidate>(
        { deliveryPriority(it.deliveryMethod) },
        { it.bitrateKbps.coerceIn(0, 320) },
        { formatPriority(it.mimeType, it.formatSuffix) }
      )
    )
  }
}
