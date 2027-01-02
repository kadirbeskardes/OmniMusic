export type LocalProviderId = 'local_mediastore' | 'local_file';

export type RemoteCatalogProviderId =
  | 'youtube_official'
  | 'soundcloud_official'
  | 'dailymotion_official'
  | 'oembed_catalog'
  | 'audius_official'
  | 'internet_archive'
  | 'rss_audio_feed';

export type TrackProviderId = LocalProviderId | RemoteCatalogProviderId | 'direct_audio_url';

export type PlaybackMode = 'local_file' | 'authorized_stream' | 'extracted_stream';

export type RepeatMode = 'off' | 'all' | 'one';

export type PlaybackRate = 0.75 | 1 | 1.25 | 1.5 | 2;

export const PLAYBACK_RATES: readonly PlaybackRate[] = [0.75, 1, 1.25, 1.5, 2];

export type SleepTimerMode = 'off' | 'duration' | 'end_of_track';

export type TrackSortOrder = 'title_asc' | 'artist_asc' | 'recent_added' | 'duration_desc';

export interface Track {
  readonly id: string;
  readonly providerId: TrackProviderId;
  readonly providerContentId: string | null;
  readonly title: string;
  readonly artist: string | null;
  readonly album: string | null;
  readonly durationMs: number | null;
  readonly artworkUri: string | null;
  readonly localUri: string | null;
  /**
   * Ephemeral HTTPS stream URI for authorized direct audio playback (never persisted to SQLite).
   */
  readonly streamUrl?: string | null;
  /**
   * Optional ISO-8601 expiry timestamp for signed/temporary stream URLs.
   */
  readonly expiresAt?: string | null;
  readonly playbackMode: PlaybackMode;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface UpsertTrackInput {
  readonly id?: string;
  readonly providerId: LocalProviderId | RemoteCatalogProviderId;
  readonly providerContentId: string | null;
  readonly title: string;
  readonly artist: string | null;
  readonly album: string | null;
  readonly durationMs: number | null;
  readonly artworkUri: string | null;
  readonly localUri: string | null;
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

export interface PlayHistoryTrackItem {
  readonly id: string;
  readonly track: Track;
  readonly playedAt: string;
  readonly positionMs: number | null;
}

export interface PlaylistSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly trackCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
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

export interface MostPlayedTrackItem {
  readonly track: Track;
  readonly playCount: number;
  readonly lastPlayedAt: string;
}

export interface ListeningStats {
  readonly totalPlays: number;
  readonly uniqueTracksPlayed: number;
}

export interface SavedPlaybackSession {
  readonly trackId: string;
  readonly queueTrackIds: readonly string[];
  readonly positionMs: number;
  readonly savedAt: string;
}

export interface DuplicateTrackGroup {
  readonly key: string;
  readonly title: string;
  readonly artist: string | null;
  readonly tracks: readonly Track[];
}

export interface BackupExportResult {
  readonly canceled: boolean;
  readonly fileName: string | null;
  readonly fileUri: string | null;
  readonly trackCount: number;
  readonly playlistCount: number;
  readonly favoriteCount: number;
}

export interface BackupImportResult {
  readonly canceled: boolean;
  readonly importedTracks: number;
  readonly restoredPlaylists: number;
  readonly restoredFavorites: number;
  readonly skippedItems: number;
}
