import type { SqlExecutor } from '@/database/migrations';
import type {
  AlbumSummary,
  ArtistSummary,
  DatabaseInspection,
  DatabaseTableCount,
  PlaybackMode,
  PlayHistoryTrackItem,
  Track,
  TrackProviderId,
  TrackSortOrder,
  UpsertTrackInput,
} from '@/types/music';

export interface TrackRow {
  readonly id: string;
  readonly provider_id: string;
  readonly provider_content_id: string | null;
  readonly title: string;
  readonly artist: string | null;
  readonly album: string | null;
  readonly duration_ms: number | null;
  readonly artwork_uri: string | null;
  readonly local_uri: string | null;
  readonly playback_mode: string;
  readonly created_at: string;
  readonly updated_at: string;
}

interface IdRow {
  readonly id: string;
}

interface CountRow {
  readonly count: number;
}

interface UserVersionRow {
  readonly user_version: number;
}

interface ArtistCountRow {
  readonly artist_name: string | null;
  readonly track_count: number;
}

interface AlbumCountRow {
  readonly album_title: string | null;
  readonly artist_name: string | null;
  readonly track_count: number;
}

const INSPECTION_TABLES = [
  'tracks',
  'playlists',
  'playlist_tracks',
  'favorites',
  'play_history',
  'app_settings',
] as const;

const KNOWN_PROVIDER_IDS: ReadonlySet<TrackProviderId> = new Set([
  'local_mediastore',
  'local_file',
  'youtube_official',
  'soundcloud_official',
  'dailymotion_official',
  'oembed_catalog',
  'audius_official',
  'internet_archive',
  'rss_audio_feed',
  'direct_audio_url',
]);

function normalizeStoredProviderId(raw: string): TrackProviderId {
  return KNOWN_PROVIDER_IDS.has(raw as TrackProviderId)
    ? (raw as TrackProviderId)
    : 'local_mediastore';
}

function normalizeStoredPlaybackMode(raw: string): PlaybackMode {
  if (raw === 'authorized_stream') {
    return 'authorized_stream';
  }
  if (raw === 'extracted_stream' || raw === 'official_external') {
    return 'extracted_stream';
  }
  return 'local_file';
}

export function mapTrackRow(row: TrackRow): Track {
  return {
    id: row.id,
    providerId: normalizeStoredProviderId(row.provider_id),
    providerContentId: row.provider_content_id,
    title: row.title,
    artist: row.artist,
    album: row.album,
    durationMs: row.duration_ms,
    artworkUri: row.artwork_uri,
    localUri: row.local_uri,
    playbackMode: normalizeStoredPlaybackMode(row.playback_mode),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createStableId(prefix: string, seed: string): string {
  let hashA = 2166136261;
  let hashB = 0x9e3779b9;
  for (let i = 0; i < seed.length; i += 1) {
    const code = seed.charCodeAt(i);
    hashA ^= code;
    hashA = Math.imul(hashA, 16777619);
    hashB ^= code + i;
    hashB = Math.imul(hashB, 2246822519);
  }
  const partA = (hashA >>> 0).toString(16).padStart(8, '0');
  const partB = (hashB >>> 0).toString(16).padStart(8, '0');
  return `${prefix}_${partA}${partB}`;
}

export function buildTrackId(input: UpsertTrackInput): string {
  if (input.id) {
    return input.id;
  }
  const seed = `${input.providerId}:${input.providerContentId ?? input.localUri ?? input.title}`;
  return createStableId('trk', seed);
}

/**
 * Inserts or updates tracks without replacing rows so foreign-key references remain intact.
 */
export async function upsertTracks(
  db: SqlExecutor,
  inputs: readonly UpsertTrackInput[],
  nowIso: string = new Date().toISOString(),
): Promise<Track[]> {
  if (inputs.length === 0) {
    return [];
  }

  const savedTracks: Track[] = [];

  await db.withTransactionAsync(async () => {
    for (const input of inputs) {
      const existing =
        input.providerContentId !== null
          ? await db.getFirstAsync<IdRow>(
              'SELECT id FROM tracks WHERE provider_id = ? AND provider_content_id = ? LIMIT 1',
              [input.providerId, input.providerContentId],
            )
          : input.localUri !== null
            ? await db.getFirstAsync<IdRow>(
                'SELECT id FROM tracks WHERE provider_id = ? AND local_uri = ? LIMIT 1',
                [input.providerId, input.localUri],
              )
            : null;

      const trackId = existing?.id ?? buildTrackId(input);

      if (existing) {
        await db.runAsync(
          `UPDATE tracks
           SET title = ?,
               artist = ?,
               album = ?,
               duration_ms = COALESCE(?, duration_ms),
               artwork_uri = COALESCE(?, artwork_uri),
               local_uri = ?,
               playback_mode = ?,
               updated_at = ?
           WHERE id = ?`,
          [
            input.title,
            input.artist,
            input.album,
            input.durationMs,
            input.artworkUri,
            input.localUri,
            input.playbackMode,
            nowIso,
            trackId,
          ],
        );
      } else {
        await db.runAsync(
          `INSERT INTO tracks (
             id,
             provider_id,
             provider_content_id,
             title,
             artist,
             album,
             duration_ms,
             artwork_uri,
             local_uri,
             playback_mode,
             created_at,
             updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            trackId,
            input.providerId,
            input.providerContentId,
            input.title,
            input.artist,
            input.album,
            input.durationMs,
            input.artworkUri,
            input.localUri,
            input.playbackMode,
            nowIso,
            nowIso,
          ],
        );
      }

      const row = await db.getFirstAsync<TrackRow>('SELECT * FROM tracks WHERE id = ? LIMIT 1', [
        trackId,
      ]);
      if (row) {
        savedTracks.push(mapTrackRow(row));
      }
    }
  });

  return savedTracks;
}

export async function getAllTracks(db: SqlExecutor): Promise<Track[]> {
  const rows = await db.getAllAsync<TrackRow>(
    'SELECT * FROM tracks ORDER BY title COLLATE NOCASE ASC, created_at DESC',
    [],
  );
  return rows.map(mapTrackRow);
}

function escapeSqlLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export async function searchTracks(db: SqlExecutor, rawQuery: string): Promise<Track[]> {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return getAllTracks(db);
  }
  const likePattern = `%${escapeSqlLikePattern(trimmed)}%`;
  const rows = await db.getAllAsync<TrackRow>(
    `SELECT * FROM tracks
     WHERE title LIKE ? ESCAPE '\\' COLLATE NOCASE
        OR COALESCE(artist, '') LIKE ? ESCAPE '\\' COLLATE NOCASE
        OR COALESCE(album, '') LIKE ? ESCAPE '\\' COLLATE NOCASE
     ORDER BY title COLLATE NOCASE ASC`,
    [likePattern, likePattern, likePattern],
  );
  return rows.map(mapTrackRow);
}

export async function getArtistsSummary(
  db: SqlExecutor,
  unknownArtistLabel: string,
): Promise<ArtistSummary[]> {
  const rows = await db.getAllAsync<ArtistCountRow>(
    `SELECT NULLIF(TRIM(artist), '') AS artist_name, COUNT(*) AS track_count
     FROM tracks
     GROUP BY COALESCE(NULLIF(TRIM(artist), ''), '')
     ORDER BY COALESCE(NULLIF(TRIM(artist), ''), 'zzzz') COLLATE NOCASE ASC`,
    [],
  );
  return rows.map((row) => ({
    name: row.artist_name ?? unknownArtistLabel,
    trackCount: row.track_count,
  }));
}

export async function getAlbumsSummary(
  db: SqlExecutor,
  unknownAlbumLabel: string,
): Promise<AlbumSummary[]> {
  const rows = await db.getAllAsync<AlbumCountRow>(
    `SELECT NULLIF(TRIM(album), '') AS album_title,
            CASE
              WHEN NULLIF(TRIM(album), '') IS NULL THEN NULL
              ELSE NULLIF(TRIM(artist), '')
            END AS artist_name,
            COUNT(*) AS track_count
     FROM tracks
     GROUP BY COALESCE(NULLIF(TRIM(album), ''), ''),
              CASE
                WHEN NULLIF(TRIM(album), '') IS NULL THEN ''
                ELSE COALESCE(NULLIF(TRIM(artist), ''), '')
              END
     ORDER BY COALESCE(NULLIF(TRIM(album), ''), 'zzzz') COLLATE NOCASE ASC,
              COALESCE(artist_name, 'zzzz') COLLATE NOCASE ASC`,
    [],
  );
  return rows.map((row) => ({
    title: row.album_title ?? unknownAlbumLabel,
    artist: row.artist_name,
    trackCount: row.track_count,
  }));
}

export interface UpdateTrackMetadataInput {
  readonly title: string;
  readonly artist: string | null;
  readonly album: string | null;
}

export async function updateTrackMetadata(
  db: SqlExecutor,
  trackId: string,
  metadata: UpdateTrackMetadataInput,
  nowIso: string = new Date().toISOString(),
): Promise<Track | null> {
  const trimmedTitle = metadata.title.trim();
  if (!trimmedTitle) {
    throw new Error('Track title cannot be empty.');
  }
  const cleanArtist = metadata.artist?.trim() || null;
  const cleanAlbum = metadata.album?.trim() || null;

  await db.runAsync(
    `UPDATE tracks
     SET title = ?,
         artist = ?,
         album = ?,
         updated_at = ?
     WHERE id = ?`,
    [trimmedTitle, cleanArtist, cleanAlbum, nowIso, trackId],
  );

  const row = await db.getFirstAsync<TrackRow>('SELECT * FROM tracks WHERE id = ? LIMIT 1', [
    trackId,
  ]);
  return row ? mapTrackRow(row) : null;
}

export async function deleteTracksByIds(
  db: SqlExecutor,
  trackIds: readonly string[],
): Promise<number> {
  const uniqueIds = Array.from(new Set(trackIds.filter((id) => id.trim().length > 0)));
  if (uniqueIds.length === 0) {
    return 0;
  }

  let deletedCount = 0;
  await db.withTransactionAsync(async () => {
    for (const id of uniqueIds) {
      const result = await db.runAsync('DELETE FROM tracks WHERE id = ?', [id]);
      deletedCount += result.changes;
    }
  });
  return deletedCount;
}

export async function updateTrackDurationIfMissing(
  db: SqlExecutor,
  trackId: string,
  durationMs: number,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  if (durationMs <= 0) {
    return;
  }
  await db.runAsync(
    `UPDATE tracks
     SET duration_ms = ?, updated_at = ?
     WHERE id = ? AND (duration_ms IS NULL OR duration_ms <= 0)`,
    [Math.round(durationMs), nowIso, trackId],
  );
}

export async function recordPlayHistory(
  db: SqlExecutor,
  trackId: string,
  positionMs: number | null = 0,
  playedAt: string = new Date().toISOString(),
): Promise<void> {
  const randomSuffix = Math.floor(Math.random() * 1_000_000)
    .toString(36)
    .padStart(4, '0');
  const historyId = createStableId('hist', `${trackId}:${playedAt}:${randomSuffix}`);
  await db.runAsync(
    `INSERT INTO play_history (id, track_id, played_at, position_ms)
     VALUES (?, ?, ?, ?)`,
    [historyId, trackId, playedAt, positionMs],
  );
}

export async function getRecentTracks(db: SqlExecutor, limit: number = 10): Promise<Track[]> {
  const rows = await db.getAllAsync<TrackRow>(
    `SELECT t.*
     FROM tracks t
     INNER JOIN (
       SELECT track_id, MAX(played_at) AS last_played_at
       FROM play_history
       GROUP BY track_id
     ) h ON h.track_id = t.id
     ORDER BY h.last_played_at DESC
     LIMIT ?`,
    [limit],
  );
  return rows.map(mapTrackRow);
}

interface FavoriteIdRow {
  readonly track_id: string;
}

interface HistoryJoinedRow extends TrackRow {
  readonly history_id: string;
  readonly played_at: string;
  readonly position_ms: number | null;
}

/**
 * Sorts a list of tracks according to the selected library/search sort mode.
 */
export function sortTracks(tracks: readonly Track[], sortOrder: TrackSortOrder): Track[] {
  const copy = [...tracks];
  copy.sort((a, b) => {
    if (sortOrder === 'artist_asc') {
      const artistA = (a.artist ?? '').trim();
      const artistB = (b.artist ?? '').trim();
      if (artistA && !artistB) {
        return -1;
      }
      if (!artistA && artistB) {
        return 1;
      }
      const artistCmp = artistA.localeCompare(artistB, 'tr', { sensitivity: 'base' });
      if (artistCmp !== 0) {
        return artistCmp;
      }
    } else if (sortOrder === 'recent_added') {
      const dateCmp = b.createdAt.localeCompare(a.createdAt);
      if (dateCmp !== 0) {
        return dateCmp;
      }
    } else if (sortOrder === 'duration_desc') {
      const durDiff = (b.durationMs ?? 0) - (a.durationMs ?? 0);
      if (durDiff !== 0) {
        return durDiff;
      }
    }
    return a.title.localeCompare(b.title, 'tr', { sensitivity: 'base' });
  });
  return copy;
}

export async function getFavoriteTrackIds(db: SqlExecutor): Promise<string[]> {
  const rows = await db.getAllAsync<FavoriteIdRow>(
    'SELECT track_id FROM favorites ORDER BY created_at DESC',
    [],
  );
  return rows.map((row) => row.track_id);
}

export async function getFavoriteTracks(db: SqlExecutor): Promise<Track[]> {
  const rows = await db.getAllAsync<TrackRow>(
    `SELECT t.*
     FROM tracks t
     INNER JOIN favorites f ON f.track_id = t.id
     ORDER BY f.created_at DESC`,
    [],
  );
  return rows.map(mapTrackRow);
}

export async function toggleFavoriteTrack(
  db: SqlExecutor,
  trackId: string,
  nowIso: string = new Date().toISOString(),
): Promise<boolean> {
  const existing = await db.getFirstAsync<FavoriteIdRow>(
    'SELECT track_id FROM favorites WHERE track_id = ? LIMIT 1',
    [trackId],
  );
  if (existing) {
    await db.runAsync('DELETE FROM favorites WHERE track_id = ?', [trackId]);
    return false;
  }
  await db.runAsync('INSERT INTO favorites (track_id, created_at) VALUES (?, ?)', [
    trackId,
    nowIso,
  ]);
  return true;
}

export async function getPlayHistoryItems(
  db: SqlExecutor,
  limit: number = 50,
): Promise<PlayHistoryTrackItem[]> {
  const rows = await db.getAllAsync<HistoryJoinedRow>(
    `SELECT t.*,
            h.id AS history_id,
            h.played_at AS played_at,
            h.position_ms AS position_ms
     FROM play_history h
     INNER JOIN tracks t ON t.id = h.track_id
     ORDER BY h.played_at DESC
     LIMIT ?`,
    [limit],
  );
  return rows.map((row) => ({
    id: row.history_id,
    track: mapTrackRow(row),
    playedAt: row.played_at,
    positionMs: row.position_ms,
  }));
}

export async function clearPlayHistory(db: SqlExecutor): Promise<void> {
  await db.runAsync('DELETE FROM play_history', []);
}

export async function getDatabaseInspection(
  db: SqlExecutor,
  databaseName: string,
): Promise<DatabaseInspection> {
  const versionRow = await db.getFirstAsync<UserVersionRow>('PRAGMA user_version', []);
  const tableCounts: DatabaseTableCount[] = [];

  for (const table of INSPECTION_TABLES) {
    const row = await db.getFirstAsync<CountRow>(`SELECT COUNT(*) AS count FROM ${table}`, []);
    tableCounts.push({
      table,
      count: row?.count ?? 0,
    });
  }

  const recentRows = await db.getAllAsync<{ readonly title: string }>(
    'SELECT title FROM tracks ORDER BY updated_at DESC LIMIT 5',
    [],
  );

  return {
    databaseName,
    schemaVersion: versionRow?.user_version ?? 0,
    tableCounts,
    recentTrackTitles: recentRows.map((row) => row.title),
  };
}
