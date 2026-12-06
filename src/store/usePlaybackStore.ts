import { Linking } from 'react-native';
import { create } from 'zustand';

import { STRINGS } from '@/constants/strings';
import { runWithDatabase } from '@/database/client';
import { getSetting, setSetting } from '@/database/settingsRepository';
import { recordPlayHistory, updateTrackDurationIfMissing } from '@/database/trackRepository';
import {
  resolveTrackOfficialExternalUrl,
  resolveTrackStreamUrl,
} from '@/providers/catalogTrackMapper';
import { parseAndValidateHttpsUrl } from '@/providers/urlSecurity';
import {
  localPlaybackService,
  type PlaybackStatusPayload,
  type PlaybackTrackChangedPayload,
  type PlaybackTrackMetadata,
} from '@/services/playbackService';
import { useLibraryStore } from '@/store/useLibraryStore';
import type { RepeatMode, Track } from '@/types/music';

export const PLAYBACK_REPEAT_MODE_KEY = 'playback.repeatMode';
export const PLAYBACK_SHUFFLE_ENABLED_KEY = 'playback.shuffleEnabled';

interface PlaybackState {
  readonly originalQueue: readonly Track[];
  readonly queue: readonly Track[];
  readonly currentIndex: number;
  readonly currentTrack: Track | null;
  readonly isPlaying: boolean;
  readonly isLoaded: boolean;
  readonly positionMs: number;
  readonly durationMs: number;
  readonly isShuffleEnabled: boolean;
  readonly repeatMode: RepeatMode;
  readonly errorMessage: string | null;
  readonly loadPlaybackSettings: () => Promise<void>;
  readonly playTrack: (track: Track, queue?: readonly Track[]) => Promise<void>;
  readonly playFromQueueIndex: (index: number) => Promise<void>;
  readonly addToQueue: (track: Track) => Promise<void>;
  readonly playNextInQueue: (track: Track) => Promise<void>;
  readonly removeFromQueue: (index: number) => Promise<void>;
  readonly moveQueueItem: (fromIndex: number, toIndex: number) => void;
  readonly togglePlayPause: () => Promise<void>;
  readonly playNext: () => Promise<void>;
  readonly playPrevious: () => Promise<void>;
  readonly seekToMs: (targetMs: number) => Promise<void>;
  readonly toggleShuffle: () => void;
  readonly cycleRepeatMode: () => void;
  readonly clearError: () => void;
  readonly disposePlayback: () => void;
}

let syncedDurationTrackId: string | null = null;
let activePlayRequestId = 0;
let hasFinishedCurrentTrack = false;
let hasUserModifiedPlaybackMode = false;

function isExpiredStreamTrack(track: Track): boolean {
  if (track.playbackMode !== 'authorized_stream' || !track.expiresAt) {
    return false;
  }
  const expiresMs = Date.parse(track.expiresAt);
  return !Number.isNaN(expiresMs) && expiresMs <= Date.now();
}

function resolvePlayableUri(track: Track): string | null {
  if (track.playbackMode === 'official_external') {
    return null;
  }
  if (track.playbackMode === 'authorized_stream') {
    return resolveTrackStreamUrl(track);
  }
  return track.localUri ?? null;
}

function getUnplayableTrackError(track: Track): string {
  if (isExpiredStreamTrack(track)) {
    return STRINGS.providers.errors.URL_EXPIRED;
  }
  if (track.playbackMode === 'official_external') {
    return STRINGS.searchAdd.openOfficialFailed;
  }
  return STRINGS.player.localFileMissing;
}

function toPlaybackItem(track: Track): PlaybackTrackMetadata {
  return {
    uri: resolvePlayableUri(track) ?? '',
    title: track.title,
    artist: track.artist,
    album: track.album,
    artworkUri: track.artworkUri,
  };
}

function buildShuffledQueue(tracks: readonly Track[], anchorTrack: Track): Track[] {
  const remaining = tracks.filter((item) => item.id !== anchorTrack.id);
  for (let i = remaining.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = remaining[i];
    const swap = remaining[j];
    if (current && swap) {
      remaining[i] = swap;
      remaining[j] = current;
    }
  }
  return [anchorTrack, ...remaining];
}

function nextRepeatMode(current: RepeatMode): RepeatMode {
  if (current === 'off') {
    return 'all';
  }
  if (current === 'all') {
    return 'one';
  }
  return 'off';
}

function parseRepeatMode(raw: string | null): RepeatMode | null {
  if (raw === 'off' || raw === 'all' || raw === 'one') {
    return raw;
  }
  return null;
}

async function persistPlaybackSetting(key: string, value: string): Promise<void> {
  try {
    await runWithDatabase((db) => setSetting(db, key, value));
  } catch {
    // Settings persistence failures must not interrupt active playback.
  }
}

async function persistPlayHistory(track: Track, requestId: number): Promise<void> {
  if (track.id.startsWith('stream_') || track.providerId === 'direct_audio_url') {
    return;
  }
  try {
    await runWithDatabase((db) => recordPlayHistory(db, track.id, 0));
    if (requestId === activePlayRequestId) {
      await useLibraryStore.getState().refreshLibraryData();
    }
  } catch {
    // Play history persistence failure must not interrupt active playback.
  }
}

export const usePlaybackStore = create<PlaybackState>((set, get) => {
  const handleStatusUpdate = (status: PlaybackStatusPayload) => {
    const activeTrack = get().currentTrack;
    const durationMs =
      status.duration > 0 ? Math.round(status.duration * 1000) : (activeTrack?.durationMs ?? 0);
    const positionMs = Math.max(0, Math.round(status.currentTime * 1000));
    const hasError = Boolean(status.error);

    set({
      isPlaying: hasError ? false : status.playing,
      isLoaded: status.isLoaded,
      positionMs,
      durationMs,
      errorMessage: hasError ? STRINGS.player.playbackFailed : get().errorMessage,
    });

    if (
      activeTrack &&
      activeTrack.playbackMode === 'local_file' &&
      activeTrack.durationMs === null &&
      durationMs > 0 &&
      syncedDurationTrackId !== activeTrack.id
    ) {
      syncedDurationTrackId = activeTrack.id;
      void runWithDatabase((db) => updateTrackDurationIfMissing(db, activeTrack.id, durationMs))
        .then(() => useLibraryStore.getState().refreshLibraryData())
        .catch(() => {
          // Non-fatal metadata backfill failure.
        });
    }

    if (status.didJustFinish && activeTrack && get().repeatMode === 'off') {
      hasFinishedCurrentTrack = true;
      set({ isPlaying: false, positionMs: 0 });
    }
  };

  const handleTrackChanged = (event: PlaybackTrackChangedPayload) => {
    const { queue, currentIndex, currentTrack } = get();
    const nextTrack = queue[event.currentIndex];
    if (!nextTrack) {
      return;
    }
    if (event.currentIndex === currentIndex && currentTrack?.id === nextTrack.id) {
      return;
    }

    const requestId = ++activePlayRequestId;
    syncedDurationTrackId = null;
    hasFinishedCurrentTrack = false;

    set({
      currentIndex: event.currentIndex,
      currentTrack: nextTrack,
      positionMs: 0,
      durationMs: nextTrack.durationMs ?? 0,
      errorMessage: null,
    });

    localPlaybackService.updateLockScreenMetadata(toPlaybackItem(nextTrack));
    void persistPlayHistory(nextTrack, requestId);
  };

  localPlaybackService.setStatusListener(handleStatusUpdate);
  localPlaybackService.setTrackChangedListener(handleTrackChanged);

  return {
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

    clearError: () => set({ errorMessage: null }),

    loadPlaybackSettings: async () => {
      try {
        const [savedRepeat, savedShuffle] = await runWithDatabase(async (db) => {
          const repeatRaw = await getSetting(db, PLAYBACK_REPEAT_MODE_KEY);
          const shuffleRaw = await getSetting(db, PLAYBACK_SHUFFLE_ENABLED_KEY);
          return [repeatRaw, shuffleRaw] as const;
        });

        if (hasUserModifiedPlaybackMode) {
          return;
        }

        const parsedRepeat = parseRepeatMode(savedRepeat);
        const parsedShuffle = savedShuffle === 'true';

        set((state) => ({
          repeatMode: parsedRepeat ?? state.repeatMode,
          isShuffleEnabled: savedShuffle !== null ? parsedShuffle : state.isShuffleEnabled,
        }));

        if (parsedRepeat) {
          localPlaybackService.setRepeatMode(parsedRepeat);
        }
      } catch {
        // Non-fatal playback settings read failure.
      }
    },

    playTrack: async (track, providedQueue) => {
      if (track.playbackMode === 'official_external') {
        const officialUrl = resolveTrackOfficialExternalUrl(track);
        if (!officialUrl) {
          set({ errorMessage: STRINGS.searchAdd.openOfficialFailed });
          return;
        }
        try {
          const safeUrl = parseAndValidateHttpsUrl(officialUrl).toString();
          await Linking.openURL(safeUrl);
          set({ errorMessage: null });
          await persistPlayHistory(track, activePlayRequestId);
        } catch {
          set({ errorMessage: STRINGS.searchAdd.openOfficialFailed });
        }
        return;
      }

      if (!resolvePlayableUri(track)) {
        set({ errorMessage: getUnplayableTrackError(track) });
        return;
      }

      const requestId = ++activePlayRequestId;
      const validProvided =
        providedQueue && providedQueue.length > 0
          ? providedQueue.filter((item) => Boolean(resolvePlayableUri(item)))
          : [];
      const baseQueue = validProvided.some((item) => item.id === track.id)
        ? validProvided
        : [track, ...validProvided];

      const { isShuffleEnabled, repeatMode } = get();
      const activeQueue = isShuffleEnabled ? buildShuffledQueue(baseQueue, track) : [...baseQueue];
      const matchedIndex = activeQueue.findIndex((item) => item.id === track.id);
      const resolvedIndex = matchedIndex >= 0 ? matchedIndex : 0;

      syncedDurationTrackId = null;
      hasFinishedCurrentTrack = false;

      set({
        originalQueue: baseQueue,
        queue: activeQueue,
        currentIndex: resolvedIndex,
        currentTrack: track,
        isPlaying: true,
        isLoaded: false,
        positionMs: 0,
        durationMs: track.durationMs ?? 0,
        errorMessage: null,
      });

      try {
        await localPlaybackService.loadQueueAndPlay(
          activeQueue.map(toPlaybackItem),
          resolvedIndex,
          repeatMode,
        );
      } catch {
        if (requestId === activePlayRequestId) {
          set({
            isPlaying: false,
            errorMessage: STRINGS.player.playbackFailed,
          });
        }
        return;
      }

      if (requestId !== activePlayRequestId) {
        return;
      }

      await persistPlayHistory(track, requestId);
    },

    playFromQueueIndex: async (index) => {
      const { queue } = get();
      const targetTrack = queue[index];
      if (!targetTrack) {
        return;
      }
      if (!resolvePlayableUri(targetTrack)) {
        set({ errorMessage: getUnplayableTrackError(targetTrack) });
        return;
      }

      const requestId = ++activePlayRequestId;
      syncedDurationTrackId = null;
      hasFinishedCurrentTrack = false;

      set({
        currentIndex: index,
        currentTrack: targetTrack,
        isPlaying: true,
        isLoaded: false,
        positionMs: 0,
        durationMs: targetTrack.durationMs ?? 0,
        errorMessage: null,
      });

      try {
        localPlaybackService.skipToIndex(index, toPlaybackItem(targetTrack), true);
      } catch {
        if (requestId === activePlayRequestId) {
          set({
            isPlaying: false,
            errorMessage: STRINGS.player.playbackFailed,
          });
        }
        return;
      }

      await persistPlayHistory(targetTrack, requestId);
    },

    addToQueue: async (track) => {
      if (!resolvePlayableUri(track)) {
        set({ errorMessage: getUnplayableTrackError(track) });
        return;
      }

      const { currentTrack, queue, originalQueue } = get();
      if (!currentTrack || queue.length === 0) {
        await get().playTrack(track, [track]);
        return;
      }

      set({
        queue: [...queue, track],
        originalQueue: [...originalQueue, track],
      });
      localPlaybackService.appendToQueue(toPlaybackItem(track));
    },

    playNextInQueue: async (track) => {
      if (!resolvePlayableUri(track)) {
        set({ errorMessage: getUnplayableTrackError(track) });
        return;
      }

      const { currentTrack, currentIndex, queue, originalQueue } = get();
      if (!currentTrack || queue.length === 0) {
        await get().playTrack(track, [track]);
        return;
      }

      const insertIndex = Math.max(0, Math.min(currentIndex + 1, queue.length));
      const nextQueue = [...queue];
      nextQueue.splice(insertIndex, 0, track);

      const originalInsertBase = originalQueue.findIndex((item) => item.id === currentTrack.id);
      const nextOriginalQueue = [...originalQueue];
      const originalTargetIndex =
        originalInsertBase >= 0 ? originalInsertBase + 1 : nextOriginalQueue.length;
      nextOriginalQueue.splice(originalTargetIndex, 0, track);

      set({
        queue: nextQueue,
        originalQueue: nextOriginalQueue,
      });
      localPlaybackService.insertInQueue(toPlaybackItem(track), insertIndex);
    },

    removeFromQueue: async (index) => {
      const { queue, originalQueue, currentIndex, isPlaying } = get();
      const removedTrack = queue[index];
      if (!removedTrack) {
        return;
      }

      if (queue.length === 1) {
        localPlaybackService.dispose();
        activePlayRequestId += 1;
        syncedDurationTrackId = null;
        hasFinishedCurrentTrack = false;
        set({
          originalQueue: [],
          queue: [],
          currentIndex: -1,
          currentTrack: null,
          isPlaying: false,
          isLoaded: false,
          positionMs: 0,
          durationMs: 0,
        });
        return;
      }

      const nextQueue = queue.filter((_, itemIndex) => itemIndex !== index);
      const origRemoveIdx = originalQueue.findIndex((item) => item.id === removedTrack.id);
      const nextOriginalQueue =
        origRemoveIdx >= 0
          ? originalQueue.filter((_, itemIndex) => itemIndex !== origRemoveIdx)
          : [...originalQueue];

      if (index < currentIndex) {
        set({
          queue: nextQueue,
          originalQueue: nextOriginalQueue,
          currentIndex: currentIndex - 1,
        });
        localPlaybackService.removeFromQueue(index);
        return;
      }

      if (index > currentIndex) {
        set({
          queue: nextQueue,
          originalQueue: nextOriginalQueue,
        });
        localPlaybackService.removeFromQueue(index);
        return;
      }

      const nextIndex = index < nextQueue.length ? index : 0;
      const nextTrack = nextQueue[nextIndex] ?? null;
      syncedDurationTrackId = null;
      hasFinishedCurrentTrack = false;

      set({
        queue: nextQueue,
        originalQueue: nextOriginalQueue,
        currentIndex: nextTrack ? nextIndex : -1,
        currentTrack: nextTrack,
        positionMs: 0,
        durationMs: nextTrack?.durationMs ?? 0,
      });

      localPlaybackService.removeFromQueue(index);
      if (nextTrack) {
        localPlaybackService.skipToIndex(nextIndex, toPlaybackItem(nextTrack), isPlaying);
        if (isPlaying) {
          const requestId = ++activePlayRequestId;
          await persistPlayHistory(nextTrack, requestId);
        }
      }
    },

    moveQueueItem: (fromIndex, toIndex) => {
      const { queue, currentIndex, isShuffleEnabled, repeatMode } = get();
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= queue.length ||
        toIndex >= queue.length
      ) {
        return;
      }

      const nextQueue = [...queue];
      const [moved] = nextQueue.splice(fromIndex, 1);
      if (!moved) {
        return;
      }
      nextQueue.splice(toIndex, 0, moved);

      let nextCurrentIndex = currentIndex;
      if (fromIndex === currentIndex) {
        nextCurrentIndex = toIndex;
      } else if (fromIndex < currentIndex && toIndex >= currentIndex) {
        nextCurrentIndex = currentIndex - 1;
      } else if (fromIndex > currentIndex && toIndex <= currentIndex) {
        nextCurrentIndex = currentIndex + 1;
      }

      set((state) => ({
        queue: nextQueue,
        originalQueue: isShuffleEnabled ? state.originalQueue : nextQueue,
        currentIndex: nextCurrentIndex,
      }));

      localPlaybackService.syncQueueOrder(
        nextQueue.map(toPlaybackItem),
        nextCurrentIndex,
        repeatMode,
      );
    },

    togglePlayPause: async () => {
      const { currentTrack, isPlaying } = get();
      if (!currentTrack) {
        return;
      }

      try {
        if (isPlaying) {
          localPlaybackService.pause();
          set({ isPlaying: false });
        } else {
          if (hasFinishedCurrentTrack) {
            await localPlaybackService.seekToSeconds(0);
            hasFinishedCurrentTrack = false;
          }
          localPlaybackService.play();
          set({ isPlaying: true, errorMessage: null });
        }
      } catch {
        set({ errorMessage: STRINGS.player.playbackFailed });
      }
    },

    playNext: async () => {
      const { queue, currentIndex, repeatMode } = get();
      if (queue.length === 0) {
        return;
      }
      const nextIndex = currentIndex + 1;
      if (nextIndex < queue.length) {
        await get().playFromQueueIndex(nextIndex);
        return;
      }
      if (repeatMode === 'all') {
        await get().playFromQueueIndex(0);
      }
    },

    playPrevious: async () => {
      const { queue, currentIndex, positionMs, currentTrack, repeatMode } = get();
      if (!currentTrack) {
        return;
      }

      if (positionMs > 3000) {
        await get().seekToMs(0);
        return;
      }

      if (currentIndex > 0) {
        await get().playFromQueueIndex(currentIndex - 1);
        return;
      }

      if (repeatMode === 'all' && queue.length > 1) {
        await get().playFromQueueIndex(queue.length - 1);
        return;
      }

      await get().seekToMs(0);
    },

    seekToMs: async (targetMs) => {
      const { durationMs } = get();
      const clampedMs =
        durationMs > 0 ? Math.min(Math.max(0, targetMs), durationMs) : Math.max(0, targetMs);
      try {
        await localPlaybackService.seekToSeconds(clampedMs / 1000);
        hasFinishedCurrentTrack = false;
        set({ positionMs: clampedMs });
      } catch {
        set({ errorMessage: STRINGS.player.playbackFailed });
      }
    },

    toggleShuffle: () => {
      hasUserModifiedPlaybackMode = true;
      const { isShuffleEnabled, originalQueue, currentTrack, queue, repeatMode } = get();
      const nextShuffle = !isShuffleEnabled;

      void persistPlaybackSetting(PLAYBACK_SHUFFLE_ENABLED_KEY, String(nextShuffle));

      if (!currentTrack || queue.length <= 1) {
        set({ isShuffleEnabled: nextShuffle });
        return;
      }

      const sourceBase = originalQueue.length > 0 ? originalQueue : queue;
      const nextQueue = nextShuffle
        ? buildShuffledQueue(sourceBase, currentTrack)
        : [...sourceBase];
      const foundIndex = nextQueue.findIndex((item) => item.id === currentTrack.id);
      const nextIndex = foundIndex >= 0 ? foundIndex : 0;

      set({
        isShuffleEnabled: nextShuffle,
        queue: nextQueue,
        currentIndex: nextIndex,
      });

      localPlaybackService.syncQueueOrder(nextQueue.map(toPlaybackItem), nextIndex, repeatMode);
    },

    cycleRepeatMode: () => {
      hasUserModifiedPlaybackMode = true;
      const nextMode = nextRepeatMode(get().repeatMode);
      set({ repeatMode: nextMode });
      localPlaybackService.setRepeatMode(nextMode);
      void persistPlaybackSetting(PLAYBACK_REPEAT_MODE_KEY, nextMode);
    },

    disposePlayback: () => {
      activePlayRequestId += 1;
      syncedDurationTrackId = null;
      hasFinishedCurrentTrack = false;
      hasUserModifiedPlaybackMode = false;
      localPlaybackService.dispose();
      set({
        isPlaying: false,
        isLoaded: false,
        positionMs: 0,
      });
    },
  };
});
