import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
  type AudioStatus,
} from 'expo-audio';

type StatusListener = (status: AudioStatus) => void;

interface EventSubscription {
  remove(): void;
}

class LocalAudioPlaybackService {
  private player: AudioPlayer | null = null;
  private subscription: EventSubscription | null = null;
  private audioModeConfigured = false;
  private listener: StatusListener | null = null;

  setStatusListener(listener: StatusListener | null): void {
    this.listener = listener;
  }

  private async ensureAudioMode(): Promise<void> {
    if (this.audioModeConfigured) {
      return;
    }
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      interruptionMode: 'doNotMix',
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
    });
    this.audioModeConfigured = true;
  }

  async loadAndPlay(uri: string): Promise<void> {
    await this.ensureAudioMode();

    if (!this.player) {
      const player = createAudioPlayer({ uri }, { updateInterval: 250 });
      this.player = player;
      this.subscription = player.addListener('playbackStatusUpdate', (status) => {
        this.listener?.(status);
      });
    } else {
      this.player.replace({ uri });
    }

    this.player.play();
  }

  play(): void {
    this.player?.play();
  }

  pause(): void {
    this.player?.pause();
  }

  async seekToSeconds(seconds: number): Promise<void> {
    if (!this.player) {
      return;
    }
    const safeSeconds = Math.max(0, seconds);
    await this.player.seekTo(safeSeconds);
  }

  dispose(): void {
    this.subscription?.remove();
    this.subscription = null;
    this.player?.remove();
    this.player = null;
  }
}

export const localPlaybackService = new LocalAudioPlaybackService();
