import { upsertTracks } from '@/database/trackRepository';
import type { ConverterRuntimeBridge } from '@/services/converter/nativeConverterBridge';
import { useConversionStore } from '@/store/useConversionStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import type { Track } from '@/types/music';

jest.mock('@/database/client', () => ({
  runWithDatabase: jest.fn(async (task: (db: unknown) => Promise<unknown>) => task({})),
}));

jest.mock('@/database/trackRepository', () => ({
  upsertTracks: jest.fn(async (_db: unknown, inputs: readonly Record<string, unknown>[]) =>
    inputs.map((input, idx) => ({
      id: `trk_converted_${idx}`,
      providerId: input.providerId,
      providerContentId: input.providerContentId,
      title: input.title,
      artist: input.artist,
      album: input.album,
      durationMs: input.durationMs,
      artworkUri: input.artworkUri,
      localUri: input.localUri,
      playbackMode: input.playbackMode,
      createdAt: '2026-12-07T00:00:00Z',
      updatedAt: '2026-12-07T00:00:00Z',
    })),
  ),
}));

const LOCAL_TRACK: Track = {
  id: 'trk_source_1',
  providerId: 'local_file',
  providerContentId: 'mix.flac',
  title: 'Long Live Recording',
  artist: 'Concert Ensemble',
  album: 'Live 2026',
  durationMs: 3_600_000,
  artworkUri: null,
  localUri: 'file:///data/user/0/com.omnimusic.app.dev/files/imported-audio/mix.flac',
  playbackMode: 'local_file',
  createdAt: '2026-12-07T00:00:00Z',
  updatedAt: '2026-12-07T00:00:00Z',
};

function makeBridge(overrides: Partial<ConverterRuntimeBridge> = {}): ConverterRuntimeBridge {
  return {
    isSupported: jest.fn(() => true),
    getSupportedOutputFormats: jest.fn(() => ['m4a_aac', 'wav_pcm'] as const),
    inspectEnvironment: jest.fn(async () => ({
      ok: true,
      sourceBytes: 12 * 1024 * 1024,
      estimatedOutputBytes: 5 * 1024 * 1024,
      availableStorageBytes: 800 * 1024 * 1024,
      hasSufficientStorage: true,
      isLargeFile: false,
      batteryLevelPercent: 80,
      isCharging: false,
      isPowerSaveMode: false,
      batteryWarningCode: 'NONE' as const,
      errorCode: null,
      errorMessage: null,
    })),
    convertLocalAudio: jest.fn(async (_opts, onProgress) => {
      onProgress?.({ jobId: 'job-1', progressPercent: 25, elapsedMs: 200 });
      onProgress?.({ jobId: 'job-1', progressPercent: 75, elapsedMs: 600 });
      return {
        status: 'completed' as const,
        outputUri:
          'file:///data/user/0/com.omnimusic.app.dev/files/converted-audio/Long_Live_Recording_192k_1.m4a',
        outputFileName: 'Long_Live_Recording_192k_1.m4a',
        outputSizeBytes: 4_900_000,
        sourceSizeBytes: 12_000_000,
        durationMs: 3_600_000,
        elapsedMs: 800,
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

describe('useConversionStore', () => {
  const refreshLibraryDataMock = jest.fn(async () => {});

  beforeEach(() => {
    jest.clearAllMocks();
    useLibraryStore.setState({ refreshLibraryData: refreshLibraryDataMock });
    useConversionStore.setState({
      selectedTrack: LOCAL_TRACK,
      outputFormat: 'm4a_aac',
      bitrateKbps: 192,
      sampleRateHz: null,
      channelCount: null,
      environmentCheck: null,
      status: 'idle',
      progressPercent: 0,
      elapsedMs: 0,
      completedDetails: null,
      convertedTrack: null,
      errorCode: null,
    });
  });

  it('requires confirmation for large files or low battery and proceeds cleanly when confirmed', async () => {
    const bridge = makeBridge({
      inspectEnvironment: jest.fn(async () => ({
        ok: true,
        sourceBytes: 240 * 1024 * 1024,
        estimatedOutputBytes: 180 * 1024 * 1024,
        availableStorageBytes: 1_500 * 1024 * 1024,
        hasSufficientStorage: true,
        isLargeFile: true,
        batteryLevelPercent: 14,
        isCharging: false,
        isPowerSaveMode: true,
        batteryWarningCode: 'LOW_BATTERY' as const,
        errorCode: null,
        errorMessage: null,
      })),
    });

    await useConversionStore.getState().startConversion(false, bridge);
    expect(useConversionStore.getState().status).toBe('awaitingConfirmation');
    expect(bridge.convertLocalAudio).not.toHaveBeenCalled();

    await useConversionStore.getState().startConversion(true, bridge);
    const state = useConversionStore.getState();
    expect(state.status).toBe('completed');
    expect(state.progressPercent).toBe(100);
    expect(state.convertedTrack?.localUri).toContain('converted-audio');
    expect(upsertTracks).toHaveBeenCalledTimes(1);
    expect(refreshLibraryDataMock).toHaveBeenCalledTimes(1);
  });

  it('blocks conversion on critical battery (<=5% uncharging) or insufficient storage', async () => {
    const criticalBatteryBridge = makeBridge({
      inspectEnvironment: jest.fn(async () => ({
        ok: false,
        sourceBytes: 150 * 1024 * 1024,
        estimatedOutputBytes: 90 * 1024 * 1024,
        availableStorageBytes: 900 * 1024 * 1024,
        hasSufficientStorage: true,
        isLargeFile: true,
        batteryLevelPercent: 3,
        isCharging: false,
        isPowerSaveMode: false,
        batteryWarningCode: 'CRITICAL_BATTERY' as const,
        errorCode: 'CRITICAL_BATTERY' as const,
        errorMessage: 'Battery too low',
      })),
    });

    await useConversionStore.getState().startConversion(false, criticalBatteryBridge);
    expect(useConversionStore.getState().status).toBe('failed');
    expect(useConversionStore.getState().errorCode).toBe('CRITICAL_BATTERY');

    const lowStorageBridge = makeBridge({
      inspectEnvironment: jest.fn(async () => ({
        ok: false,
        sourceBytes: 500 * 1024 * 1024,
        estimatedOutputBytes: 1_400 * 1024 * 1024,
        availableStorageBytes: 256 * 1024 * 1024,
        hasSufficientStorage: false,
        isLargeFile: true,
        batteryLevelPercent: 95,
        isCharging: true,
        isPowerSaveMode: false,
        batteryWarningCode: 'NONE' as const,
        errorCode: 'INSUFFICIENT_STORAGE' as const,
        errorMessage: 'No space',
      })),
    });

    await useConversionStore.getState().startConversion(false, lowStorageBridge);
    expect(useConversionStore.getState().status).toBe('failed');
    expect(useConversionStore.getState().errorCode).toBe('INSUFFICIENT_STORAGE');
  });

  it('supports clean cancellation and high-volume progress updates on large files', async () => {
    let resolveConversion!: (
      value: Awaited<ReturnType<ConverterRuntimeBridge['convertLocalAudio']>>,
    ) => void;
    const bridge = makeBridge({
      convertLocalAudio: jest.fn(
        (_opts, onProgress) =>
          new Promise((resolve) => {
            for (let pct = 10; pct <= 60; pct += 10) {
              onProgress?.({ jobId: 'large-job', progressPercent: pct, elapsedMs: pct * 100 });
            }
            resolveConversion = resolve;
          }),
      ),
    });

    const conversionPromise = useConversionStore.getState().startConversion(false, bridge);
    await new Promise((r) => setTimeout(r, 0));
    expect(useConversionStore.getState().status).toBe('converting');
    expect(useConversionStore.getState().progressPercent).toBe(60);

    useConversionStore.getState().cancelConversion(bridge);
    expect(useConversionStore.getState().status).toBe('cancelling');
    expect(bridge.cancelConversion).toHaveBeenCalledTimes(1);

    resolveConversion({
      status: 'cancelled',
      outputUri: null,
      outputFileName: null,
      outputSizeBytes: null,
      sourceSizeBytes: null,
      durationMs: null,
      elapsedMs: null,
      mimeType: null,
      errorCode: null,
      errorMessage: null,
    });
    await conversionPromise;

    expect(useConversionStore.getState().status).toBe('cancelled');
    expect(useConversionStore.getState().progressPercent).toBe(0);
    expect(upsertTracks).not.toHaveBeenCalled();
  });
});
