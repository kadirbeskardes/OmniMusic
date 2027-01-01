package com.omnimusic.converter

import android.media.MediaCodec
import android.media.metrics.LogSessionId
import android.view.Surface
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Metadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.decoder.DecoderInputBuffer
import androidx.media3.muxer.BufferInfo
import androidx.media3.muxer.Muxer
import androidx.media3.muxer.MuxerException
import androidx.media3.transformer.Codec
import androidx.media3.transformer.ExportException
import com.google.common.collect.ImmutableList
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

private const val WAV_HEADER_SIZE_BYTES = 44L
private const val MAX_WAV_DATA_BYTES = 0xFFFFFF00L - WAV_HEADER_SIZE_BYTES
private const val DEFAULT_PASSTHROUGH_BUFFER_BYTES = 16_384

@OptIn(UnstableApi::class)
class WavPcmMuxer(private val outputPath: String) : Muxer {
  private var randomAccessFile: RandomAccessFile? = null
  private var trackAdded = false
  private var totalDataBytes = 0L
  private var closed = false
  private var audioFormatCode: Short = 1
  private var bitsPerSample: Short = 16
  private var channels: Short = 2
  private var sampleRateHz: Int = 48_000

  override fun addTrack(format: Format): Int {
    if (trackAdded) {
      throw MuxerException("WavPcmMuxer supports only a single audio track.", IllegalStateException())
    }
    if (format.sampleMimeType != MimeTypes.AUDIO_RAW) {
      throw MuxerException("WavPcmMuxer requires MimeTypes.AUDIO_RAW.", IllegalArgumentException())
    }

    val resolvedPcmEncoding =
      if (format.pcmEncoding == Format.NO_VALUE) C.ENCODING_PCM_16BIT else format.pcmEncoding
    when (resolvedPcmEncoding) {
      C.ENCODING_PCM_16BIT -> {
        audioFormatCode = 1
        bitsPerSample = 16
      }
      C.ENCODING_PCM_8BIT -> {
        audioFormatCode = 1
        bitsPerSample = 8
      }
      C.ENCODING_PCM_FLOAT -> {
        audioFormatCode = 3
        bitsPerSample = 32
      }
      else -> {
        throw MuxerException(
          "Unsupported PCM encoding for WAV output: $resolvedPcmEncoding",
          IllegalArgumentException()
        )
      }
    }

    val ch = if (format.channelCount > 0) format.channelCount else 2
    val sr = if (format.sampleRate > 0) format.sampleRate else 48_000
    channels = ch.toShort()
    sampleRateHz = sr

    try {
      val raf = RandomAccessFile(outputPath, "rw")
      raf.setLength(0L)
      raf.write(buildHeaderBytes(0L))
      randomAccessFile = raf
      trackAdded = true
      return 0
    } catch (ex: IOException) {
      throw MuxerException("Failed to initialize WAV output file.", ex)
    }
  }

  override fun writeSampleData(trackIndex: Int, byteBuffer: ByteBuffer, bufferInfo: BufferInfo) {
    if (!trackAdded || trackIndex != 0 || closed) {
      throw MuxerException("Invalid WavPcmMuxer track state.", IllegalStateException())
    }
    val raf = randomAccessFile ?: throw MuxerException("WAV file not open.", IllegalStateException())
    val remaining = bufferInfo.size
    if (remaining <= 0) {
      return
    }
    if (totalDataBytes + remaining > MAX_WAV_DATA_BYTES) {
      throw MuxerException("WAV file exceeds 4 GB RIFF container limit.", IllegalStateException())
    }

    val duplicate = byteBuffer.duplicate()
    val bytes = ByteArray(remaining)
    duplicate.get(bytes)
    try {
      raf.write(bytes)
      totalDataBytes += remaining
    } catch (ex: IOException) {
      throw MuxerException("Failed writing PCM sample data to WAV.", ex)
    }
  }

  override fun addMetadataEntry(metadataEntry: Metadata.Entry) {
    // RIFF PCM WAV container ignores MP4-style metadata entries.
  }

  override fun close() {
    if (closed) {
      return
    }
    closed = true
    val raf = randomAccessFile ?: return
    randomAccessFile = null
    try {
      raf.seek(0L)
      raf.write(buildHeaderBytes(totalDataBytes))
    } catch (ex: IOException) {
      throw MuxerException("Failed finalizing WAV header.", ex)
    } finally {
      try {
        raf.close()
      } catch (_: IOException) {
      }
    }
  }

  private fun buildHeaderBytes(dataLength: Long): ByteArray {
    val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
    val blockAlign = (channels.toInt() * (bitsPerSample.toInt() / 8)).toShort()
    val byteRate = sampleRateHz * blockAlign.toInt()
    val riffChunkSize = (36L + dataLength).toInt()
    val dataChunkSize = dataLength.toInt()

    header.put("RIFF".toByteArray(Charsets.US_ASCII))
    header.putInt(riffChunkSize)
    header.put("WAVE".toByteArray(Charsets.US_ASCII))
    header.put("fmt ".toByteArray(Charsets.US_ASCII))
    header.putInt(16)
    header.putShort(audioFormatCode)
    header.putShort(channels)
    header.putInt(sampleRateHz)
    header.putInt(byteRate)
    header.putShort(blockAlign)
    header.putShort(bitsPerSample)
    header.put("data".toByteArray(Charsets.US_ASCII))
    header.putInt(dataChunkSize)
    return header.array()
  }
}

@OptIn(UnstableApi::class)
class WavPcmMuxerFactory : Muxer.Factory {
  override fun create(path: String): Muxer {
    return WavPcmMuxer(path)
  }

  override fun getSupportedSampleMimeTypes(trackType: Int): ImmutableList<String> {
    return if (trackType == C.TRACK_TYPE_AUDIO) {
      ImmutableList.of(MimeTypes.AUDIO_RAW)
    } else {
      ImmutableList.of()
    }
  }
}

@OptIn(UnstableApi::class)
class RawPcmPassthroughCodec(private val format: Format) : Codec {
  private var pendingOutputBuffer: ByteBuffer? = null
  private var pendingBufferInfo: MediaCodec.BufferInfo? = null
  private var inputEnded = false
  private val stagingBuffer: ByteBuffer = ByteBuffer.allocateDirect(DEFAULT_PASSTHROUGH_BUFFER_BYTES)

  override fun getConfigurationFormat(): Format = format

  override fun getName(): String = "OmniMusicRawPcmPassthrough"

  override fun getInputSurface(): Surface {
    throw UnsupportedOperationException("Raw PCM audio codec does not expose an input Surface.")
  }

  override fun maybeDequeueInputBuffer(inputBuffer: DecoderInputBuffer): Boolean {
    if (inputEnded || pendingOutputBuffer != null) {
      return false
    }
    stagingBuffer.clear()
    inputBuffer.clear()
    inputBuffer.data = stagingBuffer
    return true
  }

  override fun queueInputBuffer(inputBuffer: DecoderInputBuffer) {
    if (inputEnded) {
      throw ExportException.createForUnexpected(IllegalStateException("Input already ended."))
    }
    val src = inputBuffer.data
    val size = src?.remaining() ?: 0
    if (src == null || size == 0) {
      pendingOutputBuffer = null
      pendingBufferInfo = null
      return
    }
    val copy = ByteBuffer.allocateDirect(size)
    copy.put(src)
    copy.flip()
    val info = MediaCodec.BufferInfo()
    info.offset = 0
    info.size = size
    info.presentationTimeUs = inputBuffer.timeUs
    info.flags = 0
    pendingOutputBuffer = copy
    pendingBufferInfo = info
  }

  override fun signalEndOfInputStream() {
    inputEnded = true
  }

  override fun getInputFormat(): Format = format

  override fun getOutputFormat(): Format = format

  override fun getOutputBuffer(): ByteBuffer? = pendingOutputBuffer

  override fun getOutputBufferInfo(): MediaCodec.BufferInfo? = pendingBufferInfo

  override fun releaseOutputBuffer(render: Boolean) {
    pendingOutputBuffer = null
    pendingBufferInfo = null
  }

  override fun releaseOutputBuffer(renderPresentationTimeNs: Long) {
    pendingOutputBuffer = null
    pendingBufferInfo = null
  }

  override fun isEnded(): Boolean = inputEnded && pendingOutputBuffer == null

  override fun release() {
    pendingOutputBuffer = null
    pendingBufferInfo = null
    inputEnded = true
  }
}

@OptIn(UnstableApi::class)
class ForceAudioEncoderFactory(
  private val delegate: Codec.EncoderFactory,
  private val useRawPcmPassthrough: Boolean
) : Codec.EncoderFactory {
  override fun createForAudioEncoding(format: Format, logSessionId: LogSessionId?): Codec {
    if (useRawPcmPassthrough && format.sampleMimeType == MimeTypes.AUDIO_RAW) {
      val normalizedPcm =
        if (format.pcmEncoding == Format.NO_VALUE) {
          format.buildUpon().setPcmEncoding(C.ENCODING_PCM_16BIT).build()
        } else {
          format
        }
      return RawPcmPassthroughCodec(normalizedPcm)
    }
    return delegate.createForAudioEncoding(format, logSessionId)
  }

  override fun createForVideoEncoding(format: Format, logSessionId: LogSessionId?): Codec {
    return delegate.createForVideoEncoding(format, logSessionId)
  }

  override fun audioNeedsEncoding(): Boolean = true

  override fun videoNeedsEncoding(): Boolean = delegate.videoNeedsEncoding()
}
