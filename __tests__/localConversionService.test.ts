import {
  buildConvertedTrackTitle,
  buildConvertedUpsertTrackInput,
  cancelActiveLocalConversion,
  cleanupStagedConversionsOnStartup,
  convertLocalTrack,
  estimateConvertedOutputBytes,
  evaluateBatteryWarning,
  formatBytes,
  inspectLocalTrackConversion,
  isTrackEligibleForConversion,
  LARGE_FILE_THRESHOLD_BYTES,
  requiresConfirmationBeforeConvert,
  STORAGE_SAFETY_MARGIN_BYTES,
  validateLocalSourceUri,
} from '@/services/converter/localConversionService';
import type { ConverterRuntimeBridge } from '@/services/converter/nativeConverterBridge';
import type { ConversionEnvironmentCheck, ConversionPresetOptions } from '@/types/converter';
import type { Track } from '@/types/music';

const LOCAL_TRACK: Track = {
  id: 'trk_local_1',
  providerId: 'local_file',
  providerContentId: 'song.mp3',
  title: 'Anatolian Echoes',
  artist: 'Studio Band',
  album: 'Acoustic Sessions',
  durationMs: 240_000,
  artworkUri: null,
  localUri: 'file:///data/user/0/com.omnimusic.app.dev/files/imported-audio/song.mp3',
  playbackMode: 'local_file',
  createdAt: '2026-12-07T00:00:00Z',
  updatedAt: '2026-12-07T00:00:00Z',
};

const MEDIASTORE_TRACK: Track = {
  ...LOCAL_TRACK,
  id: 'trk_ms_1',
  providerId: 'local_mediastore',
  localUri: 'content://media/external/audio/media/1234',
};

const YOUTUBE_TRACK: Track = {
  ...LOCAL_TRACK,
  id: 'trk_yt_1',
  providerId: 'youtube_official',
  providerContentId: 'dQw4w9WgXcQ',
  localUri: null,
  playbackMode: 'extracted_stream',
};

const DEFAULT_OPTIONS: ConversionPresetOptions = {
  outputFormat: 'm4a_aac',
  bitrateKbps: 192,
  sampleRateHz: null,
  channelCount: null,
};

function makeBridge(overrides: Partial<ConverterRuntimeBridge> = {}): ConverterRuntimeBridge {
  return {
    isSupported: jest.fn(() => true),
    getSupportedOutputFormats: jest.fn(() => ['m4a_aac', 'wav_pcm'] as const),
    inspectEnvironment: jest.fn(async () => ({
      ok: true,
      sourceBytes: 12 * 1024 * 1024,
      estimatedOutputBytes: 6 * 1024 * 1024,
      availableStorageBytes: 512 * 1024 * 1024,
      hasSufficientStorage: true,
      isLargeFile: false,
      batteryLevelPercent: 85,
      isCharging: false,
      isPowerSaveMode: false,
      batteryWarningCode: 'NONE' as const,
      errorCode: null,
      errorMessage: null,
    })),
    convertLocalAudio: jest.fn(async (_opts, onProgress) => {
      onProgress?.({ jobId: 'job-1', progressPercent: 50, elapsedMs: 450 });
      onProgress?.({ jobId: 'job-1', progressPercent: 100, elapsedMs: 900 });
      return {
        status: 'completed' as const,
        outputUri:
          'file:///data/user/0/com.omnimusic.app.dev/files/converted-audio/Anatolian_Echoes_192k_1000.m4a',
        outputFileName: 'Anatolian_Echoes_192k_1000.m4a',
        outputSizeBytes: 5_800_000,
        sourceSizeBytes: 12_000_000,
        durationMs: 240_000,
        elapsedMs: 900,
        mimeType: 'audio/mp4',
        errorCode: null,
        errorMessage: null,
      };
    }),
    cancelConversion: jest.fn(() => true),
    cleanupStagedConversions: jest.fn(async () => true),
    deleteConvertedFile: jest.fn(async () => true),
    ...overrides,
  };
}

describe('localConversionService', () => {
  it('allows only local_file and local_mediastore tracks with safe file:// or content:// URIs', () => {
    expect(isTrackEligibleForConversion(LOCAL_TRACK)).toBe(true);
    expect(isTrackEligibleForConversion(MEDIASTORE_TRACK)).toBe(true);
    expect(isTrackEligibleForConversion(YOUTUBE_TRACK)).toBe(false);
    expect(
      isTrackEligibleForConversion({
        ...LOCAL_TRACK,
        localUri: 'https://cdn.example.org/stream.mp3',
      }),
    ).toBe(false);

    expect(validateLocalSourceUri('file:///data/audio/track.flac')).toBe(
      'file:///data/audio/track.flac',
    );
    expect(validateLocalSourceUri('content://media/external/audio/media/99')).toBe(
      'content://media/external/audio/media/99',
    );
    expect(validateLocalSourceUri('https://example.org/song.mp3')).toBeNull();
    expect(validateLocalSourceUri('http://127.0.0.1/song.mp3')).toBeNull();
    expect(validateLocalSourceUri('file:///data/../etc/passwd.mp3')).toBeNull();
    expect(validateLocalSourceUri('file:///data/user/0/omnimusic.db')).toBeNull();
    expect(validateLocalSourceUri('file:///data/user/0/release.keystore')).toBeNull();
  });

  it('rejects remote tracks before invoking native bridge', async () => {
    const bridge = makeBridge();
    const env = await inspectLocalTrackConversion(YOUTUBE_TRACK, DEFAULT_OPTIONS, { bridge });
    expect(env.ok).toBe(false);
    expect(env.errorCode).toBe('REMOTE_TRACK_NOT_ELIGIBLE');
    expect(bridge.inspectEnvironment).not.toHaveBeenCalled();

    const outcome = await convertLocalTrack(YOUTUBE_TRACK, DEFAULT_OPTIONS, false, undefined, {
      bridge,
    });
    expect(outcome).toEqual({ status: 'failed', code: 'REMOTE_TRACK_NOT_ELIGIBLE' });
    expect(bridge.convertLocalAudio).not.toHaveBeenCalled();
  });

  it('evaluates battery, power saver, and large-file confirmation policies accurately', () => {
    expect(evaluateBatteryWarning(4, false, false)).toBe('CRITICAL_BATTERY');
    expect(evaluateBatteryWarning(15, false, false)).toBe('LOW_BATTERY');
    expect(evaluateBatteryWarning(55, false, true)).toBe('POWER_SAVE_ACTIVE');
    expect(evaluateBatteryWarning(4, true, true)).toBe('NONE');

    const baseCheck: ConversionEnvironmentCheck = {
      ok: true,
      sourceBytes: LARGE_FILE_THRESHOLD_BYTES + 1024,
      estimatedOutputBytes: 40 * 1024 * 1024,
      availableStorageBytes: 512 * 1024 * 1024,
      hasSufficientStorage: true,
      isLargeFile: true,
      batteryLevelPercent: 75,
      isCharging: false,
      isPowerSaveMode: false,
      batteryWarningCode: 'NONE',
      errorCode: null,
      errorMessage: null,
    };
    expect(requiresConfirmationBeforeConvert(baseCheck)).toBe(true);
    expect(
      requiresConfirmationBeforeConvert({
        ...baseCheck,
        isLargeFile: false,
        batteryWarningCode: 'LOW_BATTERY',
      }),
    ).toBe(true);
    expect(
      requiresConfirmationBeforeConvert({
        ...baseCheck,
        batteryWarningCode: 'CRITICAL_BATTERY',
      }),
    ).toBe(false);
    expect(
      requiresConfirmationBeforeConvert({
        ...baseCheck,
        hasSufficientStorage: false,
      }),
    ).toBe(false);
  });

  it('estimates large-file WAV and AAC output sizes conservatively and formats bytes', () => {
    const twoHourDurationMs = 2 * 60 * 60 * 1000;
    const wavEstimate = estimateConvertedOutputBytes(
      80 * 1024 * 1024,
      twoHourDurationMs,
      'wav_pcm',
      192,
      48000,
      2,
    );
    const aacEstimate = estimateConvertedOutputBytes(
      80 * 1024 * 1024,
      twoHourDurationMs,
      'm4a_aac',
      256,
    );
    expect(wavEstimate).toBeGreaterThan(1_300_000_000);
    expect(aacEstimate).toBeGreaterThan(220_000_000);
    expect(aacEstimate).toBeLessThan(260_000_000);
    expect(estimateConvertedOutputBytes(10 * 1024 * 1024, null, 'wav_pcm', 192)).toBe(
      100 * 1024 * 1024,
    );
    expect(STORAGE_SAFETY_MARGIN_BYTES).toBe(32 * 1024 * 1024);
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('preserves original track identity while building converted library entry and emitting progress', async () => {
    const bridge = makeBridge();
    const progressEvents: number[] = [];

    const outcome = await convertLocalTrack(
      LOCAL_TRACK,
      DEFAULT_OPTIONS,
      false,
      (progress) => progressEvents.push(progress.progressPercent),
      { bridge },
    );

    expect(progressEvents).toEqual([50, 100]);
    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.convertedTrackInput.providerId).toBe('local_file');
      expect(outcome.convertedTrackInput.localUri).not.toBe(LOCAL_TRACK.localUri);
      expect(outcome.convertedTrackInput.title).toBe('Anatolian Echoes (M4A 192 kbps)');
      expect(outcome.convertedTrackInput.artist).toBe(LOCAL_TRACK.artist);
    }

    expect(buildConvertedTrackTitle('Song (M4A 192 kbps)', 'wav_pcm', 320)).toBe('Song (WAV)');
    const wavInput = buildConvertedUpsertTrackInput(
      LOCAL_TRACK,
      {
        outputUri: 'file:///data/user/0/converted-audio/out.wav',
        outputFileName: 'out.wav',
        outputSizeBytes: 25_000_000,
        sourceSizeBytes: 12_000_000,
        durationMs: 240_000,
        elapsedMs: 1200,
        mimeType: 'audio/wav',
      },
      { outputFormat: 'wav_pcm', bitrateKbps: 192, sampleRateHz: 48000, channelCount: 2 },
    );
    expect(wavInput.title).toBe('Anatolian Echoes (WAV)');

    expect(cancelActiveLocalConversion({ bridge })).toBe(true);
    await expect(cleanupStagedConversionsOnStartup({ bridge })).resolves.toBe(true);
  });

  it('rejects output path if native returns identical URI to source or converter is unavailable', async () => {
    const samePathBridge = makeBridge({
      convertLocalAudio: jest.fn(async () => ({
        status: 'completed' as const,
        outputUri: LOCAL_TRACK.localUri,
        outputFileName: 'song.mp3',
        outputSizeBytes: 1000,
        sourceSizeBytes: 1000,
        durationMs: 1000,
        elapsedMs: 10,
        mimeType: 'audio/mp4',
        errorCode: null,
        errorMessage: null,
      })),
    });
    const outcome = await convertLocalTrack(LOCAL_TRACK, DEFAULT_OPTIONS, false, undefined, {
      bridge: samePathBridge,
    });
    expect(outcome).toEqual({ status: 'failed', code: 'TRANSCODE_FAILED' });

    const unavailableBridge = makeBridge({ isSupported: jest.fn(() => false) });
    const env = await inspectLocalTrackConversion(LOCAL_TRACK, DEFAULT_OPTIONS, {
      bridge: unavailableBridge,
    });
    expect(env.ok).toBe(false);
    expect(env.errorCode).toBe('CONVERTER_UNAVAILABLE');
  });
});
