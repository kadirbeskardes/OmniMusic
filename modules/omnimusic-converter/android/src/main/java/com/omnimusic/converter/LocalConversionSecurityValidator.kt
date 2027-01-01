package com.omnimusic.converter

import java.io.File
import java.net.URI
import java.util.Locale

class ConversionSecurityException(
  val code: String,
  override val message: String
) : SecurityException(message)

data class ValidatedLocalSource(
  val uriString: String,
  val scheme: String,
  val filePath: String?
)

data class BatteryPolicyDecision(
  val warningCode: String,
  val allowedToProceed: Boolean,
  val requiresUserConfirmation: Boolean
)

object LocalConversionSecurityValidator {
  const val LARGE_FILE_THRESHOLD_BYTES: Long = 50L * 1024L * 1024L
  const val LARGE_FILE_THRESHOLD_DURATION_MS: Long = 15L * 60L * 1000L
  const val STORAGE_SAFETY_MARGIN_BYTES: Long = 32L * 1024L * 1024L
  const val MAX_ALLOWED_SOURCE_BYTES: Long = 2L * 1024L * 1024L * 1024L
  const val LOW_BATTERY_WARNING_PERCENT: Int = 15
  const val CRITICAL_BATTERY_BLOCK_PERCENT: Int = 5

  val SUPPORTED_OUTPUT_FORMATS: Set<String> = setOf("m4a_aac", "wav_pcm")
  val SUPPORTED_BITRATES_KBPS: Set<Int> = setOf(128, 192, 256, 320)
  val SUPPORTED_SAMPLE_RATES_HZ: Set<Int> = setOf(0, 44_100, 48_000)
  val SUPPORTED_CHANNEL_COUNTS: Set<Int> = setOf(0, 1, 2)

  private val FORBIDDEN_SOURCE_EXTENSIONS: Set<String> = setOf(
    ".apk",
    ".jks",
    ".keystore",
    ".p12",
    ".pem",
    ".key",
    ".db",
    ".sqlite",
    ".part",
    ".sh",
    ".exe"
  )

  private val FORBIDDEN_INTERNAL_SEGMENTS: List<String> = listOf(
    "/databases/",
    "/shared_prefs/",
    "/code_cache/",
    "/lib/"
  )

  fun validateLocalSourceUri(rawUri: String): ValidatedLocalSource {
    val trimmed = rawUri.trim()
    if (trimmed.isEmpty()) {
      throw ConversionSecurityException("INVALID_SOURCE_URI", "Source URI cannot be empty.")
    }
    if (trimmed.any { it == '\u0000' || it == '\r' || it == '\n' }) {
      throw ConversionSecurityException("INVALID_SOURCE_URI", "Control characters are forbidden in source URI.")
    }

    val parsed = try {
      URI(trimmed)
    } catch (ex: Exception) {
      throw ConversionSecurityException("INVALID_SOURCE_URI", "Malformed local source URI.")
    }

    val scheme = parsed.scheme?.lowercase(Locale.ROOT)
      ?: throw ConversionSecurityException("INVALID_SOURCE_URI", "Source URI must declare a scheme.")

    if (scheme != "file" && scheme != "content") {
      throw ConversionSecurityException(
        "REMOTE_TRACK_NOT_ELIGIBLE",
        "Only local file:// and content:// media URIs are permitted for conversion."
      )
    }

    if (scheme == "file") {
      val authority = parsed.rawAuthority
      if (!authority.isNullOrEmpty() && authority != "localhost") {
        throw ConversionSecurityException("INVALID_SOURCE_URI", "Remote authority not allowed in file:// URI.")
      }
      val path = parsed.path
        ?: throw ConversionSecurityException("INVALID_SOURCE_URI", "Missing path in file:// URI.")
      if (path.isEmpty() || path.contains("..") || path.contains('\\')) {
        throw ConversionSecurityException("INVALID_SOURCE_URI", "Path traversal is forbidden.")
      }

      val canonical = File(path).canonicalFile
      val lowerCanonical = canonical.path.lowercase(Locale.ROOT)
      if (FORBIDDEN_SOURCE_EXTENSIONS.any { lowerCanonical.endsWith(it) }) {
        throw ConversionSecurityException("UNSUPPORTED_FORMAT", "Source file extension is not permitted.")
      }
      if (FORBIDDEN_INTERNAL_SEGMENTS.any { lowerCanonical.contains(it) }) {
        throw ConversionSecurityException("INVALID_SOURCE_URI", "Internal application storage paths cannot be converted.")
      }

      return ValidatedLocalSource(
        uriString = canonical.toURI().toString(),
        scheme = "file",
        filePath = canonical.path
      )
    }

    val rawPath = parsed.rawPath.orEmpty()
    if (rawPath.contains("..") || rawPath.contains('\\')) {
      throw ConversionSecurityException("INVALID_SOURCE_URI", "Unsafe content:// URI path.")
    }
    val authority = parsed.authority.orEmpty()
    if (authority.isEmpty()) {
      throw ConversionSecurityException("INVALID_SOURCE_URI", "content:// URI must include a provider authority.")
    }

    return ValidatedLocalSource(
      uriString = trimmed,
      scheme = "content",
      filePath = null
    )
  }

  fun validateConversionOptions(
    outputFormat: String,
    bitrateKbps: Int,
    sampleRateHz: Int,
    channelCount: Int
  ) {
    if (!SUPPORTED_OUTPUT_FORMATS.contains(outputFormat)) {
      throw ConversionSecurityException("UNSUPPORTED_FORMAT", "Unsupported output format: $outputFormat")
    }
    if (outputFormat == "m4a_aac" && !SUPPORTED_BITRATES_KBPS.contains(bitrateKbps)) {
      throw ConversionSecurityException("UNSUPPORTED_FORMAT", "Unsupported AAC bitrate: $bitrateKbps")
    }
    if (!SUPPORTED_SAMPLE_RATES_HZ.contains(sampleRateHz)) {
      throw ConversionSecurityException("UNSUPPORTED_FORMAT", "Unsupported sample rate: $sampleRateHz")
    }
    if (!SUPPORTED_CHANNEL_COUNTS.contains(channelCount)) {
      throw ConversionSecurityException("UNSUPPORTED_FORMAT", "Unsupported channel count: $channelCount")
    }
  }

  fun sanitizeOutputStem(rawTitle: String): String {
    val stripped = rawTitle
      .trim()
      .replace(Regex("\\s+\\((?:M4A(?:\\s+\\d+\\s+kbps)?|WAV)\\)$", RegexOption.IGNORE_CASE), "")
    val normalized = stripped
      .replace(Regex("[^a-zA-Z0-9._-]+"), "_")
      .trim('_', '.')
    val bounded = if (normalized.length > 64) normalized.substring(0, 64).trimEnd('_', '.') else normalized
    return if (bounded.isEmpty()) "omnimusic_audio" else bounded
  }

  fun buildOutputFileName(
    rawTitle: String,
    outputFormat: String,
    bitrateKbps: Int,
    timestampMs: Long
  ): String {
    val stem = sanitizeOutputStem(rawTitle)
    return if (outputFormat == "wav_pcm") {
      "${stem}_pcm_${timestampMs}.wav"
    } else {
      "${stem}_${bitrateKbps}k_${timestampMs}.m4a"
    }
  }

  fun resolveConfinementPaths(
    outputRootDir: File,
    fileName: String,
    sourceCanonicalPath: String?
  ): Pair<File, File> {
    if (
      fileName.isEmpty() ||
      fileName.startsWith('.') ||
      fileName.contains('/') ||
      fileName.contains('\\') ||
      fileName.contains('\u0000') ||
      fileName.contains("..")
    ) {
      throw ConversionSecurityException("TRANSCODE_FAILED", "Unsafe converted output filename.")
    }

    val canonicalRoot = outputRootDir.canonicalFile
    val finalFile = File(canonicalRoot, fileName).canonicalFile
    val partFile = File(canonicalRoot, "$fileName.part").canonicalFile
    val rootPrefix = canonicalRoot.path + File.separator

    if (!finalFile.path.startsWith(rootPrefix) || !partFile.path.startsWith(rootPrefix)) {
      throw ConversionSecurityException("TRANSCODE_FAILED", "Converted file path escaped private storage.")
    }

    if (sourceCanonicalPath != null) {
      val sourceNormalized = File(sourceCanonicalPath).canonicalPath
      if (finalFile.path == sourceNormalized || partFile.path == sourceNormalized) {
        throw ConversionSecurityException("TRANSCODE_FAILED", "Conversion cannot overwrite original source file.")
      }
    }

    return finalFile to partFile
  }

  fun isLargeAudioConversion(sourceBytes: Long, durationMs: Long): Boolean {
    return sourceBytes >= LARGE_FILE_THRESHOLD_BYTES || durationMs >= LARGE_FILE_THRESHOLD_DURATION_MS
  }

  fun estimateRequiredOutputBytes(
    sourceBytes: Long,
    durationMs: Long,
    outputFormat: String,
    bitrateKbps: Int,
    sampleRateHz: Int,
    channelCount: Int
  ): Long {
    if (durationMs > 0L) {
      val seconds = durationMs / 1000.0
      if (outputFormat == "wav_pcm") {
        val rate = if (sampleRateHz > 0) sampleRateHz else 48_000
        val channels = if (channelCount > 0) channelCount else 2
        return kotlin.math.ceil(seconds * rate * channels * 2.0).toLong() + 44L
      }
      val bytesPerSec = (bitrateKbps * 1000.0) / 8.0
      return kotlin.math.ceil(seconds * bytesPerSec * 1.05).toLong() + 8192L
    }

    if (sourceBytes > 0L) {
      return if (outputFormat == "wav_pcm") {
        maxOf(512L * 1024L, kotlin.math.ceil(sourceBytes * 10.0).toLong())
      } else {
        maxOf(64L * 1024L, kotlin.math.ceil(sourceBytes * 1.15).toLong())
      }
    }

    return 16L * 1024L * 1024L
  }

  fun hasSufficientStorage(availableBytes: Long, estimatedOutputBytes: Long): Boolean {
    if (availableBytes <= 0L) {
      return false
    }
    val requiredWithMargin = estimatedOutputBytes + STORAGE_SAFETY_MARGIN_BYTES
    return availableBytes >= requiredWithMargin
  }

  fun evaluateBatteryPolicy(
    batteryLevelPercent: Int,
    isCharging: Boolean,
    isPowerSaveMode: Boolean,
    isLargeFile: Boolean,
    allowLowBatteryOverride: Boolean
  ): BatteryPolicyDecision {
    if (batteryLevelPercent < 0) {
      return if (isPowerSaveMode && !isCharging) {
        BatteryPolicyDecision(
          warningCode = "POWER_SAVE_ACTIVE",
          allowedToProceed = allowLowBatteryOverride || !isLargeFile,
          requiresUserConfirmation = isLargeFile && !allowLowBatteryOverride
        )
      } else {
        BatteryPolicyDecision(
          warningCode = "NONE",
          allowedToProceed = true,
          requiresUserConfirmation = false
        )
      }
    }

    if (!isCharging && batteryLevelPercent <= CRITICAL_BATTERY_BLOCK_PERCENT) {
      return BatteryPolicyDecision(
        warningCode = "CRITICAL_BATTERY",
        allowedToProceed = false,
        requiresUserConfirmation = false
      )
    }

    if (!isCharging && batteryLevelPercent <= LOW_BATTERY_WARNING_PERCENT) {
      return BatteryPolicyDecision(
        warningCode = "LOW_BATTERY",
        allowedToProceed = allowLowBatteryOverride,
        requiresUserConfirmation = !allowLowBatteryOverride
      )
    }

    if (isPowerSaveMode && !isCharging) {
      return BatteryPolicyDecision(
        warningCode = "POWER_SAVE_ACTIVE",
        allowedToProceed = allowLowBatteryOverride || !isLargeFile,
        requiresUserConfirmation = isLargeFile && !allowLowBatteryOverride
      )
    }

    return BatteryPolicyDecision(
      warningCode = "NONE",
      allowedToProceed = true,
      requiresUserConfirmation = false
    )
  }
}
