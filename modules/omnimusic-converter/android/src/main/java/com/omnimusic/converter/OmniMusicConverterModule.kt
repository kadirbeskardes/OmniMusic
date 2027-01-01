package com.omnimusic.converter

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.MediaCodecInfo
import android.net.Uri
import android.os.BatteryManager
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.StatFs
import android.provider.OpenableColumns
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.ChannelMixingAudioProcessor
import androidx.media3.common.audio.ChannelMixingMatrix
import androidx.media3.common.audio.SonicAudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.transformer.AudioEncoderSettings
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.InAppMp4Muxer
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlin.coroutines.resume

private const val CONVERTED_AUDIO_DIR_NAME = "converted-audio"
private const val PROGRESS_POLL_INTERVAL_MS = 150L
private const val CONVERSION_WAKELOCK_TIMEOUT_MS = 30L * 60L * 1000L
private val SUPPORTED_OUTPUT_FORMATS = listOf("m4a_aac", "wav_pcm")

class InspectConversionOptions : Record {
  @Field
  var sourceUri: String = ""

  @Field
  var outputFormat: String = "m4a_aac"

  @Field
  var bitrateKbps: Int = 192

  @Field
  var durationMs: Long = 0L
}

class ConvertAudioOptions : Record {
  @Field
  var sourceUri: String = ""

  @Field
  var outputTitle: String = "OmniMusic Audio"

  @Field
  var outputFormat: String = "m4a_aac"

  @Field
  var bitrateKbps: Int = 192

  @Field
  var sampleRateHz: Int = 0

  @Field
  var channelCount: Int = 0

  @Field
  var durationMs: Long = 0L

  @Field
  var allowLowBatteryOverride: Boolean = false
}

private data class DevicePowerSnapshot(
  val batteryLevelPercent: Int,
  val isCharging: Boolean,
  val isPowerSaveMode: Boolean
)

@OptIn(UnstableApi::class)
class OmniMusicConverterModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val conversionInFlight = AtomicBoolean(false)
  private val cancelRequested = AtomicBoolean(false)
  private val activeTransformer = AtomicReference<Transformer?>(null)
  private val activePartFile = AtomicReference<File?>(null)
  private val activeFinalFile = AtomicReference<File?>(null)

  override fun definition() = ModuleDefinition {
    Name("OmniMusicConverter")

    Events("conversionProgress")

    Function("isAvailable") {
      true
    }

    Function("getSupportedOutputFormats") {
      SUPPORTED_OUTPUT_FORMATS
    }

    AsyncFunction("inspectConversionEnvironment") Coroutine { options: InspectConversionOptions ->
      withContext(Dispatchers.IO) {
        inspectEnvironmentInternal(options)
      }
    }

    AsyncFunction("convertLocalAudio") Coroutine { options: ConvertAudioOptions ->
      convertLocalAudioInternal(options)
    }

    Function("cancelConversion") {
      requestCancelActiveConversion()
    }

    AsyncFunction("cleanupStagedConversions").Coroutine<Boolean> {
      withContext(Dispatchers.IO) {
        cleanupStagedPartFiles()
      }
    }

    AsyncFunction("deleteConvertedFile") Coroutine { fileUri: String ->
      withContext(Dispatchers.IO) {
        deleteConvertedFileInternal(fileUri)
      }
    }

    OnDestroy {
      requestCancelActiveConversion()
    }
  }

  private fun ensureConvertedOutputDir(): File {
    val dir = File(context.filesDir, CONVERTED_AUDIO_DIR_NAME)
    if (!dir.exists()) {
      dir.mkdirs()
    }
    return dir.canonicalFile
  }

  private fun resolveSourceBytes(validated: ValidatedLocalSource): Long {
    if (validated.scheme == "file") {
      val path = validated.filePath ?: return -1L
      val file = File(path)
      if (!file.exists() || !file.isFile || !file.canRead()) {
        return -1L
      }
      return file.length()
    }

    val uri = Uri.parse(validated.uriString)
    val resolver = context.contentResolver
    try {
      resolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) {
          val col = cursor.getColumnIndex(OpenableColumns.SIZE)
          if (col >= 0 && !cursor.isNull(col)) {
            val size = cursor.getLong(col)
            if (size >= 0L) {
              return size
            }
          }
        }
      }
    } catch (_: Exception) {
    }

    return try {
      resolver.openAssetFileDescriptor(uri, "r")?.use { afd ->
        afd.length
      } ?: -1L
    } catch (_: Exception) {
      -1L
    }
  }

  private fun verifyContentUriReadable(validated: ValidatedLocalSource): Boolean {
    if (validated.scheme == "file") {
      val path = validated.filePath ?: return false
      val file = File(path)
      return file.exists() && file.isFile && file.canRead() && file.length() > 0L
    }
    return try {
      context.contentResolver.openAssetFileDescriptor(Uri.parse(validated.uriString), "r")?.use {
        true
      } ?: false
    } catch (_: Exception) {
      false
    }
  }

  private fun readDevicePowerSnapshot(): DevicePowerSnapshot {
    val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
    val isPowerSaveMode = powerManager?.isPowerSaveMode == true

    val batteryIntent = try {
      context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    } catch (_: Exception) {
      null
    }

    val plugged = batteryIntent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
    val status = batteryIntent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
    val isCharging =
      plugged > 0 ||
        status == BatteryManager.BATTERY_STATUS_CHARGING ||
        status == BatteryManager.BATTERY_STATUS_FULL

    val batteryManager = context.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
    val capacity = batteryManager?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
    val normalizedLevel =
      if (capacity in 0..100) {
        capacity
      } else {
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        if (level >= 0 && scale > 0) ((level * 100) / scale).coerceIn(0, 100) else -1
      }

    return DevicePowerSnapshot(
      batteryLevelPercent = normalizedLevel,
      isCharging = isCharging,
      isPowerSaveMode = isPowerSaveMode
    )
  }

  private fun readAvailableStorageBytes(outputDir: File): Long {
    return try {
      val stat = StatFs(outputDir.path)
      stat.availableBytes
    } catch (_: Exception) {
      0L
    }
  }

  private fun inspectEnvironmentInternal(options: InspectConversionOptions): Map<String, Any?> {
    val validated = try {
      LocalConversionSecurityValidator.validateConversionOptions(
        outputFormat = options.outputFormat,
        bitrateKbps = options.bitrateKbps,
        sampleRateHz = 0,
        channelCount = 0
      )
      LocalConversionSecurityValidator.validateLocalSourceUri(options.sourceUri)
    } catch (ex: ConversionSecurityException) {
      return inspectErrorResult(ex.code, ex.message)
    }

    if (!verifyContentUriReadable(validated)) {
      return inspectErrorResult("SOURCE_NOT_FOUND", "Local source audio file could not be read.")
    }

    val sourceBytes = resolveSourceBytes(validated).coerceAtLeast(0L)
    if (sourceBytes > LocalConversionSecurityValidator.MAX_ALLOWED_SOURCE_BYTES) {
      return inspectErrorResult("UNSUPPORTED_FORMAT", "Source audio file exceeds maximum 2 GB limit.")
    }

    val outputDir = ensureConvertedOutputDir()
    val availableBytes = readAvailableStorageBytes(outputDir)
    val estimatedOutputBytes = LocalConversionSecurityValidator.estimateRequiredOutputBytes(
      sourceBytes = sourceBytes,
      durationMs = options.durationMs,
      outputFormat = options.outputFormat,
      bitrateKbps = options.bitrateKbps,
      sampleRateHz = 0,
      channelCount = 0
    )
    val sufficientStorage =
      LocalConversionSecurityValidator.hasSufficientStorage(availableBytes, estimatedOutputBytes)
    val isLargeFile =
      LocalConversionSecurityValidator.isLargeAudioConversion(sourceBytes, options.durationMs)
    val power = readDevicePowerSnapshot()
    val batteryPolicy = LocalConversionSecurityValidator.evaluateBatteryPolicy(
      batteryLevelPercent = power.batteryLevelPercent,
      isCharging = power.isCharging,
      isPowerSaveMode = power.isPowerSaveMode,
      isLargeFile = isLargeFile,
      allowLowBatteryOverride = true
    )

    val errorCode = when {
      !sufficientStorage -> "INSUFFICIENT_STORAGE"
      batteryPolicy.warningCode == "CRITICAL_BATTERY" -> "CRITICAL_BATTERY"
      else -> null
    }

    return mapOf(
      "ok" to (errorCode == null),
      "sourceBytes" to sourceBytes,
      "estimatedOutputBytes" to estimatedOutputBytes,
      "availableStorageBytes" to availableBytes,
      "hasSufficientStorage" to sufficientStorage,
      "isLargeFile" to isLargeFile,
      "batteryLevelPercent" to power.batteryLevelPercent,
      "isCharging" to power.isCharging,
      "isPowerSaveMode" to power.isPowerSaveMode,
      "batteryWarningCode" to batteryPolicy.warningCode,
      "errorCode" to errorCode,
      "errorMessage" to null
    )
  }

  private suspend fun convertLocalAudioInternal(options: ConvertAudioOptions): Map<String, Any?> {
    if (!conversionInFlight.compareAndSet(false, true)) {
      return failureResult("CONVERSION_IN_PROGRESS", "An audio conversion is already running.")
    }

    cancelRequested.set(false)
    var wakeLock: PowerManager.WakeLock? = null

    try {
      val validated = withContext(Dispatchers.IO) {
        LocalConversionSecurityValidator.validateConversionOptions(
          outputFormat = options.outputFormat,
          bitrateKbps = options.bitrateKbps,
          sampleRateHz = options.sampleRateHz,
          channelCount = options.channelCount
        )
        LocalConversionSecurityValidator.validateLocalSourceUri(options.sourceUri)
      }

      val readable = withContext(Dispatchers.IO) { verifyContentUriReadable(validated) }
      if (!readable) {
        return failureResult("SOURCE_NOT_FOUND", "Local source audio file could not be read.")
      }

      val sourceBytes = withContext(Dispatchers.IO) { resolveSourceBytes(validated).coerceAtLeast(0L) }
      if (sourceBytes > LocalConversionSecurityValidator.MAX_ALLOWED_SOURCE_BYTES) {
        return failureResult("UNSUPPORTED_FORMAT", "Source file exceeds maximum 2 GB limit.")
      }

      val outputDir = withContext(Dispatchers.IO) { ensureConvertedOutputDir() }
      val availableBytes = withContext(Dispatchers.IO) { readAvailableStorageBytes(outputDir) }
      val estimatedOutputBytes = LocalConversionSecurityValidator.estimateRequiredOutputBytes(
        sourceBytes = sourceBytes,
        durationMs = options.durationMs,
        outputFormat = options.outputFormat,
        bitrateKbps = options.bitrateKbps,
        sampleRateHz = options.sampleRateHz,
        channelCount = options.channelCount
      )
      if (!LocalConversionSecurityValidator.hasSufficientStorage(availableBytes, estimatedOutputBytes)) {
        return failureResult("INSUFFICIENT_STORAGE", "Not enough storage space for converted audio.")
      }

      val isLargeFile =
        LocalConversionSecurityValidator.isLargeAudioConversion(sourceBytes, options.durationMs)
      val power = readDevicePowerSnapshot()
      val batteryDecision = LocalConversionSecurityValidator.evaluateBatteryPolicy(
        batteryLevelPercent = power.batteryLevelPercent,
        isCharging = power.isCharging,
        isPowerSaveMode = power.isPowerSaveMode,
        isLargeFile = isLargeFile,
        allowLowBatteryOverride = options.allowLowBatteryOverride
      )

      if (batteryDecision.warningCode == "CRITICAL_BATTERY") {
        return failureResult("CRITICAL_BATTERY", "Battery level is critically low.")
      }
      if (!batteryDecision.allowedToProceed) {
        return failureResult(
          "LOW_BATTERY_CONFIRMATION_REQUIRED",
          "User confirmation is required for low battery or power saver conversion."
        )
      }

      val outputFileName = LocalConversionSecurityValidator.buildOutputFileName(
        rawTitle = options.outputTitle,
        outputFormat = options.outputFormat,
        bitrateKbps = options.bitrateKbps,
        timestampMs = System.currentTimeMillis()
      )
      val (finalFile, partFile) = LocalConversionSecurityValidator.resolveConfinementPaths(
        outputRootDir = outputDir,
        fileName = outputFileName,
        sourceCanonicalPath = validated.filePath
      )
      activePartFile.set(partFile)
      activeFinalFile.set(finalFile)

      if (isLargeFile) {
        val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        wakeLock = powerManager?.newWakeLock(
          PowerManager.PARTIAL_WAKE_LOCK,
          "OmniMusic:AudioConversion"
        )
        wakeLock?.acquire(CONVERSION_WAKELOCK_TIMEOUT_MS)
      }

      val jobId = UUID.randomUUID().toString()
      val startedAtMs = System.currentTimeMillis()

      return runMedia3Transformer(
        jobId = jobId,
        startedAtMs = startedAtMs,
        validated = validated,
        options = options,
        sourceBytes = sourceBytes,
        partFile = partFile,
        finalFile = finalFile
      )
    } catch (ex: ConversionSecurityException) {
      cleanupFileSilently(activePartFile.get())
      return failureResult(ex.code, ex.message)
    } catch (ex: Exception) {
      cleanupFileSilently(activePartFile.get())
      return failureResult("TRANSCODE_FAILED", ex.message ?: "Local audio conversion failed.")
    } finally {
      try {
        if (wakeLock?.isHeld == true) {
          wakeLock.release()
        }
      } catch (_: Exception) {
      }
      activeTransformer.set(null)
      activePartFile.set(null)
      activeFinalFile.set(null)
      conversionInFlight.set(false)
    }
  }

  private suspend fun runMedia3Transformer(
    jobId: String,
    startedAtMs: Long,
    validated: ValidatedLocalSource,
    options: ConvertAudioOptions,
    sourceBytes: Long,
    partFile: File,
    finalFile: File
  ): Map<String, Any?> {
    val mainLooper = Looper.getMainLooper()
    val handler = Handler(mainLooper)

    return suspendCancellableCoroutine { continuation ->
      handler.post {
        if (cancelRequested.get()) {
          cleanupFileSilently(partFile)
          if (continuation.isActive) {
            continuation.resume(cancelledResult())
          }
          return@post
        }

        val completedFlag = AtomicBoolean(false)
        val progressHolder = ProgressHolder()

        lateinit var pollRunnable: Runnable

        fun stopPolling() {
          handler.removeCallbacks(pollRunnable)
        }

        val audioProcessors = buildAudioProcessors(options.sampleRateHz, options.channelCount)
        val mediaItem = MediaItem.fromUri(Uri.parse(validated.uriString))
        val editedMediaItem = EditedMediaItem.Builder(mediaItem)
          .setRemoveVideo(true)
          .setEffects(Effects(audioProcessors, emptyList()))
          .build()

        val isWav = options.outputFormat == "wav_pcm"
        val baseEncoderFactory = DefaultEncoderFactory.Builder(context)
          .setRequestedAudioEncoderSettings(
            AudioEncoderSettings.Builder()
              .setBitrate(options.bitrateKbps * 1000)
              .setProfile(MediaCodecInfo.CodecProfileLevel.AACObjectLC)
              .build()
          )
          .setEnableFallback(true)
          .build()

        val encoderFactory = ForceAudioEncoderFactory(
          delegate = baseEncoderFactory,
          useRawPcmPassthrough = isWav
        )

        val transformerBuilder = Transformer.Builder(context)
          .setLooper(mainLooper)
          .setAudioMimeType(if (isWav) MimeTypes.AUDIO_RAW else MimeTypes.AUDIO_AAC)
          .setEncoderFactory(encoderFactory)
          .setMuxerFactory(if (isWav) WavPcmMuxerFactory() else InAppMp4Muxer.Factory())
          .addListener(object : Transformer.Listener {
            override fun onCompleted(composition: Composition, exportResult: ExportResult) {
              if (!completedFlag.compareAndSet(false, true)) {
                return
              }
              stopPolling()

              if (cancelRequested.get()) {
                cleanupFileSilently(partFile)
                cleanupFileSilently(finalFile)
                if (continuation.isActive) {
                  continuation.resume(cancelledResult())
                }
                return
              }

              val moved = finalizeConvertedOutput(partFile, finalFile)
              if (!moved) {
                cleanupFileSilently(partFile)
                cleanupFileSilently(finalFile)
                if (continuation.isActive) {
                  continuation.resume(
                    failureResult("TRANSCODE_FAILED", "Converted audio output could not be finalized.")
                  )
                }
                return
              }

              val elapsedMs = (System.currentTimeMillis() - startedAtMs).coerceAtLeast(0L)
              emitProgressSafe(jobId, 100, elapsedMs)
              val durationMs =
                if (exportResult.approximateDurationMs > 0L) exportResult.approximateDurationMs
                else null
              val mimeType = if (isWav) "audio/wav" else "audio/mp4"

              if (continuation.isActive) {
                continuation.resume(
                  mapOf(
                    "status" to "completed",
                    "outputUri" to finalFile.toURI().toString(),
                    "outputFileName" to finalFile.name,
                    "outputSizeBytes" to finalFile.length(),
                    "sourceSizeBytes" to sourceBytes,
                    "durationMs" to durationMs,
                    "elapsedMs" to elapsedMs,
                    "mimeType" to mimeType,
                    "errorCode" to null,
                    "errorMessage" to null
                  )
                )
              }
            }

            override fun onError(
              composition: Composition,
              exportResult: ExportResult,
              exportException: ExportException
            ) {
              if (!completedFlag.compareAndSet(false, true)) {
                return
              }
              stopPolling()
              cleanupFileSilently(partFile)
              cleanupFileSilently(finalFile)

              if (cancelRequested.get()) {
                if (continuation.isActive) {
                  continuation.resume(cancelledResult())
                }
                return
              }

              val errorCode = mapExportExceptionToCode(exportException)
              if (continuation.isActive) {
                continuation.resume(
                  failureResult(errorCode, exportException.message ?: "Media3 Transformer error.")
                )
              }
            }
          })

        val transformer = transformerBuilder.build()
        activeTransformer.set(transformer)

        pollRunnable = object : Runnable {
          override fun run() {
            if (completedFlag.get()) {
              return
            }
            if (cancelRequested.get()) {
              try {
                transformer.cancel()
              } catch (_: Exception) {
              }
              if (completedFlag.compareAndSet(false, true)) {
                stopPolling()
                cleanupFileSilently(partFile)
                cleanupFileSilently(finalFile)
                if (continuation.isActive) {
                  continuation.resume(cancelledResult())
                }
              }
              return
            }

            try {
              val state = transformer.getProgress(progressHolder)
              if (state == Transformer.PROGRESS_STATE_AVAILABLE) {
                val pct = progressHolder.progress.coerceIn(0, 99)
                val elapsed = (System.currentTimeMillis() - startedAtMs).coerceAtLeast(0L)
                emitProgressSafe(jobId, pct, elapsed)
              }
            } catch (_: Exception) {
            }
            handler.postDelayed(this, PROGRESS_POLL_INTERVAL_MS)
          }
        }

        continuation.invokeOnCancellation {
          cancelRequested.set(true)
          handler.post {
            stopPolling()
            try {
              transformer.cancel()
            } catch (_: Exception) {
            }
            cleanupFileSilently(partFile)
            cleanupFileSilently(finalFile)
          }
        }

        try {
          transformer.start(editedMediaItem, partFile.canonicalPath)
          emitProgressSafe(jobId, 0, 0L)
          handler.postDelayed(pollRunnable, PROGRESS_POLL_INTERVAL_MS)
        } catch (ex: Exception) {
          if (completedFlag.compareAndSet(false, true)) {
            stopPolling()
            cleanupFileSilently(partFile)
            cleanupFileSilently(finalFile)
            if (continuation.isActive) {
              continuation.resume(
                failureResult("TRANSCODE_FAILED", ex.message ?: "Failed to start Media3 Transformer.")
              )
            }
          }
        }
      }
    }
  }

  private fun buildAudioProcessors(sampleRateHz: Int, channelCount: Int): List<AudioProcessor> {
    val processors = mutableListOf<AudioProcessor>()
    if (channelCount == 1 || channelCount == 2) {
      val mixer = ChannelMixingAudioProcessor()
      for (inputChannels in 1..8) {
        mixer.putChannelMixingMatrix(
          ChannelMixingMatrix.createForConstantPower(inputChannels, channelCount)
        )
      }
      processors.add(mixer)
    }
    if (sampleRateHz == 44_100 || sampleRateHz == 48_000) {
      val sonic = SonicAudioProcessor()
      sonic.setOutputSampleRateHz(sampleRateHz)
      processors.add(sonic)
    }
    return processors
  }

  private fun requestCancelActiveConversion(): Boolean {
    if (!conversionInFlight.get()) {
      return false
    }
    cancelRequested.set(true)
    val transformer = activeTransformer.get()
    if (transformer != null) {
      Handler(Looper.getMainLooper()).post {
        try {
          transformer.cancel()
        } catch (_: Exception) {
        }
      }
    }
    return true
  }

  private fun finalizeConvertedOutput(partFile: File, finalFile: File): Boolean {
    if (!partFile.exists() || !partFile.isFile || partFile.length() <= 0L) {
      return false
    }
    if (finalFile.exists()) {
      finalFile.delete()
    }
    if (partFile.renameTo(finalFile)) {
      return finalFile.exists() && finalFile.length() > 0L
    }
    return try {
      partFile.copyTo(finalFile, overwrite = true)
      partFile.delete()
      finalFile.exists() && finalFile.length() > 0L
    } catch (_: Exception) {
      false
    }
  }

  private fun cleanupStagedPartFiles(): Boolean {
    return try {
      val dir = ensureConvertedOutputDir()
      val files = dir.listFiles() ?: return true
      for (file in files) {
        if (file.isFile && file.name.endsWith(".part")) {
          file.delete()
        }
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun deleteConvertedFileInternal(fileUri: String): Boolean {
    return try {
      val validated = LocalConversionSecurityValidator.validateLocalSourceUri(fileUri)
      val path = validated.filePath ?: return false
      val target = File(path).canonicalFile
      val root = ensureConvertedOutputDir()
      val prefix = root.path + File.separator
      if (!target.path.startsWith(prefix) || !target.isFile) {
        return false
      }
      target.delete()
    } catch (_: Exception) {
      false
    }
  }

  private fun cleanupFileSilently(file: File?) {
    if (file == null) {
      return
    }
    try {
      if (file.exists()) {
        file.delete()
      }
    } catch (_: Exception) {
    }
  }

  private fun emitProgressSafe(jobId: String, progressPercent: Int, elapsedMs: Long) {
    try {
      sendEvent(
        "conversionProgress",
        mapOf(
          "jobId" to jobId,
          "progressPercent" to progressPercent,
          "elapsedMs" to elapsedMs
        )
      )
    } catch (_: Exception) {
    }
  }

  private fun mapExportExceptionToCode(ex: ExportException): String {
    return when (ex.errorCode) {
      ExportException.ERROR_CODE_IO_FILE_NOT_FOUND,
      ExportException.ERROR_CODE_IO_NO_PERMISSION -> "SOURCE_NOT_FOUND"
      ExportException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED,
      ExportException.ERROR_CODE_ENCODING_FORMAT_UNSUPPORTED -> "UNSUPPORTED_FORMAT"
      else -> "TRANSCODE_FAILED"
    }
  }

  private fun inspectErrorResult(code: String, message: String): Map<String, Any?> {
    return mapOf(
      "ok" to false,
      "sourceBytes" to 0L,
      "estimatedOutputBytes" to 0L,
      "availableStorageBytes" to 0L,
      "hasSufficientStorage" to false,
      "isLargeFile" to false,
      "batteryLevelPercent" to -1,
      "isCharging" to false,
      "isPowerSaveMode" to false,
      "batteryWarningCode" to "NONE",
      "errorCode" to code,
      "errorMessage" to message
    )
  }

  private fun cancelledResult(): Map<String, Any?> {
    return mapOf(
      "status" to "cancelled",
      "outputUri" to null,
      "outputFileName" to null,
      "outputSizeBytes" to null,
      "sourceSizeBytes" to null,
      "durationMs" to null,
      "elapsedMs" to null,
      "mimeType" to null,
      "errorCode" to null,
      "errorMessage" to null
    )
  }

  private fun failureResult(code: String, message: String): Map<String, Any?> {
    return mapOf(
      "status" to "failed",
      "outputUri" to null,
      "outputFileName" to null,
      "outputSizeBytes" to null,
      "sourceSizeBytes" to null,
      "durationMs" to null,
      "elapsedMs" to null,
      "mimeType" to null,
      "errorCode" to code,
      "errorMessage" to message
    )
  }
}
