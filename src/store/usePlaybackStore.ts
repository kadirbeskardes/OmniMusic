import { create } from 'zustand';

import { STRINGS } from '@/constants/strings';
import { runWithDatabase } from '@/database/client';
import { getSetting, setSetting } from '@/database/settingsRepository';
import { recordPlayHistory, updateTrackDurationIfMissing } from '@/database/trackRepository';
import {
  isTrackPlayableInApp,
  resolvePlayableStreamForTrackAsync,
  resolveTrackStreamUrl,
  type TrackStreamResolutionOptions,
} from '@/providers/catalogTrackMapper';
import {
  localPlaybackService,
  type PlaybackStatusPayload,
  type PlaybackTrackChangedPayload,
  type PlaybackTrackMetadata,
} from '@/services/playbackService';
import { registerPlaybackTrackSyncHandler } from '@/store/trackSyncBridge';
import { useLibraryStore } from '@/store/useLibraryStore';
import type { RepeatMode, Track } from '@/types/music';

export const PLAYBACK_REPEAT_MODE_KEY = 'playback.repeatMode';
export const PLAYBACK_SHUFFLE_ENABLED_KEY = 'playback.shuffleEnabled';

type NativeQueueMode = 'full' | 'single_lazy';

interface PlaybackState {
  readonly originalQueue: readonly Track[];
  readonly queue: readonly Track[];
  readonly currentIndex: number;
  readonly currentTrack: Track | null;
  readonly isPlaying: boolean;
  readonly isLoaded: boolean;
  readonly isResolvingStream: boolean;
  readonly positionMs: number;
  readonly durationMs: number;
  readonly isShuffleEnabled: boolean;
  readonly repeatMode: RepeatMode;
  readonly errorMessage: string | null;
  readonly loadPlaybackSettings: () => Promise<void>;
  readonly playTrack: (
    track: Track,
    queue?: readonly Track[],
    options?: TrackStreamResolutionOptions,
  ) => Promise<void>;
  readonly playFromQueueIndex: (
    index: number,
    options?: TrackStreamResolutionOptions,
  ) => Promise<void>;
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
  readonly clearQueue: () => void;
  readonly syncUpdatedTrack: (updatedTrack: Track) => void;
  readonly removeTracksFromQueue: (trackIds: readonly string[]) => Promise<void>;
  readonly clearError: () => void;
  readonly disposePlayback: () => void;
}

let syncedDurationTrackId: string | null = null;
let activePlayRequestId = 0;
let handledFinishRequestId = -1;
let retriedErrorRequestId = -1;
let hasFinishedCurrentTrack = false;
let hasUserModifiedPlaybackMode = false;
let nativeQueueMode: NativeQueueMode = 'full';

function isExpiredAuthorizedStreamTrack(track: Track): boolean {
  if (track.playbackMode !== 'authorized_stream' || !track.expiresAt) {
    return false;
  }
  const expiresMs = Date.parse(track.expiresAt);
  return !Number.isNaN(expiresMs) && expiresMs <= Date.now();
}

function resolveImmediateUri(track: Track): string | null {
  if (track.playbackMode === 'local_file') {
    return track.localUri ?? null;
  }
  return resolveTrackStreamUrl(track);
}

function getUnplayableTrackError(track: Track): string {
  if (isExpiredAuthorizedStreamTrack(track)) {
    return STRINGS.providers.errors.URL_EXPIRED;
  }
  if (track.playbackMode === 'extracted_stream') {
    return STRINGS.searchAdd.streamPlayFailed;
  }
  return STRINGS.player.localFileMissing;
}

function toPlaybackItem(track: Track, explicitUri?: string): PlaybackTrackMetadata {
  return {
    uri: explicitUri ?? resolveImmediateUri(track) ?? '',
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

function toNativeRepeatMode(repeatMode: RepeatMode): RepeatMode {
  if (nativeQueueMode === 'single_lazy') {
    return repeatMode === 'one' ? 'one' : 'off';
  }
  return repeatMode;
}

function isPersistedLibraryTrack(track: Track): boolean {
  return !track.id.startsWith('stream_') && track.providerId !== 'direct_audio_url';
}

async function persistPlaybackSetting(key: string, value: string): Promise<void> {
  try {
    await runWithDatabase((db) => setSetting(db, key, value));
  } catch {
    // Settings persistence failures must not interrupt active playback.
  }
}

async function persistPlayHistory(track: Track, requestId: number): Promise<void> {
  if (!isPersistedLibraryTrack(track)) {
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

async function backfillTrackDuration(track: Track, durationMs: number | null): Promise<void> {
  if (
    !durationMs ||
    durationMs <= 0 ||
    track.durationMs !== null ||
    !isPersistedLibraryTrack(track)
  ) {
    return;
  }
  if (syncedDurationTrackId === track.id) {
    return;
  }
  syncedDurationTrackId = track.id;
  try {
    await runWithDatabase((db) => updateTrackDurationIfMissing(db, track.id, durationMs));
    await useLibraryStore.getState().refreshLibraryData();
  } catch {
    // Non-fatal metadata backfill failure.
  }
}

function prefetchNextTrackInBackground(
  queue: readonly Track[],
  currentIndex: number,
  requestId: number,
  options?: TrackStreamResolutionOptions,
): void {
  const nextTrack = queue[currentIndex + 1];
  if (!nextTrack || nextTrack.playbackMode !== 'extracted_stream') {
    return;
  }
  if (resolveImmediateUri(nextTrack)) {
    return;
  }
  void resolvePlayableStreamForTrackAsync(nextTrack, options)
    .then(() => {
      if (requestId !== activePlayRequestId) {
        return;
      }
    })
    .catch(() => {
      // Background prefetch failures are non-fatal; will retry on-demand when played.
    });
}

export const usePlaybackStore = create<PlaybackState>((set, get) => {
  const retryActiveExtractedTrack = async (track: Track, requestId: number) => {
    set({ isResolvingStream: true, errorMessage: null });
    const refreshed = await resolvePlayableStreamForTrackAsync(track, { forceRefresh: true });
    if (requestId !== activePlayRequestId) {
      return;
    }
    if (!refreshed.ok || !refreshed.uri) {
      set({
        isResolvingStream: false,
        isPlaying: false,
        errorMessage: refreshed.errorMessage ?? STRINGS.player.playbackFailed,
      });
      return;
    }

    const updatedTrack: Track = {
      ...track,
      streamUrl: refreshed.uri,
      expiresAt: refreshed.expiresAt,
      durationMs: refreshed.durationMs ?? track.durationMs,
    };

    const { queue, currentIndex, repeatMode } = get();
    const nextQueue = queue.map((item, idx) => (idx === currentIndex ? updatedTrack : item));
    nativeQueueMode = 'single_lazy';

    set({
      queue: nextQueue,
      currentTrack: updatedTrack,
      durationMs: updatedTrack.durationMs ?? get().durationMs,
      isResolvingStream: false,
      isPlaying: true,
      errorMessage: null,
    });

    try {
      await localPlaybackService.loadQueueAndPlay(
        [toPlaybackItem(updatedTrack, refreshed.uri)],
        0,
        toNativeRepeatMode(repeatMode),
      );
    } catch {
      if (requestId === activePlayRequestId) {
        set({
          isPlaying: false,
          errorMessage: STRINGS.player.playbackFailed,
        });
      }
    }
  };

  const handleStatusUpdate = (status: PlaybackStatusPayload) => {
    const activeTrack = get().currentTrack;
    const durationMs =
      status.duration > 0 ? Math.round(status.duration * 1000) : (activeTrack?.durationMs ?? 0);
    const rawPositionMs = Math.max(0, Math.round(status.currentTime * 1000));
    const positionMs = hasFinishedCurrentTrack && !status.playing ? 0 : rawPositionMs;
    const hasError = Boolean(status.error);

    if (
      hasError &&
      activeTrack &&
      activeTrack.playbackMode === 'extracted_stream' &&
      retriedErrorRequestId !== activePlayRequestId
    ) {
      retriedErrorRequestId = activePlayRequestId;
      void retryActiveExtractedTrack(activeTrack, activePlayRequestId);
      return;
    }

    if (status.playing && !hasError) {
      hasFinishedCurrentTrack = false;
    }

    set({
      isPlaying: hasError ? false : status.playing,
      isLoaded: status.isLoaded,
      positionMs,
      durationMs,
      errorMessage: hasError
        ? STRINGS.player.playbackFailed
        : status.playing
          ? null
          : get().errorMessage,
    });

    if (activeTrack && activeTrack.durationMs === null && durationMs > 0) {
      void backfillTrackDuration(activeTrack, durationMs);
    }

    if (status.didJustFinish && activeTrack) {
      const { repeatMode, queue, currentIndex } = get();
      if (nativeQueueMode === 'single_lazy' && repeatMode !== 'one') {
        const hasMore = currentIndex + 1 < queue.length;
        if (
          (hasMore || (repeatMode === 'all' && queue.length > 0)) &&
          handledFinishRequestId !== activePlayRequestId
        ) {
          handledFinishRequestId = activePlayRequestId;
          void get().playNext();
          return;
        }
      }

      if (repeatMode === 'off') {
        hasFinishedCurrentTrack = true;
        set({ isPlaying: false, positionMs: 0 });
      }
    }
  };

  const handleTrackChanged = (event: PlaybackTrackChangedPayload) => {
    if (nativeQueueMode !== 'full') {
      return;
    }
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
  registerPlaybackTrackSyncHandler({
    syncUpdatedTrack: (updatedTrack) => get().syncUpdatedTrack(updatedTrack),
    removeTracksFromQueue: (trackIds) => get().removeTracksFromQueue(trackIds),
  });

  return {
    originalQueue: [],
    queue: [],
    currentIndex: -1,
    currentTrack: null,
    isPlaying: false,
    isLoaded: false,
    isResolvingStream: false,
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

        if (parsedRepeat && get().currentTrack === null) {
          localPlaybackService.setRepeatMode(toNativeRepeatMode(parsedRepeat));
        }
      } catch {
        // Non-fatal playback settings read failure.
      }
    },

    playTrack: async (track, providedQueue, options) => {
      if (!isTrackPlayableInApp(track)) {
        set({ errorMessage: getUnplayableTrackError(track) });
        return;
      }

      const requestId = ++activePlayRequestId;
      const validProvided =
        providedQueue && providedQueue.length > 0
          ? providedQueue.filter((item) => isTrackPlayableInApp(item))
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

      const immediateActiveUri = options?.forceRefresh ? null : resolveImmediateUri(track);
      const allQueueImmediate =
        Boolean(immediateActiveUri) &&
        activeQueue.every((item) => Boolean(resolveImmediateUri(item)));

      if (allQueueImmediate && immediateActiveUri) {
        nativeQueueMode = 'full';

        set({
          originalQueue: baseQueue,
          queue: activeQueue,
          currentIndex: resolvedIndex,
          currentTrack: track,
          isPlaying: true,
          isLoaded: false,
          isResolvingStream: false,
          positionMs: 0,
          durationMs: track.durationMs ?? 0,
          errorMessage: null,
        });

        try {
          await localPlaybackService.loadQueueAndPlay(
            activeQueue.map((item) => toPlaybackItem(item)),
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
        return;
      }

      // On-demand extraction / lazy mixed queue mode
      nativeQueueMode = 'single_lazy';

      set({
        originalQueue: baseQueue,
        queue: activeQueue,
        currentIndex: resolvedIndex,
        currentTrack: track,
        isPlaying: true,
        isLoaded: false,
        isResolvingStream: !immediateActiveUri,
        positionMs: 0,
        durationMs: track.durationMs ?? 0,
        errorMessage: null,
      });

      const resolved = immediateActiveUri
        ? {
            ok: true,
            uri: immediateActiveUri,
            durationMs: track.durationMs,
            expiresAt: track.expiresAt ?? null,
            errorMessage: null,
          }
        : await resolvePlayableStreamForTrackAsync(track, options);

      if (requestId !== activePlayRequestId) {
        return;
      }

      if (!resolved.ok || !resolved.uri) {
        set({
          isResolvingStream: false,
          isPlaying: false,
          errorMessage: resolved.errorMessage ?? STRINGS.searchAdd.streamPlayFailed,
        });
        return;
      }

      const resolvedTrack: Track = {
        ...track,
        streamUrl: track.playbackMode === 'local_file' ? track.streamUrl : resolved.uri,
        expiresAt: resolved.expiresAt ?? track.expiresAt,
        durationMs: resolved.durationMs ?? track.durationMs,
      };
      const updatedQueue = activeQueue.map((item, idx) =>
        idx === resolvedIndex ? resolvedTrack : item,
      );

      set({
        queue: updatedQueue,
        currentTrack: resolvedTrack,
        isResolvingStream: false,
        durationMs: resolvedTrack.durationMs ?? 0,
        errorMessage: null,
      });

      try {
        await localPlaybackService.loadQueueAndPlay(
          [toPlaybackItem(resolvedTrack, resolved.uri)],
          0,
          toNativeRepeatMode(repeatMode),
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

      if (resolvedTrack.durationMs && track.durationMs === null) {
        void backfillTrackDuration(track, resolvedTrack.durationMs);
      }
      prefetchNextTrackInBackground(updatedQueue, resolvedIndex, requestId, options);
      await persistPlayHistory(resolvedTrack, requestId);
    },

    playFromQueueIndex: async (index, options) => {
      const { queue, repeatMode } = get();
      const targetTrack = queue[index];
      if (!targetTrack) {
        return;
      }
      if (!isTrackPlayableInApp(targetTrack)) {
        set({ errorMessage: getUnplayableTrackError(targetTrack) });
        return;
      }

      const requestId = ++activePlayRequestId;
      syncedDurationTrackId = null;
      hasFinishedCurrentTrack = false;

      const immediateUri = options?.forceRefresh ? null : resolveImmediateUri(targetTrack);

      if (nativeQueueMode === 'full' && immediateUri) {
        set({
          currentIndex: index,
          currentTrack: targetTrack,
          isPlaying: true,
          isLoaded: false,
          isResolvingStream: false,
          positionMs: 0,
          durationMs: targetTrack.durationMs ?? 0,
          errorMessage: null,
        });

        try {
          localPlaybackService.skipToIndex(index, toPlaybackItem(targetTrack, immediateUri), true);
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
        return;
      }

      nativeQueueMode = 'single_lazy';
      set({
        currentIndex: index,
        currentTrack: targetTrack,
        isPlaying: true,
        isLoaded: false,
        isResolvingStream: !immediateUri,
        positionMs: 0,
        durationMs: targetTrack.durationMs ?? 0,
        errorMessage: null,
      });

      const resolved = immediateUri
        ? {
            ok: true,
            uri: immediateUri,
            durationMs: targetTrack.durationMs,
            expiresAt: targetTrack.expiresAt ?? null,
            errorMessage: null,
          }
        : await resolvePlayableStreamForTrackAsync(targetTrack, options);

      if (requestId !== activePlayRequestId) {
        return;
      }

      if (!resolved.ok || !resolved.uri) {
        set({
          isResolvingStream: false,
          isPlaying: false,
          errorMessage: resolved.errorMessage ?? STRINGS.searchAdd.streamPlayFailed,
        });
        return;
      }

      const resolvedTrack: Track = {
        ...targetTrack,
        streamUrl: targetTrack.playbackMode === 'local_file' ? targetTrack.streamUrl : resolved.uri,
        expiresAt: resolved.expiresAt ?? targetTrack.expiresAt,
        durationMs: resolved.durationMs ?? targetTrack.durationMs,
      };
      const updatedQueue = get().queue.map((item, idx) => (idx === index ? resolvedTrack : item));

      set({
        queue: updatedQueue,
        currentTrack: resolvedTrack,
        isResolvingStream: false,
        durationMs: resolvedTrack.durationMs ?? 0,
        errorMessage: null,
      });

      try {
        await localPlaybackService.loadQueueAndPlay(
          [toPlaybackItem(resolvedTrack, resolved.uri)],
          0,
          toNativeRepeatMode(repeatMode),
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

      prefetchNextTrackInBackground(updatedQueue, index, requestId, options);
      await persistPlayHistory(resolvedTrack, requestId);
    },

    addToQueue: async (track) => {
      if (!isTrackPlayableInApp(track)) {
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

      const immediateUri = resolveImmediateUri(track);
      if (nativeQueueMode === 'full' && immediateUri) {
        localPlaybackService.appendToQueue(toPlaybackItem(track, immediateUri));
      } else {
        nativeQueueMode = 'single_lazy';
      }
    },

    playNextInQueue: async (track) => {
      if (!isTrackPlayableInApp(track)) {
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

      const immediateUri = resolveImmediateUri(track);
      if (nativeQueueMode === 'full' && immediateUri) {
        localPlaybackService.insertInQueue(toPlaybackItem(track, immediateUri), insertIndex);
      } else {
        nativeQueueMode = 'single_lazy';
      }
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
        nativeQueueMode = 'full';
        set({
          originalQueue: [],
          queue: [],
          currentIndex: -1,
          currentTrack: null,
          isPlaying: false,
          isLoaded: false,
          isResolvingStream: false,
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
        if (nativeQueueMode === 'full') {
          localPlaybackService.removeFromQueue(index);
        }
        return;
      }

      if (index > currentIndex) {
        set({
          queue: nextQueue,
          originalQueue: nextOriginalQueue,
        });
        if (nativeQueueMode === 'full') {
          localPlaybackService.removeFromQueue(index);
        }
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

      if (nativeQueueMode === 'full') {
        localPlaybackService.removeFromQueue(index);
        if (nextTrack) {
          localPlaybackService.skipToIndex(nextIndex, toPlaybackItem(nextTrack), isPlaying);
          if (isPlaying) {
            const requestId = ++activePlayRequestId;
            await persistPlayHistory(nextTrack, requestId);
          }
        }
      } else if (nextTrack && isPlaying) {
        await get().playFromQueueIndex(nextIndex);
      } else {
        localPlaybackService.pause();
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

      if (nativeQueueMode === 'full') {
        localPlaybackService.syncQueueOrder(
          nextQueue.map((item) => toPlaybackItem(item)),
          nextCurrentIndex,
          repeatMode,
        );
      }
    },

    togglePlayPause: async () => {
      const { currentTrack, isPlaying, isResolvingStream } = get();
      if (!currentTrack || isResolvingStream) {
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

      if (nativeQueueMode === 'full') {
        localPlaybackService.syncQueueOrder(
          nextQueue.map((item) => toPlaybackItem(item)),
          nextIndex,
          repeatMode,
        );
      }
    },

    cycleRepeatMode: () => {
      hasUserModifiedPlaybackMode = true;
      const nextMode = nextRepeatMode(get().repeatMode);
      set({ repeatMode: nextMode });
      localPlaybackService.setRepeatMode(toNativeRepeatMode(nextMode));
      void persistPlaybackSetting(PLAYBACK_REPEAT_MODE_KEY, nextMode);
    },

    clearQueue: () => {
      activePlayRequestId += 1;
      handledFinishRequestId = -1;
      retriedErrorRequestId = -1;
      syncedDurationTrackId = null;
      hasFinishedCurrentTrack = false;
      nativeQueueMode = 'full';
      localPlaybackService.dispose();
      set({
        originalQueue: [],
        queue: [],
        currentIndex: -1,
        currentTrack: null,
        isPlaying: false,
        isLoaded: false,
        isResolvingStream: false,
        positionMs: 0,
        durationMs: 0,
        errorMessage: null,
      });
    },

    syncUpdatedTrack: (updatedTrack) => {
      const { queue, originalQueue, currentTrack } = get();
      const nextQueue = queue.map((item) => (item.id === updatedTrack.id ? updatedTrack : item));
      const nextOriginal = originalQueue.map((item) =>
        item.id === updatedTrack.id ? updatedTrack : item,
      );
      const nextCurrent = currentTrack?.id === updatedTrack.id ? updatedTrack : currentTrack;
      if (currentTrack?.id === updatedTrack.id) {
        localPlaybackService.updateLockScreenMetadata(toPlaybackItem(updatedTrack));
      }
      set({
        queue: nextQueue,
        originalQueue: nextOriginal,
        currentTrack: nextCurrent,
      });
    },

    removeTracksFromQueue: async (trackIds) => {
      const idSet = new Set(trackIds);
      if (idSet.size === 0) {
        return;
      }
      const { queue } = get();
      const indicesToRemove: number[] = [];
      for (let i = queue.length - 1; i >= 0; i -= 1) {
        const item = queue[i];
        if (item && idSet.has(item.id)) {
          indicesToRemove.push(i);
        }
      }
      for (const index of indicesToRemove) {
        await get().removeFromQueue(index);
      }
    },

    disposePlayback: () => {
      activePlayRequestId += 1;
      handledFinishRequestId = -1;
      retriedErrorRequestId = -1;
      syncedDurationTrackId = null;
      hasFinishedCurrentTrack = false;
      hasUserModifiedPlaybackMode = false;
      nativeQueueMode = 'full';
      localPlaybackService.dispose();
      set({
        isPlaying: false,
        isLoaded: false,
        isResolvingStream: false,
        positionMs: 0,
      });
    },
  };
});
