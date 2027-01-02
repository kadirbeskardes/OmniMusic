import {
  createAudioPlaylist,
  setAudioModeAsync,
  type AudioLockScreenOptions,
  type AudioMetadata,
  type AudioPlaylist,
  type AudioPlaylistLoopMode,
  type AudioPlaylistStatus,
  type AudioSource,
} from 'expo-audio';

import type { RepeatMode } from '@/types/music';

export interface PlaybackTrackMetadata {
  readonly uri: string;
  readonly title: string;
  readonly artist?: string | null;
  readonly album?: string | null;
  readonly artworkUri?: string | null;
}

export type PlaybackStatusPayload = AudioPlaylistStatus & {
  readonly error?: unknown;
};

export interface PlaybackTrackChangedPayload {
  readonly previousIndex: number;
  readonly currentIndex: number;
}

type StatusListener = (status: PlaybackStatusPayload) => void;
type TrackChangedListener = (event: PlaybackTrackChangedPayload) => void;

interface EventSubscription {
  remove(): void;
}

const LOCK_SCREEN_OPTIONS: AudioLockScreenOptions = {
  showSeekForward: false,
  showSeekBackward: false,
  showNextTrack: true,
  showPreviousTrack: true,
};

function isValidArtworkUrl(raw: string | null | undefined): raw is string {
  if (!raw) {
    return false;
  }
  return raw.startsWith('https://') || raw.startsWith('file://');
}

function toAudioMetadata(item: PlaybackTrackMetadata): AudioMetadata {
  return {
    title: item.title,
    artist: item.artist ?? undefined,
    albumTitle: item.album ?? undefined,
    artworkUrl: isValidArtworkUrl(item.artworkUri) ? item.artworkUri : undefined,
  };
}

function toAudioSource(item: PlaybackTrackMetadata): AudioSource {
  return {
    uri: item.uri,
    name: item.title,
  };
}

export function repeatModeToLoopMode(mode: RepeatMode): AudioPlaylistLoopMode {
  switch (mode) {
    case 'all':
      return 'all';
    case 'one':
      return 'single';
    default:
      return 'none';
  }
}

function hasSameQueueUris(
  existing: readonly PlaybackTrackMetadata[],
  next: readonly PlaybackTrackMetadata[],
): boolean {
  if (existing.length !== next.length) {
    return false;
  }
  return existing.every((item, index) => item.uri === next[index]?.uri);
}

class LocalAudioPlaybackService {
  private playlist: AudioPlaylist | null = null;
  private statusSubscription: EventSubscription | null = null;
  private trackChangedSubscription: EventSubscription | null = null;
  private loadedItems: PlaybackTrackMetadata[] = [];
  private activeIndex = 0;
  private audioModeConfigured = false;
  private currentPlaybackRate = 1;
  private statusListener: StatusListener | null = null;
  private trackChangedListener: TrackChangedListener | null = null;
  private suppressTrackChanged = false;

  setStatusListener(listener: StatusListener | null): void {
    this.statusListener = listener;
  }

  setTrackChangedListener(listener: TrackChangedListener | null): void {
    this.trackChangedListener = listener;
  }

  private async ensureAudioMode(): Promise<void> {
    if (this.audioModeConfigured) {
      return;
    }
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMixPersistent',
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
    });
    this.audioModeConfigured = true;
  }

  private teardownPlaylist(): void {
    this.statusSubscription?.remove();
    this.statusSubscription = null;
    this.trackChangedSubscription?.remove();
    this.trackChangedSubscription = null;

    if (this.playlist) {
      try {
        this.playlist.pause();
        this.playlist.clearLockScreenControls();
        this.playlist.clear();
        this.playlist.destroy();
      } catch {
        // Ignore native teardown failures during rapid queue replacement.
      }
      this.playlist = null;
    }

    this.loadedItems = [];
    this.activeIndex = 0;
  }

  async loadQueueAndPlay(
    items: readonly PlaybackTrackMetadata[],
    startIndex: number,
    repeatMode: RepeatMode,
  ): Promise<void> {
    if (items.length === 0) {
      return;
    }

    await this.ensureAudioMode();

    const safeIndex = Math.max(0, Math.min(startIndex, items.length - 1));
    const activeItem = items[safeIndex];
    if (!activeItem) {
      return;
    }

    const loopMode = repeatModeToLoopMode(repeatMode);

    if (this.playlist && hasSameQueueUris(this.loadedItems, items)) {
      this.playlist.loop = loopMode;
      if (this.currentPlaybackRate !== 1) {
        this.playlist.playbackRate = this.currentPlaybackRate;
      }
      this.loadedItems = [...items];

      if (this.activeIndex !== safeIndex) {
        this.activeIndex = safeIndex;
        this.suppressTrackChanged = true;
        try {
          this.playlist.skipTo(safeIndex);
        } finally {
          this.suppressTrackChanged = false;
        }
      } else {
        await this.playlist.seekTo(0);
      }

      this.playlist.updateLockScreenMetadata(toAudioMetadata(activeItem));
      this.playlist.play();
      return;
    }

    this.teardownPlaylist();

    const playlist = createAudioPlaylist({
      sources: items.map(toAudioSource),
      updateInterval: 250,
      loop: loopMode,
    });

    this.playlist = playlist;
    if (this.currentPlaybackRate !== 1) {
      playlist.playbackRate = this.currentPlaybackRate;
    }
    this.loadedItems = [...items];
    this.activeIndex = safeIndex;

    this.statusSubscription = playlist.addListener('playlistStatusUpdate', (status) => {
      this.statusListener?.(status as PlaybackStatusPayload);
    });

    this.trackChangedSubscription = playlist.addListener('trackChanged', (event) => {
      if (this.suppressTrackChanged) {
        return;
      }
      this.activeIndex = event.currentIndex;
      this.trackChangedListener?.(event);
    });

    if (safeIndex > 0) {
      this.suppressTrackChanged = true;
      try {
        playlist.skipTo(safeIndex);
      } finally {
        this.suppressTrackChanged = false;
      }
    }

    playlist.setActiveForLockScreen(true, toAudioMetadata(activeItem), LOCK_SCREEN_OPTIONS);
    playlist.play();
  }

  async loadAndPlay(uri: string, metadata?: Omit<PlaybackTrackMetadata, 'uri'>): Promise<void> {
    await this.loadQueueAndPlay(
      [
        {
          uri,
          title: metadata?.title ?? uri,
          artist: metadata?.artist,
          album: metadata?.album,
          artworkUri: metadata?.artworkUri,
        },
      ],
      0,
      'off',
    );
  }

  skipToIndex(index: number, metadata: PlaybackTrackMetadata, shouldPlay = true): void {
    if (!this.playlist || index < 0 || index >= this.loadedItems.length) {
      return;
    }
    this.activeIndex = index;
    this.suppressTrackChanged = true;
    try {
      this.playlist.skipTo(index);
    } finally {
      this.suppressTrackChanged = false;
    }
    this.playlist.updateLockScreenMetadata(toAudioMetadata(metadata));
    if (shouldPlay) {
      this.playlist.play();
    } else {
      this.playlist.pause();
    }
  }

  syncQueueOrder(
    items: readonly PlaybackTrackMetadata[],
    newActiveIndex: number,
    repeatMode: RepeatMode,
  ): void {
    if (!this.playlist || items.length === 0) {
      this.loadedItems = [...items];
      this.activeIndex = Math.max(0, newActiveIndex);
      return;
    }

    if (newActiveIndex < 0 || newActiveIndex >= items.length) {
      return;
    }

    const oldIndex = this.activeIndex;
    const oldActive = this.loadedItems[oldIndex];
    const nextActive = items[newActiveIndex];
    if (!oldActive || !nextActive || oldActive.uri !== nextActive.uri) {
      return;
    }

    this.suppressTrackChanged = true;
    try {
      for (let i = this.loadedItems.length - 1; i > oldIndex; i -= 1) {
        this.playlist.remove(i);
      }
      for (let i = oldIndex - 1; i >= 0; i -= 1) {
        this.playlist.remove(i);
      }
      for (let i = 0; i < newActiveIndex; i += 1) {
        const item = items[i];
        if (item) {
          this.playlist.insert(toAudioSource(item), i);
        }
      }
      for (let i = newActiveIndex + 1; i < items.length; i += 1) {
        const item = items[i];
        if (item) {
          this.playlist.add(toAudioSource(item));
        }
      }
      this.loadedItems = [...items];
      this.activeIndex = newActiveIndex;
      this.playlist.loop = repeatModeToLoopMode(repeatMode);
    } finally {
      this.suppressTrackChanged = false;
    }
  }

  appendToQueue(item: PlaybackTrackMetadata): void {
    if (!this.playlist) {
      return;
    }
    this.loadedItems.push(item);
    this.playlist.add(toAudioSource(item));
  }

  insertInQueue(item: PlaybackTrackMetadata, index: number): void {
    if (!this.playlist) {
      return;
    }
    const clampedIndex = Math.max(0, Math.min(index, this.loadedItems.length));
    this.loadedItems.splice(clampedIndex, 0, item);
    if (clampedIndex <= this.activeIndex) {
      this.activeIndex += 1;
    }
    this.suppressTrackChanged = true;
    try {
      this.playlist.insert(toAudioSource(item), clampedIndex);
    } finally {
      this.suppressTrackChanged = false;
    }
  }

  removeFromQueue(index: number): void {
    if (!this.playlist || index < 0 || index >= this.loadedItems.length) {
      return;
    }
    this.loadedItems.splice(index, 1);
    if (index < this.activeIndex) {
      this.activeIndex -= 1;
    } else if (this.activeIndex >= this.loadedItems.length) {
      this.activeIndex = Math.max(0, this.loadedItems.length - 1);
    }
    this.suppressTrackChanged = true;
    try {
      this.playlist.remove(index);
    } finally {
      this.suppressTrackChanged = false;
    }
  }

  setRepeatMode(mode: RepeatMode): void {
    if (!this.playlist) {
      return;
    }
    this.playlist.loop = repeatModeToLoopMode(mode);
  }

  setPlaybackRate(rate: number): void {
    const clamped = Number.isFinite(rate) ? Math.min(2, Math.max(0.5, rate)) : 1;
    this.currentPlaybackRate = clamped;
    if (this.playlist) {
      this.playlist.playbackRate = clamped;
    }
  }

  updateLockScreenMetadata(item: PlaybackTrackMetadata): void {
    if (!this.playlist) {
      return;
    }
    this.playlist.updateLockScreenMetadata(toAudioMetadata(item));
  }

  play(): void {
    this.playlist?.play();
  }

  pause(): void {
    this.playlist?.pause();
  }

  async seekToSeconds(seconds: number): Promise<void> {
    if (!this.playlist) {
      return;
    }
    const safeSeconds = Math.max(0, seconds);
    await this.playlist.seekTo(safeSeconds);
  }

  dispose(): void {
    this.teardownPlaylist();
  }
}

export const localPlaybackService = new LocalAudioPlaybackService();
