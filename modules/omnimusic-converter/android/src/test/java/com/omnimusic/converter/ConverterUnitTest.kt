package com.omnimusic.converter

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.decoder.DecoderInputBuffer
import androidx.media3.muxer.BufferInfo
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.file.Files

class ConverterUnitTest {

  @Test
  fun validateLocalSourceUri_acceptsLocalFileAndContentAndRejectsRemoteAndUnsafePaths() {
    val tmpDir = Files.createTempDirectory("omnimusic-conv-test").toFile()
    try {
      val audioFile = File(tmpDir, "sample.mp3")
      audioFile.writeBytes(byteArrayOf(1, 2, 3, 4))

      val validFile = LocalConversionSecurityValidator.validateLocalSourceUri(audioFile.toURI().toString())
      assertEquals("file", validFile.scheme)
      assertEquals(audioFile.canonicalPath, validFile.filePath)

      val validContent = LocalConversionSecurityValidator.validateLocalSourceUri(
        "content://media/external/audio/media/42"
      )
      assertEquals("content", validContent.scheme)

      val rejected = listOf(
        "",
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "http://cdn.example.com/song.mp3",
        "file:///data/user/0/com.omnimusic.app/databases/omnimusic.db",
        "file:///tmp/../etc/passwd.mp3",
        "file:///tmp/app.apk",
        "file:///tmp/release.keystore",
        "file:///tmp/song.mp3\u0000.wav",
        "content:///missing_authority"
      )
      for (uri in rejected) {
        try {
          LocalConversionSecurityValidator.validateLocalSourceUri(uri)
          fail("Expected rejection for URI: $uri")
        } catch (_: ConversionSecurityException) {
          // expected
        }
      }
    } finally {
      tmpDir.deleteRecursively()
    }
  }

  @Test
  fun resolveConfinementPaths_preventsPathEscapeAndSourceOverwrite() {
    val tmpRoot = Files.createTempDirectory("omnimusic-confinement").toFile()
    try {
      val outputDir = File(tmpRoot, "converted-audio").apply { mkdirs() }
      val sourceFile = File(outputDir, "original.m4a").apply { writeBytes(byteArrayOf(9, 8, 7)) }

      val (finalFile, partFile) = LocalConversionSecurityValidator.resolveConfinementPaths(
        outputRootDir = outputDir,
        fileName = "converted_192k_1000.m4a",
        sourceCanonicalPath = sourceFile.canonicalPath
      )
      assertTrue(finalFile.path.startsWith(outputDir.canonicalPath + File.separator))
      assertTrue(partFile.path.endsWith(".part"))
      assertTrue(sourceFile.exists())

      try {
        LocalConversionSecurityValidator.resolveConfinementPaths(
          outputRootDir = outputDir,
          fileName = "original.m4a",
          sourceCanonicalPath = sourceFile.canonicalPath
        )
        fail("Should reject overwriting source file")
      } catch (_: ConversionSecurityException) {
        // expected
      }

      for (badName in listOf("", ".hidden.m4a", "../escape.m4a", "sub/file.m4a")) {
        try {
          LocalConversionSecurityValidator.resolveConfinementPaths(
            outputRootDir = outputDir,
            fileName = badName,
            sourceCanonicalPath = null
          )
          fail("Should reject unsafe filename: $badName")
        } catch (_: ConversionSecurityException) {
          // expected
        }
      }
    } finally {
      tmpRoot.deleteRecursively()
    }
  }

  @Test
  fun largeFileEstimationAndStorageChecks_handleLargeMediaSafely() {
    // 100 MB lossless source / 2-hour duration
    val twoHoursMs = 2L * 60L * 60L * 1000L
    assertTrue(LocalConversionSecurityValidator.isLargeAudioConversion(100L * 1024L * 1024L, 60_000L))
    assertTrue(LocalConversionSecurityValidator.isLargeAudioConversion(10L * 1024L * 1024L, twoHoursMs))
    assertFalse(LocalConversionSecurityValidator.isLargeAudioConversion(8L * 1024L * 1024L, 180_000L))

    val estimatedAacBytes = LocalConversionSecurityValidator.estimateRequiredOutputBytes(
      sourceBytes = 100L * 1024L * 1024L,
      durationMs = twoHoursMs,
      outputFormat = "m4a_aac",
      bitrateKbps = 192,
      sampleRateHz = 44_100,
      channelCount = 2
    )
    // ~172.8 MB * 1.05 (~181 MB)
    assertTrue(estimatedAacBytes > 170L * 1024L * 1024L)
    assertTrue(estimatedAacBytes < 200L * 1024L * 1024L)

    val estimatedWavBytes = LocalConversionSecurityValidator.estimateRequiredOutputBytes(
      sourceBytes = 20L * 1024L * 1024L,
      durationMs = twoHoursMs,
      outputFormat = "wav_pcm",
      bitrateKbps = 192,
      sampleRateHz = 48_000,
      channelCount = 2
    )
    // 7200s * 48000 * 2 * 2 ~= 1.38 GB
    assertTrue(estimatedWavBytes > 1_300_000_000L)

    assertFalse(LocalConversionSecurityValidator.hasSufficientStorage(estimatedWavBytes, estimatedWavBytes))
    assertTrue(
      LocalConversionSecurityValidator.hasSufficientStorage(
        estimatedWavBytes + LocalConversionSecurityValidator.STORAGE_SAFETY_MARGIN_BYTES,
        estimatedWavBytes
      )
    )
  }

  @Test
  fun batteryPolicy_enforcesCriticalBlockLowBatteryConfirmationAndChargingBypass() {
    val critical = LocalConversionSecurityValidator.evaluateBatteryPolicy(
      batteryLevelPercent = 4,
      isCharging = false,
      isPowerSaveMode = false,
      isLargeFile = false,
      allowLowBatteryOverride = true
    )
    assertEquals("CRITICAL_BATTERY", critical.warningCode)
    assertFalse(critical.allowedToProceed)

    val lowUnconfirmed = LocalConversionSecurityValidator.evaluateBatteryPolicy(
      batteryLevelPercent = 12,
      isCharging = false,
      isPowerSaveMode = false,
      isLargeFile = false,
      allowLowBatteryOverride = false
    )
    assertEquals("LOW_BATTERY", lowUnconfirmed.warningCode)
    assertFalse(lowUnconfirmed.allowedToProceed)
    assertTrue(lowUnconfirmed.requiresUserConfirmation)

    val lowConfirmed = LocalConversionSecurityValidator.evaluateBatteryPolicy(
      batteryLevelPercent = 12,
      isCharging = false,
      isPowerSaveMode = false,
      isLargeFile = true,
      allowLowBatteryOverride = true
    )
    assertEquals("LOW_BATTERY", lowConfirmed.warningCode)
    assertTrue(lowConfirmed.allowedToProceed)
    assertFalse(lowConfirmed.requiresUserConfirmation)

    val powerSaveLarge = LocalConversionSecurityValidator.evaluateBatteryPolicy(
      batteryLevelPercent = 65,
      isCharging = false,
      isPowerSaveMode = true,
      isLargeFile = true,
      allowLowBatteryOverride = false
    )
    assertEquals("POWER_SAVE_ACTIVE", powerSaveLarge.warningCode)
    assertFalse(powerSaveLarge.allowedToProceed)
    assertTrue(powerSaveLarge.requiresUserConfirmation)

    val chargingLow = LocalConversionSecurityValidator.evaluateBatteryPolicy(
      batteryLevelPercent = 4,
      isCharging = true,
      isPowerSaveMode = true,
      isLargeFile = true,
      allowLowBatteryOverride = false
    )
    assertEquals("NONE", chargingLow.warningCode)
    assertTrue(chargingLow.allowedToProceed)
    assertFalse(chargingLow.requiresUserConfirmation)
  }

  @Test
  fun buildOutputFileName_sanitizesTitlesAndPreservesFormatSuffix() {
    val aacName = LocalConversionSecurityValidator.buildOutputFileName(
      rawTitle = "../Secret / Track (M4A 192 kbps)",
      outputFormat = "m4a_aac",
      bitrateKbps = 256,
      timestampMs = 1700000000000L
    )
    assertEquals("Secret_Track_256k_1700000000000.m4a", aacName)

    val wavName = LocalConversionSecurityValidator.buildOutputFileName(
      rawTitle = "Anatolian Rock Live (WAV)",
      outputFormat = "wav_pcm",
      bitrateKbps = 192,
      timestampMs = 1700000000001L
    )
    assertEquals("Anatolian_Rock_Live_pcm_1700000000001.wav", wavName)
  }

  @Test
  fun wavPcmMuxer_writesValidRiffWaveHeaderAndPcmSamples() {
    val tmpDir = Files.createTempDirectory("omnimusic-wav-muxer").toFile()
    try {
      val wavFile = File(tmpDir, "test_out.wav")
      val muxer = WavPcmMuxer(wavFile.canonicalPath)
      val format = Format.Builder()
        .setSampleMimeType(MimeTypes.AUDIO_RAW)
        .setSampleRate(48_000)
        .setChannelCount(2)
        .setPcmEncoding(C.ENCODING_PCM_16BIT)
        .build()

      val trackIndex = muxer.addTrack(format)
      assertEquals(0, trackIndex)

      val pcmPayload = byteArrayOf(1, 2, 3, 4, 5, 6, 7, 8)
      val buf = ByteBuffer.wrap(pcmPayload)
      muxer.writeSampleData(trackIndex, buf, BufferInfo(0L, pcmPayload.size, 0))
      muxer.close()

      val bytes = wavFile.readBytes()
      assertEquals(44 + pcmPayload.size, bytes.size)
      assertEquals("RIFF", String(bytes.copyOfRange(0, 4), Charsets.US_ASCII))
      assertEquals("WAVE", String(bytes.copyOfRange(8, 12), Charsets.US_ASCII))
      assertEquals("fmt ", String(bytes.copyOfRange(12, 16), Charsets.US_ASCII))
      assertEquals("data", String(bytes.copyOfRange(36, 40), Charsets.US_ASCII))

      val headerView = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
      assertEquals(36 + pcmPayload.size, headerView.getInt(4))
      assertEquals(1.toShort(), headerView.getShort(20)) // PCM format
      assertEquals(2.toShort(), headerView.getShort(22)) // stereo
      assertEquals(48_000, headerView.getInt(24)) // sample rate
      assertEquals(16.toShort(), headerView.getShort(34)) // bits per sample
      assertEquals(pcmPayload.size, headerView.getInt(40))
      assertArrayEquals(pcmPayload, bytes.copyOfRange(44, 44 + pcmPayload.size))
    } finally {
      tmpDir.deleteRecursively()
    }
  }

  @Test
  fun rawPcmPassthroughCodec_transfersBuffersAndSignalsEndOfStream() {
    val format = Format.Builder()
      .setSampleMimeType(MimeTypes.AUDIO_RAW)
      .setSampleRate(44_100)
      .setChannelCount(2)
      .setPcmEncoding(C.ENCODING_PCM_16BIT)
      .build()
    val codec = RawPcmPassthroughCodec(format)
    val inputBuffer = DecoderInputBuffer(DecoderInputBuffer.BUFFER_REPLACEMENT_MODE_DISABLED)

    assertTrue(codec.maybeDequeueInputBuffer(inputBuffer))
    val data = inputBuffer.data!!
    data.put(byteArrayOf(10, 20, 30, 40))
    inputBuffer.timeUs = 123_456L
    inputBuffer.flip()
    codec.queueInputBuffer(inputBuffer)

    assertFalse(codec.maybeDequeueInputBuffer(inputBuffer))
    assertNotNull(codec.getOutputBuffer())
    assertEquals(4, codec.getOutputBufferInfo()?.size)
    assertEquals(123_456L, codec.getOutputBufferInfo()?.presentationTimeUs)

    codec.releaseOutputBuffer(false)
    assertNull(codec.getOutputBuffer())
    assertFalse(codec.isEnded())

    codec.signalEndOfInputStream()
    assertTrue(codec.isEnded())
    codec.release()
  }
}
