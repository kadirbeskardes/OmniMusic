import { createAudioPlayer, setAudioModeAsync, type AudioStatus } from 'expo-audio';

import { localPlaybackService } from '@/services/playbackService';

jest.mock('expo-audio', () => {
  const player = {
    play: jest.fn(),
    pause: jest.fn(),
    replace: jest.fn(),
    seekTo: jest.fn(async () => {}),
    remove: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  };
  return {
    setAudioModeAsync: jest.fn(async () => {}),
    createAudioPlayer: jest.fn(() => player),
  };
});

describe('playbackService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localPlaybackService.dispose();
    localPlaybackService.setStatusListener(null);
  });

  it('creates one player, replaces sources, and forwards status', async () => {
    const statusListener = jest.fn();
    localPlaybackService.setStatusListener(statusListener);

    await localPlaybackService.loadAndPlay('file:///music/one.mp3');

    const createdPlayer = (createAudioPlayer as jest.Mock).mock.results[0]?.value as {
      play: jest.Mock;
      pause: jest.Mock;
      replace: jest.Mock;
      seekTo: jest.Mock;
      remove: jest.Mock;
      addListener: jest.Mock;
    };

    expect(setAudioModeAsync).toHaveBeenCalledWith({
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      interruptionMode: 'doNotMix',
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
    });
    expect(createAudioPlayer).toHaveBeenCalledWith(
      { uri: 'file:///music/one.mp3' },
      { updateInterval: 250 },
    );
    expect(createdPlayer.play).toHaveBeenCalledTimes(1);

    const listener = createdPlayer.addListener.mock.calls[0]?.[1] as
      | ((status: AudioStatus) => void)
      | undefined;

    const mockStatus = {
      id: 'p1',
      currentTime: 12,
      playbackState: 'ready',
      timeControlStatus: 'playing',
      reasonForWaitingToPlay: '',
      mute: false,
      duration: 180,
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
    } satisfies AudioStatus;

    listener?.(mockStatus);
    expect(statusListener).toHaveBeenCalledWith(mockStatus);

    await localPlaybackService.loadAndPlay('file:///music/two.mp3');
    expect(createAudioPlayer).toHaveBeenCalledTimes(1);
    expect(createdPlayer.replace).toHaveBeenCalledWith({ uri: 'file:///music/two.mp3' });
    expect(createdPlayer.play).toHaveBeenCalledTimes(2);
  });

  it('controls play/pause, clamps negative seeks, and disposes resources', async () => {
    await localPlaybackService.seekToSeconds(10);

    await localPlaybackService.loadAndPlay('file:///music/one.mp3');
    const createdPlayer = (createAudioPlayer as jest.Mock).mock.results[0]?.value as {
      play: jest.Mock;
      pause: jest.Mock;
      seekTo: jest.Mock;
      remove: jest.Mock;
      addListener: jest.Mock;
    };
    const subscription = createdPlayer.addListener.mock.results[0]?.value as { remove: jest.Mock };

    localPlaybackService.pause();
    localPlaybackService.play();
    await localPlaybackService.seekToSeconds(-4);

    expect(createdPlayer.pause).toHaveBeenCalledTimes(1);
    expect(createdPlayer.play).toHaveBeenCalledTimes(2);
    expect(createdPlayer.seekTo).toHaveBeenCalledTimes(1);
    expect(createdPlayer.seekTo).toHaveBeenCalledWith(0);

    localPlaybackService.dispose();
    expect(subscription.remove).toHaveBeenCalledTimes(1);
    expect(createdPlayer.remove).toHaveBeenCalledTimes(1);
  });
});
