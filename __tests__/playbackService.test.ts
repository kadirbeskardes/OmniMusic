import { createAudioPlaylist, setAudioModeAsync, type AudioPlaylistStatus } from 'expo-audio';

import { localPlaybackService } from '@/services/playbackService';

jest.mock('expo-audio', () => {
  const createMockPlaylist = () => ({
    loop: 'none',
    play: jest.fn(),
    pause: jest.fn(),
    skipTo: jest.fn(),
    seekTo: jest.fn(async () => {}),
    add: jest.fn(),
    insert: jest.fn(),
    remove: jest.fn(),
    clear: jest.fn(),
    destroy: jest.fn(),
    setActiveForLockScreen: jest.fn(),
    updateLockScreenMetadata: jest.fn(),
    clearLockScreenControls: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  });
  return {
    setAudioModeAsync: jest.fn(async () => {}),
    createAudioPlaylist: jest.fn(() => createMockPlaylist()),
  };
});

function makePlaylistStatus(overrides: Partial<AudioPlaylistStatus> = {}): AudioPlaylistStatus {
  return {
    id: 'pl_1',
    currentIndex: 0,
    trackCount: 2,
    currentTime: 12,
    duration: 180,
    playing: true,
    isBuffering: false,
    isLoaded: true,
    playbackRate: 1,
    muted: false,
    volume: 1,
    loop: 'none',
    didJustFinish: false,
    ...overrides,
  };
}

describe('playbackService', () => {
  beforeEach(() => {
    localPlaybackService.dispose();
    localPlaybackService.setStatusListener(null);
    localPlaybackService.setTrackChangedListener(null);
    jest.clearAllMocks();
  });

  it('configures background audio mode, creates playlist with lockscreen controls, and forwards events', async () => {
    const statusListener = jest.fn();
    const trackChangedListener = jest.fn();
    localPlaybackService.setStatusListener(statusListener);
    localPlaybackService.setTrackChangedListener(trackChangedListener);

    await localPlaybackService.loadQueueAndPlay(
      [
        {
          uri: 'file:///music/one.mp3',
          title: 'One',
          artist: 'Artist 1',
          album: 'Album 1',
          artworkUri: 'file:///art/1.jpg',
        },
        {
          uri: 'file:///music/two.mp3',
          title: 'Two',
          artist: null,
          album: null,
          artworkUri: 'invalid-path',
        },
      ],
      1,
      'all',
    );

    expect(setAudioModeAsync).toHaveBeenCalledWith({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMixPersistent',
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
    });

    expect(createAudioPlaylist).toHaveBeenCalledWith({
      sources: [
        { uri: 'file:///music/one.mp3', name: 'One' },
        { uri: 'file:///music/two.mp3', name: 'Two' },
      ],
      updateInterval: 250,
      loop: 'all',
    });

    const playlist = (createAudioPlaylist as jest.Mock).mock.results[0]?.value as {
      skipTo: jest.Mock;
      setActiveForLockScreen: jest.Mock;
      updateLockScreenMetadata: jest.Mock;
      play: jest.Mock;
      addListener: jest.Mock;
    };

    expect(playlist.skipTo).toHaveBeenCalledWith(1);
    expect(playlist.setActiveForLockScreen).toHaveBeenCalledWith(
      true,
      {
        title: 'Two',
        artist: undefined,
        albumTitle: undefined,
        artworkUrl: undefined,
      },
      {
        showSeekForward: false,
        showSeekBackward: false,
        showNextTrack: true,
        showPreviousTrack: true,
      },
    );
    expect(playlist.play).toHaveBeenCalledTimes(1);

    const statusHandler = playlist.addListener.mock.calls.find(
      (call) => call[0] === 'playlistStatusUpdate',
    )?.[1] as ((status: AudioPlaylistStatus) => void) | undefined;
    const trackChangedHandler = playlist.addListener.mock.calls.find(
      (call) => call[0] === 'trackChanged',
    )?.[1] as ((event: { previousIndex: number; currentIndex: number }) => void) | undefined;

    const status = makePlaylistStatus({ currentIndex: 1 });
    statusHandler?.(status);
    expect(statusListener).toHaveBeenCalledWith(status);

    trackChangedHandler?.({ previousIndex: 1, currentIndex: 0 });
    expect(trackChangedListener).toHaveBeenCalledWith({ previousIndex: 1, currentIndex: 0 });

    // Reusing identical queue skips without recreating AudioPlaylist
    await localPlaybackService.loadQueueAndPlay(
      [
        {
          uri: 'file:///music/one.mp3',
          title: 'One',
          artist: 'Artist 1',
          artworkUri: 'file:///art/1.jpg',
        },
        { uri: 'file:///music/two.mp3', title: 'Two' },
      ],
      0,
      'one',
    );
    expect(createAudioPlaylist).toHaveBeenCalledTimes(1);
    expect(playlist.updateLockScreenMetadata).toHaveBeenCalledWith({
      title: 'One',
      artist: 'Artist 1',
      albumTitle: undefined,
      artworkUrl: 'file:///art/1.jpg',
    });
    expect(playlist.play).toHaveBeenCalledTimes(2);
  });

  it('mutates queue order, clamps seeks, updates repeat mode, and disposes cleanly', async () => {
    await localPlaybackService.seekToSeconds(10);

    await localPlaybackService.loadQueueAndPlay(
      [
        { uri: 'file:///music/one.mp3', title: 'One' },
        { uri: 'file:///music/two.mp3', title: 'Two' },
      ],
      0,
      'off',
    );

    const playlist = (createAudioPlaylist as jest.Mock).mock.results[0]?.value as {
      loop: string;
      play: jest.Mock;
      skipTo: jest.Mock;
      pause: jest.Mock;
      seekTo: jest.Mock;
      add: jest.Mock;
      insert: jest.Mock;
      remove: jest.Mock;
      clear: jest.Mock;
      destroy: jest.Mock;
      clearLockScreenControls: jest.Mock;
      addListener: jest.Mock;
    };

    localPlaybackService.appendToQueue({ uri: 'file:///music/three.mp3', title: 'Three' });
    expect(playlist.add).toHaveBeenCalledWith({ uri: 'file:///music/three.mp3', name: 'Three' });

    localPlaybackService.insertInQueue({ uri: 'file:///music/intro.mp3', title: 'Intro' }, 1);
    expect(playlist.insert).toHaveBeenCalledWith(
      { uri: 'file:///music/intro.mp3', name: 'Intro' },
      1,
    );

    localPlaybackService.removeFromQueue(1);
    expect(playlist.remove).toHaveBeenCalledWith(1);

    localPlaybackService.setRepeatMode('one');
    expect(playlist.loop).toBe('single');

    localPlaybackService.pause();
    localPlaybackService.play();
    await localPlaybackService.seekToSeconds(-5);
    expect(playlist.pause).toHaveBeenCalledTimes(1);
    expect(playlist.play).toHaveBeenCalledTimes(2);
    expect(playlist.seekTo).toHaveBeenCalledWith(0);

    localPlaybackService.syncQueueOrder(
      [
        { uri: 'file:///music/three.mp3', title: 'Three' },
        { uri: 'file:///music/one.mp3', title: 'One' },
        { uri: 'file:///music/two.mp3', title: 'Two' },
      ],
      1,
      'all',
    );
    expect(playlist.loop).toBe('all');

    // skipToIndex with shouldPlay=false must explicitly pause instead of auto-playing
    localPlaybackService.skipToIndex(2, { uri: 'file:///music/two.mp3', title: 'Two' }, false);
    expect(playlist.skipTo).toHaveBeenCalledWith(2);
    expect(playlist.pause).toHaveBeenCalledTimes(2);
    expect(playlist.play).toHaveBeenCalledTimes(2);

    localPlaybackService.dispose();
    expect(playlist.clearLockScreenControls).toHaveBeenCalledTimes(1);
    expect(playlist.clear).toHaveBeenCalledTimes(1);
    expect(playlist.destroy).toHaveBeenCalledTimes(1);
  });

  it('applies and clamps playback rate across existing and newly created playlists', async () => {
    localPlaybackService.setPlaybackRate(1.5);
    await localPlaybackService.loadQueueAndPlay(
      [{ uri: 'file:///music/one.mp3', title: 'One' }],
      0,
      'off',
    );
    const playlist = (createAudioPlaylist as jest.Mock).mock.results[0]?.value as {
      playbackRate?: number;
    };
    expect(playlist.playbackRate).toBe(1.5);

    localPlaybackService.setPlaybackRate(4.0);
    expect(playlist.playbackRate).toBe(2);

    localPlaybackService.setPlaybackRate(0.1);
    expect(playlist.playbackRate).toBe(0.5);

    // Reset back to 1x so subsequent tests start cleanly
    localPlaybackService.setPlaybackRate(1);
  });
});
