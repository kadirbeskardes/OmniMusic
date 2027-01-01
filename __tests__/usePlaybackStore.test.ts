import { STRINGS } from '@/constants/strings';
import { getSetting, setSetting } from '@/database/settingsRepository';
import { recordPlayHistory, updateTrackDurationIfMissing } from '@/database/trackRepository';
import {
  localPlaybackService,
  type PlaybackStatusPayload,
  type PlaybackTrackChangedPayload,
} from '@/services/playbackService';
import { useLibraryStore } from '@/store/useLibraryStore';
import {
  PLAYBACK_REPEAT_MODE_KEY,
  PLAYBACK_SHUFFLE_ENABLED_KEY,
  usePlaybackStore,
} from '@/store/usePlaybackStore';
import type { Track } from '@/types/music';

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
    setTrackChangedListener: jest.fn(),
    loadQueueAndPlay: jest.fn(async () => {}),
    loadAndPlay: jest.fn(async () => {}),
    skipToIndex: jest.fn(),
    syncQueueOrder: jest.fn(),
    appendToQueue: jest.fn(),
    insertInQueue: jest.fn(),
    removeFromQueue: jest.fn(),
    setRepeatMode: jest.fn(),
    updateLockScreenMetadata: jest.fn(),
    play: jest.fn(),
    pause: jest.fn(),
    seekToSeconds: jest.fn(async () => {}),
    dispose: jest.fn(),
  },
}));

const capturedStatusListener = (localPlaybackService.setStatusListener as jest.Mock).mock
  .calls[0]?.[0] as ((status: PlaybackStatusPayload) => void) | undefined;

const capturedTrackChangedListener = (localPlaybackService.setTrackChangedListener as jest.Mock)
  .mock.calls[0]?.[0] as ((event: PlaybackTrackChangedPayload) => void) | undefined;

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

const TRACK_C: Track = {
  id: 'trk_c',
  providerId: 'local_file',
  providerContentId: 'c.mp3',
  title: 'Track C',
  artist: 'Artist C',
  album: 'Album C',
  durationMs: 180_000,
  artworkUri: null,
  localUri: 'file:///docs/c.mp3',
  playbackMode: 'local_file',
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:00:00Z',
};

function makeStatus(overrides: Partial<PlaybackStatusPayload> = {}): PlaybackStatusPayload {
  return {
    id: 'pl_1',
    currentIndex: 0,
    trackCount: 2,
    currentTime: 0,
    duration: 0,
    playing: true,
    isBuffering: false,
    isLoaded: true,
    playbackRate: 1,
    muted: false,
    volume: 1,
    loop: 'none',
    didJustFinish: false,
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
      originalQueue: [],
      queue: [],
      currentIndex: -1,
      currentTrack: null,
      isPlaying: false,
      isLoaded: false,
      positionMs: 0,
      durationMs: 0,
      isShuffleEnabled: false,
      repeatMode: 'off',
      errorMessage: null,
    });
  });

  it('rejects missing localUri and ignores non-fatal history failures', async () => {
    await usePlaybackStore.getState().playTrack({ ...TRACK_A, localUri: null });
    expect(usePlaybackStore.getState().errorMessage).toBe(STRINGS.player.localFileMissing);
    expect(localPlaybackService.loadQueueAndPlay).not.toHaveBeenCalled();

    (recordPlayHistory as jest.Mock).mockRejectedValueOnce(new Error('DB locked'));
    await usePlaybackStore.getState().playTrack(TRACK_A, [TRACK_A, TRACK_B]);

    expect(localPlaybackService.loadQueueAndPlay).toHaveBeenCalledWith(
      [
        expect.objectContaining({ uri: 'file:///docs/a.mp3', title: 'Track A' }),
        expect.objectContaining({ uri: 'file:///docs/b.mp3', title: 'Track B' }),
      ],
      0,
      'off',
    );
    expect(usePlaybackStore.getState()).toMatchObject({
      currentTrack: TRACK_A,
      currentIndex: 0,
      isPlaying: true,
      errorMessage: null,
    });
  });

  it('ignores stale load failures from superseded playTrack calls', async () => {
    const deferredFirst: { reject: ((err: Error) => void) | null } = { reject: null };
    (localPlaybackService.loadQueueAndPlay as jest.Mock)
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
    deferredFirst.reject?.(new Error('Old source failed'));
    await firstPlay;

    expect(usePlaybackStore.getState()).toMatchObject({
      currentTrack: TRACK_B,
      isPlaying: true,
      errorMessage: null,
    });
  });

  it('syncs duration, native trackChanged events, end-of-queue replay, and errors', async () => {
    expect(capturedStatusListener).toBeDefined();
    expect(capturedTrackChangedListener).toBeDefined();

    await usePlaybackStore.getState().playTrack(TRACK_A, [TRACK_A, TRACK_B]);

    capturedStatusListener?.(makeStatus({ currentTime: 5, duration: 150, playing: true }));
    await Promise.resolve();

    expect(updateTrackDurationIfMissing).toHaveBeenCalledWith(expect.anything(), 'trk_a', 150_000);
    expect(usePlaybackStore.getState().positionMs).toBe(5_000);
    expect(usePlaybackStore.getState().durationMs).toBe(150_000);

    // Native ExoPlayer/lockscreen advances to Track B
    capturedTrackChangedListener?.({ previousIndex: 0, currentIndex: 1 });
    await Promise.resolve();

    expect(usePlaybackStore.getState()).toMatchObject({
      currentIndex: 1,
      currentTrack: TRACK_B,
    });
    expect(localPlaybackService.updateLockScreenMetadata).toHaveBeenCalledWith(
      expect.objectContaining({ uri: 'file:///docs/b.mp3', title: 'Track B' }),
    );
    expect(recordPlayHistory).toHaveBeenCalledWith(expect.anything(), 'trk_b', 0);

    // End of queue when repeatMode === 'off'
    capturedStatusListener?.(makeStatus({ didJustFinish: true, playing: false, currentTime: 200 }));
    expect(usePlaybackStore.getState()).toMatchObject({
      isPlaying: false,
      positionMs: 0,
    });

    await usePlaybackStore.getState().togglePlayPause();
    expect(localPlaybackService.seekToSeconds).toHaveBeenCalledWith(0);
    expect(localPlaybackService.play).toHaveBeenCalledTimes(1);
    expect(usePlaybackStore.getState().isPlaying).toBe(true);

    capturedStatusListener?.(makeStatus({ error: { message: 'Decoder error', code: 2001 } }));
    expect(usePlaybackStore.getState()).toMatchObject({
      isPlaying: false,
      errorMessage: STRINGS.player.playbackFailed,
    });
  });

  it('supports shuffle, repeat cycling, queue management, and persisted settings', async () => {
    (getSetting as jest.Mock).mockImplementation(async (_db: unknown, key: string) => {
      if (key === PLAYBACK_REPEAT_MODE_KEY) {
        return 'all';
      }
      if (key === PLAYBACK_SHUFFLE_ENABLED_KEY) {
        return 'true';
      }
      return null;
    });

    await usePlaybackStore.getState().loadPlaybackSettings();
    expect(usePlaybackStore.getState()).toMatchObject({
      repeatMode: 'all',
      isShuffleEnabled: true,
    });

    await usePlaybackStore.getState().playTrack(TRACK_A, [TRACK_A, TRACK_B]);
    expect(usePlaybackStore.getState().queue[0]?.id).toBe('trk_a');
    expect(usePlaybackStore.getState().currentIndex).toBe(0);

    // Turning shuffle off restores originalQueue
    usePlaybackStore.getState().toggleShuffle();
    expect(usePlaybackStore.getState().isShuffleEnabled).toBe(false);
    expect(usePlaybackStore.getState().queue.map((t) => t.id)).toEqual(['trk_a', 'trk_b']);
    expect(setSetting).toHaveBeenCalledWith(
      expect.anything(),
      PLAYBACK_SHUFFLE_ENABLED_KEY,
      'false',
    );

    // Add and move queue items
    await usePlaybackStore.getState().addToQueue(TRACK_C);
    expect(usePlaybackStore.getState().queue.map((t) => t.id)).toEqual(['trk_a', 'trk_b', 'trk_c']);
    expect(localPlaybackService.appendToQueue).toHaveBeenCalledTimes(1);

    usePlaybackStore.getState().moveQueueItem(2, 1);
    expect(usePlaybackStore.getState().queue.map((t) => t.id)).toEqual(['trk_a', 'trk_c', 'trk_b']);
    expect(localPlaybackService.syncQueueOrder).toHaveBeenCalled();

    // Repeat mode wrap-around on previous/next
    await usePlaybackStore.getState().playPrevious();
    expect(usePlaybackStore.getState().currentTrack?.id).toBe('trk_b');

    await usePlaybackStore.getState().playNext();
    expect(usePlaybackStore.getState().currentTrack?.id).toBe('trk_a');

    // Cycle repeat: all -> one -> off
    usePlaybackStore.getState().cycleRepeatMode();
    expect(usePlaybackStore.getState().repeatMode).toBe('one');
    expect(localPlaybackService.setRepeatMode).toHaveBeenLastCalledWith('one');

    usePlaybackStore.getState().cycleRepeatMode();
    expect(usePlaybackStore.getState().repeatMode).toBe('off');
    expect(localPlaybackService.setRepeatMode).toHaveBeenLastCalledWith('off');

    // Remove non-active and active queue items
    await usePlaybackStore.getState().removeFromQueue(1);
    expect(usePlaybackStore.getState().queue.map((t) => t.id)).toEqual(['trk_a', 'trk_b']);
    await usePlaybackStore.getState().removeFromQueue(0);
    expect(usePlaybackStore.getState().queue.map((t) => t.id)).toEqual(['trk_b']);
    expect(usePlaybackStore.getState().currentTrack?.id).toBe('trk_b');

    // Removing last item clears playback
    await usePlaybackStore.getState().removeFromQueue(0);
    expect(usePlaybackStore.getState().currentTrack).toBeNull();
    expect(usePlaybackStore.getState().queue).toEqual([]);
  });

  it('handles playNextInQueue, playPrevious 3s threshold, and seek clamping', async () => {
    await usePlaybackStore.getState().playTrack(TRACK_B, [TRACK_A, TRACK_B]);
    await usePlaybackStore.getState().playNextInQueue(TRACK_C);
    expect(usePlaybackStore.getState().queue.map((t) => t.id)).toEqual(['trk_a', 'trk_b', 'trk_c']);
    expect(localPlaybackService.insertInQueue).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Track C' }),
      2,
    );

    usePlaybackStore.setState({ positionMs: 5_000 });
    await usePlaybackStore.getState().playPrevious();
    expect(localPlaybackService.seekToSeconds).toHaveBeenLastCalledWith(0);

    usePlaybackStore.setState({ positionMs: 1_000 });
    await usePlaybackStore.getState().playPrevious();
    expect(usePlaybackStore.getState().currentTrack?.id).toBe('trk_a');

    await usePlaybackStore.getState().seekToMs(999_999);
    expect(localPlaybackService.seekToSeconds).toHaveBeenLastCalledWith(
      (TRACK_A.durationMs ?? 0) > 0 ? (TRACK_A.durationMs ?? 0) / 1000 : 999.999,
    );

    await usePlaybackStore.getState().seekToMs(-500);
    expect(localPlaybackService.seekToSeconds).toHaveBeenLastCalledWith(0);
  });

  it('supports clearQueue, syncUpdatedTrack, batch removeTracksFromQueue, and paused skips', async () => {
    await usePlaybackStore.getState().playTrack(TRACK_A, [TRACK_A, TRACK_B, TRACK_C]);

    const updatedA: Track = {
      ...TRACK_A,
      title: 'Track A (Remastered)',
      artist: 'New Artist',
    };
    usePlaybackStore.getState().syncUpdatedTrack(updatedA);
    expect(usePlaybackStore.getState().currentTrack).toEqual(updatedA);
    expect(usePlaybackStore.getState().queue[0]).toEqual(updatedA);
    expect(usePlaybackStore.getState().originalQueue[0]).toEqual(updatedA);
    expect(localPlaybackService.updateLockScreenMetadata).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Track A (Remastered)', artist: 'New Artist' }),
    );

    // Pause before removing active track so skipToIndex receives shouldPlay=false
    usePlaybackStore.getState().togglePlayPause();
    expect(usePlaybackStore.getState().isPlaying).toBe(false);

    await usePlaybackStore.getState().removeTracksFromQueue(['trk_a', 'trk_c']);
    expect(usePlaybackStore.getState().queue.map((item) => item.id)).toEqual(['trk_b']);
    expect(usePlaybackStore.getState().currentTrack?.id).toBe('trk_b');
    expect(localPlaybackService.skipToIndex).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ title: 'Track B' }),
      false,
    );

    usePlaybackStore.getState().clearQueue();
    expect(localPlaybackService.dispose).toHaveBeenCalled();
    expect(usePlaybackStore.getState()).toMatchObject({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      currentTrack: null,
      isPlaying: false,
      positionMs: 0,
      durationMs: 0,
      errorMessage: null,
    });
  });

  it('clears stale error on playing, keeps 0 position after end-of-queue finish, and guards repeat sync while active', async () => {
    await usePlaybackStore.getState().playTrack(TRACK_A, [TRACK_A, TRACK_B]);

    // Trigger playback error then recover via playing=true status
    capturedStatusListener?.(makeStatus({ error: { message: 'Network stall', code: 500 } }));
    expect(usePlaybackStore.getState().errorMessage).toBe(STRINGS.player.playbackFailed);

    capturedStatusListener?.(makeStatus({ playing: true, currentTime: 10, duration: 120 }));
    expect(usePlaybackStore.getState().errorMessage).toBeNull();

    // Active track prevents loadPlaybackSettings from resetting native repeat mode
    (getSetting as jest.Mock).mockImplementation(async (_db: unknown, key: string) =>
      key === PLAYBACK_REPEAT_MODE_KEY ? 'all' : null,
    );
    const prevSetRepeatCalls = (localPlaybackService.setRepeatMode as jest.Mock).mock.calls.length;
    await usePlaybackStore.getState().loadPlaybackSettings();
    expect((localPlaybackService.setRepeatMode as jest.Mock).mock.calls.length).toBe(
      prevSetRepeatCalls,
    );

    // End of queue with repeatMode='off' keeps positionMs at 0 even if idle status reports currentTime > 0
    usePlaybackStore.setState({ repeatMode: 'off' });
    capturedStatusListener?.(makeStatus({ didJustFinish: true, playing: false, currentTime: 120 }));
    expect(usePlaybackStore.getState().positionMs).toBe(0);

    capturedStatusListener?.(
      makeStatus({ didJustFinish: false, playing: false, currentTime: 120 }),
    );
    expect(usePlaybackStore.getState().positionMs).toBe(0);

    // single_lazy mode advances cleanly on finish
    const lazyRemoteTrack: Track = {
      ...TRACK_C,
      localUri: null,
      playbackMode: 'extracted_stream',
      providerId: 'youtube_official',
      providerContentId: 'dQw4w9WgXcQ',
    };
    await usePlaybackStore.getState().playTrack(TRACK_A, [TRACK_A, TRACK_B, lazyRemoteTrack]);
    const loadCallsBeforeFinish = (localPlaybackService.loadQueueAndPlay as jest.Mock).mock.calls
      .length;
    capturedStatusListener?.(makeStatus({ didJustFinish: true, playing: false }));
    await Promise.resolve();
    await Promise.resolve();
    expect(localPlaybackService.loadQueueAndPlay).toHaveBeenCalledTimes(loadCallsBeforeFinish + 1);
    expect(usePlaybackStore.getState().currentTrack?.id).toBe('trk_b');
  });
});
