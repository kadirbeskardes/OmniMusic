export type LocalProviderId = 'local_mediastore' | 'local_file';

export type PlaybackMode = 'local_file';

export type RepeatMode = 'off' | 'all' | 'one';

export interface Track {
  readonly id: string;
  readonly providerId: LocalProviderId;
  readonly providerContentId: string | null;
  readonly title: string;
  readonly artist: string | null;
  readonly album: string | null;
  readonly durationMs: number | null;
  readonly artworkUri: string | null;
  readonly localUri: string | null;
  readonly playbackMode: PlaybackMode;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface UpsertTrackInput {
  readonly id?: string;
  readonly providerId: LocalProviderId;
  readonly providerContentId: string | null;
  readonly title: string;
  readonly artist: string | null;
  readonly album: string | null;
  readonly durationMs: number | null;
  readonly artworkUri: string | null;
  readonly localUri: string;
  readonly playbackMode: PlaybackMode;
}

export interface ArtistSummary {
  readonly name: string;
  readonly trackCount: number;
}

export interface AlbumSummary {
  readonly title: string;
  readonly artist: string | null;
  readonly trackCount: number;
}

export interface PlayHistoryEntry {
  readonly id: string;
  readonly trackId: string;
  readonly playedAt: string;
  readonly positionMs: number | null;
}

export type MediaPermissionState = 'unknown' | 'granted' | 'denied' | 'blocked';

export interface MediaScanResult {
  readonly scannedCount: number;
  readonly savedCount: number;
}

export interface DocumentImportResult {
  readonly importedCount: number;
  readonly skippedCount: number;
  readonly canceled: boolean;
  readonly importedTracks: readonly Track[];
}

export interface DatabaseTableCount {
  readonly table: string;
  readonly count: number;
}

export interface DatabaseInspection {
  readonly databaseName: string;
  readonly schemaVersion: number;
  readonly tableCounts: readonly DatabaseTableCount[];
  readonly recentTrackTitles: readonly string[];
}
