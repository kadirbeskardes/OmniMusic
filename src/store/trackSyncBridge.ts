import type { Track } from '@/types/music';

interface PlaybackTrackSyncHandler {
  readonly syncUpdatedTrack: (track: Track) => void;
  readonly removeTracksFromQueue: (trackIds: readonly string[]) => Promise<void>;
}

let handler: PlaybackTrackSyncHandler | null = null;

export function registerPlaybackTrackSyncHandler(nextHandler: PlaybackTrackSyncHandler): void {
  handler = nextHandler;
}

export function notifyPlaybackTrackUpdated(track: Track): void {
  handler?.syncUpdatedTrack(track);
}

export async function notifyPlaybackTracksRemoved(trackIds: readonly string[]): Promise<void> {
  if (handler) {
    await handler.removeTracksFromQueue(trackIds);
  }
}
