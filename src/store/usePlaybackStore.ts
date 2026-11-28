import type { AudioStatus } from 'expo-audio';
import { create } from 'zustand';

import { STRINGS } from '@/constants/strings';
import { runWithDatabase } from '@/database/client';
import { recordPlayHistory, updateTrackDurationIfMissing } from '@/database/trackRepository';
import { localPlaybackService } from '@/services/playbackService';
import { useLibraryStore } from '@/store/useLibraryStore';
import type { Track } from '@/types/music';

interface PlaybackState {
  readonly queue: readonly Track[];
  readonly currentIndex: number;
  readonly currentTrack: Track | null;
  readonly isPlaying: boolean;
  readonly isLoaded: boolean;
  readonly positionMs: number;
  readonly durationMs: number;
  readonly errorMessage: string | null;
  readonly playTrack: (track: Track, queue?: readonly Track[]) => Promise<void>;
  readonly togglePlayPause: () => Promise<void>;
  readonly playNext: () => Promise<void>;
  readonly playPrevious: () => Promise<void>;
  readonly seekToMs: (targetMs: number) => Promise<void>;
  readonly clearError: () => void;
  readonly disposePlayback: () => void;
}

let completedTrackSignalId: string | null = null;
let syncedDurationTrackId: string | null = null;
let activePlayRequestId = 0;
let hasFinishedCurrentTrack = false;

export const usePlaybackStore = create<PlaybackState>((set, get) => {
  const handleStatusUpdate = (status: AudioStatus) => {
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

    if (status.didJustFinish && activeTrack && completedTrackSignalId !== activeTrack.id) {
      completedTrackSignalId = activeTrack.id;
      const { currentIndex, queue } = get();
      if (currentIndex >= 0 && currentIndex + 1 < queue.length) {
        void get().playNext();
      } else {
        hasFinishedCurrentTrack = true;
        set({ isPlaying: false, positionMs: 0 });
      }
    }
  };

  localPlaybackService.setStatusListener(handleStatusUpdate);

  return {
    queue: [],
    currentIndex: -1,
    currentTrack: null,
    isPlaying: false,
    isLoaded: false,
    positionMs: 0,
    durationMs: 0,
    errorMessage: null,

    clearError: () => set({ errorMessage: null }),

    playTrack: async (track, providedQueue) => {
      if (!track.localUri) {
        set({ errorMessage: STRINGS.player.localFileMissing });
        return;
      }

      const requestId = ++activePlayRequestId;
      const nextQueue = providedQueue && providedQueue.length > 0 ? providedQueue : [track];
      const matchedIndex = nextQueue.findIndex((item) => item.id === track.id);
      const resolvedIndex = matchedIndex >= 0 ? matchedIndex : 0;

      completedTrackSignalId = null;
      syncedDurationTrackId = null;
      hasFinishedCurrentTrack = false;

      set({
        queue: nextQueue,
        currentIndex: resolvedIndex,
        currentTrack: track,
        isPlaying: true,
        isLoaded: false,
        positionMs: 0,
        durationMs: track.durationMs ?? 0,
        errorMessage: null,
      });

      try {
        await localPlaybackService.loadAndPlay(track.localUri);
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

      try {
        await runWithDatabase((db) => recordPlayHistory(db, track.id, 0));
        if (requestId === activePlayRequestId) {
          await useLibraryStore.getState().refreshLibraryData();
        }
      } catch {
        // Play history persistence failure must not interrupt active playback.
      }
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
            completedTrackSignalId = null;
          }
          localPlaybackService.play();
          set({ isPlaying: true, errorMessage: null });
        }
      } catch {
        set({ errorMessage: STRINGS.player.playbackFailed });
      }
    },

    playNext: async () => {
      const { queue, currentIndex } = get();
      const nextIndex = currentIndex + 1;
      const nextTrack = queue[nextIndex];
      if (!nextTrack) {
        return;
      }
      await get().playTrack(nextTrack, queue);
    },

    playPrevious: async () => {
      const { queue, currentIndex, positionMs, currentTrack } = get();
      if (!currentTrack) {
        return;
      }

      if (positionMs > 3000 || currentIndex <= 0) {
        await get().seekToMs(0);
        return;
      }

      const prevTrack = queue[currentIndex - 1];
      if (prevTrack) {
        await get().playTrack(prevTrack, queue);
      }
    },

    seekToMs: async (targetMs) => {
      const safeMs = Math.max(0, targetMs);
      try {
        await localPlaybackService.seekToSeconds(safeMs / 1000);
        hasFinishedCurrentTrack = false;
        completedTrackSignalId = null;
        set({ positionMs: safeMs });
      } catch {
        set({ errorMessage: STRINGS.player.playbackFailed });
      }
    },

    disposePlayback: () => {
      activePlayRequestId += 1;
      completedTrackSignalId = null;
      syncedDurationTrackId = null;
      hasFinishedCurrentTrack = false;
      localPlaybackService.dispose();
      set({
        isPlaying: false,
        isLoaded: false,
        positionMs: 0,
      });
    },
  };
});
