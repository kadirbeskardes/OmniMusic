import type { AudioStatus } from 'expo-audio';

import { STRINGS } from '@/constants/strings';
import { recordPlayHistory, updateTrackDurationIfMissing } from '@/database/trackRepository';
import { localPlaybackService } from '@/services/playbackService';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import type { Track } from '@/types/music';

jest.mock('@/database/client', () => ({
  runWithDatabase: jest.fn(async (task: (db: unknown) => Promise<unknown>) => task({})),
}));

jest.mock('@/database/trackRepository', () => ({
  recordPlayHistory: jest.fn(async () => {}),
  updateTrackDurationIfMissing: jest.fn(async () => {}),
}));

jest.mock('@/store/useLibraryStore', () => ({
  useLibraryStore: {
    getState: jest.fn(() => ({
      refreshLibraryData: jest.fn(async () => {}),
    })),
  },
}));

jest.mock('@/services/playbackService', () => ({
  localPlaybackService: {
    setStatusListener: jest.fn(),
    loadAndPlay: jest.fn(async () => {}),
    play: jest.fn(),
    pause: jest.fn(),
    seekToSeconds: jest.fn(async () => {}),
    dispose: jest.fn(),
  },
}));

const capturedStatusListener = (localPlaybackService.setStatusListener as jest.Mock).mock
  .calls[0]?.[0] as ((status: AudioStatus) => void) | undefined;

const TRACK_A: Track = {
  id: 'trk_a',
  providerId: 'local_file',
  providerContentId: 'a.mp3',
  title: 'Track A',
  artist: 'Artist A',
  album: 'Album A',
  durationMs: null,
  artworkUri: null,
  localUri: 'file:///docs/a.mp3',
  playbackMode: 'local_file',
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:00:00Z',
};

const TRACK_B: Track = {
  id: 'trk_b',
  providerId: 'local_file',
  providerContentId: 'b.mp3',
  title: 'Track B',
  artist: 'Artist B',
  album: 'Album B',
  durationMs: 200_000,
  artworkUri: null,
  localUri: 'file:///docs/b.mp3',
  playbackMode: 'local_file',
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:00:00Z',
};

function makeStatus(overrides: Partial<AudioStatus> = {}): AudioStatus {
  return {
    id: 'p1',
    currentTime: 0,
    playbackState: 'ready',
    timeControlStatus: 'playing',
    reasonForWaitingToPlay: '',
    mute: false,
    duration: 0,
    playing: true,
    loop: false,
    didJustFinish: false,
    isBuffering: false,
    isLoaded: true,
    playbackRate: 1,
    shouldCorrectPitch: true,
    isLive: false,
    currentOffsetFromLive: null,
    error: null,
    ...overrides,
  };
}

describe('usePlaybackStore', () => {
  const mockRefreshLibraryData = jest.fn(async () => {});

  beforeEach(() => {
    jest.clearAllMocks();
    (useLibraryStore.getState as jest.Mock).mockReturnValue({
      refreshLibraryData: mockRefreshLibraryData,
    });
    usePlaybackStore.getState().disposePlayback();
    usePlaybackStore.setState({
      queue: [],
      currentIndex: -1,
      currentTrack: null,
      isPlaying: false,
      isLoaded: false,
      positionMs: 0,
      durationMs: 0,
      errorMessage: null,
    });
  });

  it('rejects missing localUri and ignores non-fatal history failures', async () => {
    await usePlaybackStore.getState().playTrack({ ...TRACK_A, localUri: null });
    expect(usePlaybackStore.getState().errorMessage).toBe(STRINGS.player.localFileMissing);
    expect(localPlaybackService.loadAndPlay).not.toHaveBeenCalled();

    (recordPlayHistory as jest.Mock).mockRejectedValueOnce(new Error('DB locked'));
    await usePlaybackStore.getState().playTrack(TRACK_A, [TRACK_A, TRACK_B]);

    expect(localPlaybackService.loadAndPlay).toHaveBeenCalledWith('file:///docs/a.mp3');
    expect(usePlaybackStore.getState()).toMatchObject({
      currentTrack: TRACK_A,
      currentIndex: 0,
      isPlaying: true,
      errorMessage: null,
    });
  });

  it('ignores stale load failures from superseded playTrack calls', async () => {
    const deferredFirst: { reject: ((err: Error) => void) | null } = { reject: null };
    (localPlaybackService.loadAndPlay as jest.Mock)
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            deferredFirst.reject = reject;
          }),
      )
      .mockResolvedValueOnce(undefined);

    const firstPlay = usePlaybackStore.getState().playTrack(TRACK_A, [TRACK_A, TRACK_B]);
    const secondPlay = usePlaybackStore.getState().playTrack(TRACK_B, [TRACK_A, TRACK_B]);

    await secondPlay;
    expect(deferredFirst.reject).not.toBeNull();
    deferredFirst.reject?.(new Error('Old source failed'));
    await firstPlay;

    expect(usePlaybackStore.getState()).toMatchObject({
      currentTrack: TRACK_B,
      isPlaying: true,
      errorMessage: null,
    });
  });

  it('backfills duration, auto-advances, and rewinds before replaying', async () => {
    expect(capturedStatusListener).toBeDefined();

    await usePlaybackStore.getState().playTrack(TRACK_A, [TRACK_A, TRACK_B]);

    capturedStatusListener?.(makeStatus({ currentTime: 5, duration: 150, playing: true }));
    await Promise.resolve();

    expect(updateTrackDurationIfMissing).toHaveBeenCalledWith(expect.anything(), 'trk_a', 150_000);
    expect(usePlaybackStore.getState().positionMs).toBe(5_000);
    expect(usePlaybackStore.getState().durationMs).toBe(150_000);

    capturedStatusListener?.(makeStatus({ didJustFinish: true, playing: false, currentTime: 150 }));
    await Promise.resolve();

    expect(localPlaybackService.loadAndPlay).toHaveBeenLastCalledWith('file:///docs/b.mp3');
    expect(usePlaybackStore.getState().currentTrack?.id).toBe('trk_b');

    capturedStatusListener?.(makeStatus({ didJustFinish: true, playing: false, currentTime: 200 }));
    expect(usePlaybackStore.getState()).toMatchObject({
      isPlaying: false,
      positionMs: 0,
    });

    await usePlaybackStore.getState().togglePlayPause();
    expect(localPlaybackService.seekToSeconds).toHaveBeenCalledWith(0);
    expect(localPlaybackService.play).toHaveBeenCalledTimes(1);
    expect(usePlaybackStore.getState().isPlaying).toBe(true);
  });

  it('handles playPrevious thresholds, seek clamping, and player errors', async () => {
    await usePlaybackStore.getState().playTrack(TRACK_B, [TRACK_A, TRACK_B]);

    usePlaybackStore.setState({ positionMs: 5_000 });
    await usePlaybackStore.getState().playPrevious();
    expect(localPlaybackService.seekToSeconds).toHaveBeenCalledWith(0);

    usePlaybackStore.setState({ positionMs: 1_000 });
    await usePlaybackStore.getState().playPrevious();
    expect(localPlaybackService.loadAndPlay).toHaveBeenLastCalledWith('file:///docs/a.mp3');

    await usePlaybackStore.getState().seekToMs(-500);
    expect(localPlaybackService.seekToSeconds).toHaveBeenLastCalledWith(0);

    capturedStatusListener?.(makeStatus({ error: 'Decoder error', playing: true }));
    expect(usePlaybackStore.getState()).toMatchObject({
      isPlaying: false,
      errorMessage: STRINGS.player.playbackFailed,
    });
  });
});
