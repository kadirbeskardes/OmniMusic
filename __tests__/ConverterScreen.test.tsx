import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { STRINGS } from '@/constants/strings';
import { ConverterScreen } from '@/features/converter/ConverterScreen';
import { useConversionStore } from '@/store/useConversionStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import type { Track } from '@/types/music';

const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    navigate: mockNavigate,
  }),
  useRoute: () => ({
    params: undefined,
  }),
}));

jest.mock('@/database/client', () => ({
  runWithDatabase: jest.fn(async (task: (db: unknown) => Promise<unknown>) => task({})),
}));

jest.mock('@/database/settingsRepository', () => ({
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
}));

jest.mock('@/database/trackRepository', () => ({
  recordPlayHistory: jest.fn(async () => {}),
  updateTrackDurationIfMissing: jest.fn(async () => {}),
  upsertTracks: jest.fn(async () => []),
}));

jest.mock('@/services/playbackService', () => ({
  localPlaybackService: {
    setStatusListener: jest.fn(),
    setTrackChangedListener: jest.fn(),
    loadQueueAndPlay: jest.fn(async () => {}),
    loadAndPlay: jest.fn(async () => {}),
    skipToIndex: jest.fn(),
    syncQueueOrder: jest.fn(),
    appendToQueue: jest.fn(),
    insertInQueue: jest.fn(),
    removeFromQueue: jest.fn(),
    setRepeatMode: jest.fn(),
    setPlaybackRate: jest.fn(),
    updateLockScreenMetadata: jest.fn(),
    play: jest.fn(),
    pause: jest.fn(),
    seekToSeconds: jest.fn(async () => {}),
    dispose: jest.fn(),
  },
}));

const LOCAL_TRACK: Track = {
  id: 'trk_conv_ui_1',
  providerId: 'local_file',
  providerContentId: 'demo.mp3',
  title: 'Local Demo Track',
  artist: 'Local Artist',
  album: 'Studio Album',
  durationMs: 195_000,
  artworkUri: null,
  localUri: 'file:///data/user/0/com.omnimusic.app.dev/files/imported-audio/demo.mp3',
  playbackMode: 'local_file',
  createdAt: '2026-12-07T00:00:00Z',
  updatedAt: '2026-12-07T00:00:00Z',
};

const REMOTE_TRACK: Track = {
  ...LOCAL_TRACK,
  id: 'trk_conv_remote_1',
  providerId: 'youtube_official',
  providerContentId: 'dQw4w9WgXcQ',
  title: 'Remote Stream Track',
  localUri: null,
  playbackMode: 'extracted_stream',
};

const CONVERTED_TRACK: Track = {
  ...LOCAL_TRACK,
  id: 'trk_conv_output_1',
  title: 'Local Demo Track (M4A 256 kbps)',
  localUri:
    'file:///data/user/0/com.omnimusic.app.dev/files/converted-audio/Local_Demo_Track_256k_10.m4a',
};

describe('ConverterScreen', () => {
  const startConversionMock = jest.fn(async () => {});
  const cancelConversionMock = jest.fn();
  const inspectSelectedTrackMock = jest.fn(async () => null);
  const playTrackMock = jest.fn(async () => {});

  beforeEach(() => {
    jest.clearAllMocks();
    useLibraryStore.setState({
      tracks: [LOCAL_TRACK, REMOTE_TRACK],
      isImporting: false,
      importLocalFiles: jest.fn(async () => null),
    });
    usePlaybackStore.setState({
      playTrack: playTrackMock,
    });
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
      inspectSelectedTrack: inspectSelectedTrackMock,
      startConversion: startConversionMock,
      cancelConversion: cancelConversionMock,
    });
  });

  it('shows only eligible local tracks, hides remote streams, and triggers conversion', async () => {
    await render(<ConverterScreen />);

    expect(screen.getByText(STRINGS.converter.policyBannerTitle)).toBeTruthy();
    expect(screen.getAllByText('Local Demo Track').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Remote Stream Track')).toBeNull();

    await fireEvent.press(
      screen.getByLabelText(
        STRINGS.accessibility.converterFormatOption(STRINGS.converter.formatOptions.wav_pcm),
      ),
    );
    expect(useConversionStore.getState().outputFormat).toBe('wav_pcm');

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.converterStartButton));
    expect(startConversionMock).toHaveBeenCalledWith(false);
  });

  it('renders warning confirmation, live progress with cancel, and play converted action', async () => {
    useConversionStore.setState({
      status: 'awaitingConfirmation',
      environmentCheck: {
        ok: true,
        sourceBytes: 90 * 1024 * 1024,
        estimatedOutputBytes: 40 * 1024 * 1024,
        availableStorageBytes: 500 * 1024 * 1024,
        hasSufficientStorage: true,
        isLargeFile: true,
        batteryLevelPercent: 12,
        isCharging: false,
        isPowerSaveMode: false,
        batteryWarningCode: 'LOW_BATTERY',
        errorCode: null,
        errorMessage: null,
      },
    });

    const { rerender } = await render(<ConverterScreen />);
    expect(screen.getByText(STRINGS.converter.largeFileWarning)).toBeTruthy();
    expect(screen.getByText(STRINGS.converter.lowBatteryWarning)).toBeTruthy();

    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.converterConfirmProceedButton),
    );
    expect(startConversionMock).toHaveBeenCalledWith(true);

    await act(async () => {
      useConversionStore.setState({
        status: 'converting',
        progressPercent: 64,
        elapsedMs: 3_000,
      });
    });
    await rerender(<ConverterScreen />);
    expect(screen.getByText(STRINGS.converter.progressPercentLabel(64))).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.converterCancelButton));
    expect(cancelConversionMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      useConversionStore.setState({
        status: 'completed',
        progressPercent: 100,
        completedDetails: {
          outputUri: CONVERTED_TRACK.localUri ?? '',
          outputFileName: 'Local_Demo_Track_256k_10.m4a',
          outputSizeBytes: 6_200_000,
          sourceSizeBytes: 12_000_000,
          durationMs: 195_000,
          elapsedMs: 4_500,
          mimeType: 'audio/mp4',
        },
        convertedTrack: CONVERTED_TRACK,
      });
    });
    await rerender(<ConverterScreen />);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.converterPlayOutputButton));
    expect(mockNavigate).toHaveBeenCalledWith('Player');
    expect(playTrackMock).toHaveBeenCalledWith(CONVERTED_TRACK, [CONVERTED_TRACK]);
  });
});
