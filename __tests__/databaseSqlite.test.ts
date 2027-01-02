import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import {
  CURRENT_SCHEMA_VERSION,
  DatabaseMigrationError,
  migrateDatabase,
  type SqlBindValue,
  type SqlExecutor,
  type SqlRunResult,
} from '@/database/migrations';
import {
  addTrackToPlaylist,
  createPlaylist,
  deletePlaylist,
  duplicatePlaylist,
  getAllPlaylists,
  getPlaylistTracks,
  moveTrackInPlaylist,
  removeTrackFromPlaylist,
  updatePlaylistMetadata,
} from '@/database/playlistRepository';
import { deleteSetting, getSetting, setSetting } from '@/database/settingsRepository';
import {
  clearPlayHistory,
  deleteTracksByIds,
  findDuplicateTrackGroups,
  getAlbumsSummary,
  getAllTracks,
  getArtistsSummary,
  getDatabaseInspection,
  getFavoriteTrackIds,
  getFavoriteTracks,
  getListeningStats,
  getMostPlayedTracks,
  getPlayHistoryItems,
  getRecentTracks,
  recordPlayHistory,
  searchTracks,
  toggleFavoriteTrack,
  updateTrackDurationIfMissing,
  updateTrackMetadata,
  upsertTracks,
} from '@/database/trackRepository';

function toSqliteInputs(params: SqlBindValue[]): SQLInputValue[] {
  return params.map((value): SQLInputValue => {
    if (typeof value === 'boolean') {
      return value ? 1 : 0;
    }
    if (value instanceof ArrayBuffer) {
      return new Uint8Array(value);
    }
    return value;
  });
}

class RealSqliteExecutor implements SqlExecutor {
  readonly raw: DatabaseSync;
  private readonly failOnExecPattern: string | null;

  constructor(failOnExecPattern: string | null = null) {
    this.raw = new DatabaseSync(':memory:');
    this.failOnExecPattern = failOnExecPattern;
  }

  async execAsync(source: string): Promise<void> {
    if (this.failOnExecPattern && source.includes(this.failOnExecPattern)) {
      throw new Error(`Simulated SQL error on ${this.failOnExecPattern}`);
    }
    this.raw.exec(source);
  }

  async runAsync(source: string, params: SqlBindValue[]): Promise<SqlRunResult> {
    const result = this.raw.prepare(source).run(...toSqliteInputs(params));
    return {
      lastInsertRowId: Number(result.lastInsertRowid),
      changes: Number(result.changes),
    };
  }

  async getFirstAsync<T>(source: string, params: SqlBindValue[]): Promise<T | null> {
    const row = this.raw.prepare(source).get(...toSqliteInputs(params));
    return (row ?? null) as T | null;
  }

  async getAllAsync<T>(source: string, params: SqlBindValue[]): Promise<T[]> {
    return this.raw.prepare(source).all(...toSqliteInputs(params)) as T[];
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      await task();
      this.raw.exec('COMMIT');
    } catch (error) {
      this.raw.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.raw.close();
  }
}

const LEGACY_V1_SCHEMA_SQL = `
  PRAGMA foreign_keys = ON;
  CREATE TABLE tracks (
    id TEXT PRIMARY KEY NOT NULL,
    provider_id TEXT NOT NULL,
    provider_content_id TEXT NULL,
    title TEXT NOT NULL,
    artist TEXT NULL,
    album TEXT NULL,
    duration_ms INTEGER NULL,
    artwork_uri TEXT NULL,
    local_uri TEXT NULL,
    playback_mode TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE playlists (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    description TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE playlist_tracks (
    playlist_id TEXT NOT NULL,
    track_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, track_id),
    FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
    FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
  );
  CREATE TABLE favorites (
    track_id TEXT PRIMARY KEY NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
  );
  CREATE TABLE play_history (
    id TEXT PRIMARY KEY NOT NULL,
    track_id TEXT NOT NULL,
    played_at TEXT NOT NULL,
    position_ms INTEGER NULL,
    FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
  );
  CREATE TABLE app_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  PRAGMA user_version = 1;
`;

describe('SQLite real-engine migrations and repositories', () => {
  it('applies fresh v0 -> v2 migration with expected tables, indexes, and foreign keys', async () => {
    const db = new RealSqliteExecutor();
    try {
      const version = await migrateDatabase(db);
      expect(version).toBe(CURRENT_SCHEMA_VERSION);

      const tables = await db.getAllAsync<{ readonly name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name ASC",
        [],
      );
      expect(tables.map((row) => row.name)).toEqual([
        'app_settings',
        'favorites',
        'play_history',
        'playlist_tracks',
        'playlists',
        'tracks',
      ]);

      const indexes = await db.getAllAsync<{ readonly name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name ASC",
        [],
      );
      expect(indexes.map((row) => row.name)).toEqual([
        'idx_favorites_created_at',
        'idx_play_history_played_at',
        'idx_playlist_tracks_order',
        'idx_tracks_album',
        'idx_tracks_artist',
        'idx_tracks_provider_content',
        'idx_tracks_title',
      ]);

      const fkRow = await db.getFirstAsync<{ readonly foreign_keys: number }>(
        'PRAGMA foreign_keys',
        [],
      );
      expect(fkRow?.foreign_keys).toBe(1);

      // Foreign key enforcement prevents dangling favorites for unknown tracks.
      await expect(
        toggleFavoriteTrack(db, 'trk_missing', '2026-12-06T08:00:00Z'),
      ).rejects.toThrow();
    } finally {
      db.close();
    }
  });

  it('upgrades a populated real v1 database to v2 without losing any user records', async () => {
    const db = new RealSqliteExecutor();
    try {
      await db.execAsync(LEGACY_V1_SCHEMA_SQL);

      const seededTracks = await upsertTracks(
        db,
        [
          {
            providerId: 'local_file',
            providerContentId: 'v1-song.mp3',
            title: 'Legacy Song',
            artist: 'Legacy Artist',
            album: 'Legacy Album',
            durationMs: 205_000,
            artworkUri: null,
            localUri: 'file:///legacy/v1-song.mp3',
            playbackMode: 'local_file',
          },
        ],
        '2026-11-28T10:00:00Z',
      );
      const trackId = seededTracks[0]!.id;

      await toggleFavoriteTrack(db, trackId, '2026-11-28T10:05:00Z');
      const playlist = await createPlaylist(db, 'V1 Listesi', 'Korunmalı', '2026-11-28T10:06:00Z');
      await addTrackToPlaylist(db, playlist.id, trackId, '2026-11-28T10:07:00Z');
      await recordPlayHistory(db, trackId, 45_000, '2026-11-28T10:08:00Z');
      await setSetting(db, 'library.sortOrder', 'duration_desc');

      const upgradedVersion = await migrateDatabase(db);
      expect(upgradedVersion).toBe(2);

      // Re-running migration must be idempotent.
      expect(await migrateDatabase(db)).toBe(2);

      const inspection = await getDatabaseInspection(db, 'omnimusic-test.db');
      expect(inspection.schemaVersion).toBe(2);
      expect(inspection.tableCounts).toEqual([
        { table: 'tracks', count: 1 },
        { table: 'playlists', count: 1 },
        { table: 'playlist_tracks', count: 1 },
        { table: 'favorites', count: 1 },
        { table: 'play_history', count: 1 },
        { table: 'app_settings', count: 1 },
      ]);
      expect(await getFavoriteTrackIds(db)).toEqual([trackId]);
      expect((await getPlaylistTracks(db, playlist.id)).map((t) => t.id)).toEqual([trackId]);
      expect(await getSetting(db, 'library.sortOrder')).toBe('duration_desc');
    } finally {
      db.close();
    }
  });

  it('rolls back failed v1 -> v2 migration in real SQLite and leaves v1 version and rows intact', async () => {
    const db = new RealSqliteExecutor('idx_playlist_tracks_order');
    try {
      await db.execAsync(LEGACY_V1_SCHEMA_SQL);
      const [track] = await upsertTracks(
        db,
        [
          {
            providerId: 'local_file',
            providerContentId: 'keep.mp3',
            title: 'Keep Me',
            artist: 'Artist',
            album: null,
            durationMs: 120_000,
            artworkUri: null,
            localUri: 'file:///keep.mp3',
            playbackMode: 'local_file',
          },
        ],
        '2026-11-28T10:00:00Z',
      );

      await expect(migrateDatabase(db)).rejects.toBeInstanceOf(DatabaseMigrationError);

      const versionRow = await db.getFirstAsync<{ readonly user_version: number }>(
        'PRAGMA user_version',
        [],
      );
      expect(versionRow?.user_version).toBe(1);
      expect((await getAllTracks(db)).map((item) => item.id)).toEqual([track!.id]);
    } finally {
      db.close();
    }
  });

  it('executes full Phase 3 track, favorite, playlist, history, wildcard search, and settings queries', async () => {
    const db = new RealSqliteExecutor();
    try {
      await migrateDatabase(db);

      const tracks = await upsertTracks(
        db,
        [
          {
            providerId: 'local_file',
            providerContentId: 'rock.mp3',
            title: '100% Rock_Live',
            artist: 'Anadolu Band',
            album: 'Live Session',
            durationMs: null,
            artworkUri: null,
            localUri: 'file:///rock.mp3',
            playbackMode: 'local_file',
          },
          {
            providerId: 'local_mediastore',
            providerContentId: 'content://audio/2',
            title: 'Acoustic Morning',
            artist: 'Anadolu Band',
            album: 'Morning Tape',
            durationMs: 180_000,
            artworkUri: null,
            localUri: 'content://audio/2',
            playbackMode: 'local_file',
          },
          {
            providerId: 'local_file',
            providerContentId: 'solo.mp3',
            title: 'Night Drive',
            artist: null,
            album: null,
            durationMs: 240_000,
            artworkUri: null,
            localUri: 'file:///solo.mp3',
            playbackMode: 'local_file',
          },
        ],
        '2026-12-06T08:00:00Z',
      );
      const [rock, acoustic, night] = tracks;

      // Backfill duration and verify rescan preserves stable ID and foreign keys.
      await updateTrackDurationIfMissing(db, rock!.id, 210_000, '2026-12-06T08:01:00Z');
      await toggleFavoriteTrack(db, rock!.id, '2026-12-06T08:02:00Z');
      await toggleFavoriteTrack(db, night!.id, '2026-12-06T08:03:00Z');

      const rescanned = await upsertTracks(
        db,
        [
          {
            providerId: 'local_file',
            providerContentId: 'rock.mp3',
            title: '100% Rock_Live (Remastered)',
            artist: 'Anadolu Band',
            album: 'Live Session',
            durationMs: null,
            artworkUri: null,
            localUri: 'file:///rock.mp3',
            playbackMode: 'local_file',
          },
        ],
        '2026-12-06T08:04:00Z',
      );
      expect(rescanned[0]?.id).toBe(rock!.id);
      expect(rescanned[0]?.durationMs).toBe(210_000);
      expect((await getFavoriteTracks(db)).map((t) => t.id)).toEqual([night!.id, rock!.id]);

      // Escaped SQL LIKE search does not treat % or _ as wildcards.
      const percentMatches = await searchTracks(db, '100%');
      expect(percentMatches.map((t) => t.id)).toEqual([rock!.id]);
      const underscoreMatches = await searchTracks(db, 'Rock_Live');
      expect(underscoreMatches.map((t) => t.id)).toEqual([rock!.id]);
      expect(await searchTracks(db, '_')).toEqual(percentMatches);

      // Artists & albums summaries.
      expect(await getArtistsSummary(db, 'Bilinmeyen Sanatçı')).toEqual([
        { name: 'Anadolu Band', trackCount: 2 },
        { name: 'Bilinmeyen Sanatçı', trackCount: 1 },
      ]);
      expect(await getAlbumsSummary(db, 'Bilinmeyen Albüm')).toHaveLength(3);

      // Playlists CRUD, dedup, reorder, remove re-index, and ON DELETE CASCADE.
      const playlist = await createPlaylist(db, 'Favori Karışım', 'Akşam', '2026-12-06T08:05:00Z');
      expect(await addTrackToPlaylist(db, playlist.id, rock!.id, '2026-12-06T08:06:00Z')).toBe(
        true,
      );
      expect(await addTrackToPlaylist(db, playlist.id, rock!.id, '2026-12-06T08:06:30Z')).toBe(
        false,
      );
      expect(await addTrackToPlaylist(db, playlist.id, acoustic!.id, '2026-12-06T08:07:00Z')).toBe(
        true,
      );
      expect(await addTrackToPlaylist(db, playlist.id, night!.id, '2026-12-06T08:08:00Z')).toBe(
        true,
      );

      await moveTrackInPlaylist(db, playlist.id, 2, 0, '2026-12-06T08:09:00Z');
      expect((await getPlaylistTracks(db, playlist.id)).map((t) => t.id)).toEqual([
        night!.id,
        rock!.id,
        acoustic!.id,
      ]);

      await removeTrackFromPlaylist(db, playlist.id, rock!.id, '2026-12-06T08:10:00Z');
      expect((await getPlaylistTracks(db, playlist.id)).map((t) => t.id)).toEqual([
        night!.id,
        acoustic!.id,
      ]);
      const positions = await db.getAllAsync<{ readonly position: number }>(
        'SELECT position FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC',
        [playlist.id],
      );
      expect(positions.map((row) => row.position)).toEqual([0, 1]);

      await updatePlaylistMetadata(db, playlist.id, 'Gece Karışımı', null, '2026-12-06T08:11:00Z');
      expect(await getAllPlaylists(db)).toEqual([
        expect.objectContaining({
          id: playlist.id,
          name: 'Gece Karışımı',
          description: null,
          trackCount: 2,
        }),
      ]);

      await deletePlaylist(db, playlist.id);
      const orphanCount = await db.getFirstAsync<{ readonly count: number }>(
        'SELECT COUNT(*) AS count FROM playlist_tracks',
        [],
      );
      expect(orphanCount?.count).toBe(0);

      // Play history chronological log + deduplicated recent tracks + clear.
      await recordPlayHistory(db, rock!.id, 0, '2026-12-06T08:12:00Z');
      await recordPlayHistory(db, acoustic!.id, 10_000, '2026-12-06T08:13:00Z');
      await recordPlayHistory(db, rock!.id, 30_000, '2026-12-06T08:14:00Z');

      const historyItems = await getPlayHistoryItems(db, 10);
      expect(historyItems).toHaveLength(3);
      expect(historyItems.map((item) => item.track.id)).toEqual([rock!.id, acoustic!.id, rock!.id]);

      const recent = await getRecentTracks(db, 10);
      expect(recent.map((item) => item.id)).toEqual([rock!.id, acoustic!.id]);

      await clearPlayHistory(db);
      expect(await getPlayHistoryItems(db, 10)).toEqual([]);

      // Settings roundtrip.
      await setSetting(db, 'library.sortOrder', 'artist_asc');
      expect(await getSetting(db, 'library.sortOrder')).toBe('artist_asc');
      await deleteSetting(db, 'library.sortOrder');
      expect(await getSetting(db, 'library.sortOrder')).toBeNull();
    } finally {
      db.close();
    }
  });

  it('distinguishes albums with identical names across artists, updates track metadata, and deletes tracks atomically', async () => {
    const db = new RealSqliteExecutor();
    try {
      await migrateDatabase(db);

      const saved = await upsertTracks(
        db,
        [
          {
            providerId: 'local_file',
            providerContentId: 'hits-1.mp3',
            title: 'Track One',
            artist: 'Artist One',
            album: 'Greatest Hits',
            durationMs: 120_000,
            artworkUri: null,
            localUri: 'file:///hits-1.mp3',
            playbackMode: 'local_file',
          },
          {
            providerId: 'local_file',
            providerContentId: 'hits-2.mp3',
            title: 'Track Two',
            artist: 'Artist Two',
            album: 'Greatest Hits',
            durationMs: 140_000,
            artworkUri: null,
            localUri: 'file:///hits-2.mp3',
            playbackMode: 'local_file',
          },
          {
            providerId: 'local_file',
            providerContentId: 'single-a.mp3',
            title: 'Loose Track',
            artist: 'Artist One',
            album: '',
            durationMs: 90_000,
            artworkUri: null,
            localUri: 'file:///loose.mp3',
            playbackMode: 'local_file',
          },
          {
            providerId: 'local_file',
            providerContentId: 'single-b.mp3',
            title: 'Another Loose Track',
            artist: 'Artist Two',
            album: null,
            durationMs: 95_000,
            artworkUri: null,
            localUri: 'file:///loose2.mp3',
            playbackMode: 'local_file',
          },
        ],
        '2026-12-06T09:00:00Z',
      );

      const albums = await getAlbumsSummary(db, 'Bilinmeyen Albüm');
      expect(albums).toEqual([
        { title: 'Greatest Hits', artist: 'Artist One', trackCount: 1 },
        { title: 'Greatest Hits', artist: 'Artist Two', trackCount: 1 },
        { title: 'Bilinmeyen Albüm', artist: null, trackCount: 2 },
      ]);

      const firstTrack = saved[0]!;
      await expect(
        updateTrackMetadata(db, firstTrack.id, { title: '   ', artist: 'X', album: 'Y' }),
      ).rejects.toThrow('Track title cannot be empty.');

      const updated = await updateTrackMetadata(
        db,
        firstTrack.id,
        { title: '  Updated Title  ', artist: '  Artist Updated ', album: '  ' },
        '2026-12-06T09:05:00Z',
      );
      expect(updated).toMatchObject({
        id: firstTrack.id,
        title: 'Updated Title',
        artist: 'Artist Updated',
        album: null,
        updatedAt: '2026-12-06T09:05:00Z',
      });
      expect(
        await updateTrackMetadata(db, 'missing_id', {
          title: 'Missing',
          artist: null,
          album: null,
        }),
      ).toBeNull();

      const playlist = await createPlaylist(db, 'Mix', null, '2026-12-06T09:06:00Z');
      await addTrackToPlaylist(db, playlist.id, firstTrack.id, '2026-12-06T09:06:00Z');
      await toggleFavoriteTrack(db, firstTrack.id, '2026-12-06T09:06:00Z');
      await recordPlayHistory(db, firstTrack.id, 10_000, '2026-12-06T09:06:00Z');

      expect(await deleteTracksByIds(db, [])).toBe(0);
      expect(await deleteTracksByIds(db, [firstTrack.id, firstTrack.id, ' '])).toBe(1);

      expect((await getAllTracks(db)).map((item) => item.id)).not.toContain(firstTrack.id);
      expect(await getFavoriteTrackIds(db)).toEqual([]);
      expect(await getPlayHistoryItems(db, 10)).toEqual([]);
      expect(await getPlaylistTracks(db, playlist.id)).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('computes most-played tracks, listening stats, playlist duplication, and duplicate track detection', async () => {
    const db = new RealSqliteExecutor();
    try {
      await migrateDatabase(db);

      const tracks = await upsertTracks(
        db,
        [
          {
            providerId: 'local_file',
            providerContentId: 'song-a.mp3',
            title: 'Uzun İnce Bir Yoldayım',
            artist: 'Aşık Veysel',
            album: 'Klasikler',
            durationMs: 210_000,
            artworkUri: null,
            localUri: 'file:///a.mp3',
            playbackMode: 'local_file',
          },
          {
            providerId: 'local_mediastore',
            providerContentId: 'content://dup-a',
            title: 'Uzun İnce Bir Yoldayım!',
            artist: 'Aşık Veysel',
            album: null,
            durationMs: null,
            artworkUri: null,
            localUri: 'content://dup-a',
            playbackMode: 'local_file',
          },
          {
            providerId: 'local_file',
            providerContentId: 'song-b.mp3',
            title: 'Gülpembe',
            artist: 'Barış Manço',
            album: 'Sözüm Meclisten Dışarı',
            durationMs: 285_000,
            artworkUri: null,
            localUri: 'file:///b.mp3',
            playbackMode: 'local_file',
          },
        ],
        '2026-12-06T10:00:00Z',
      );
      const [trackA, trackADup, trackB] = tracks;

      await toggleFavoriteTrack(db, trackADup!.id, '2026-12-06T10:01:00Z');
      await recordPlayHistory(db, trackB!.id, 0, '2026-12-06T10:02:00Z');
      await recordPlayHistory(db, trackB!.id, 0, '2026-12-06T10:03:00Z');
      await recordPlayHistory(db, trackA!.id, 0, '2026-12-06T10:04:00Z');

      const mostPlayed = await getMostPlayedTracks(db, 5);
      expect(mostPlayed).toHaveLength(2);
      expect(mostPlayed[0]).toMatchObject({
        playCount: 2,
        track: expect.objectContaining({ id: trackB!.id }),
      });
      expect(mostPlayed[1]).toMatchObject({
        playCount: 1,
        track: expect.objectContaining({ id: trackA!.id }),
      });

      const stats = await getListeningStats(db);
      expect(stats).toEqual({ totalPlays: 3, uniqueTracksPlayed: 2 });

      const favIds = await getFavoriteTrackIds(db);
      const dupGroups = findDuplicateTrackGroups(tracks, favIds);
      expect(dupGroups).toHaveLength(1);
      // Favorited duplicate is prioritized first so non-favorited copy is safely pruned.
      expect(dupGroups[0]?.tracks.map((t) => t.id)).toEqual([trackADup!.id, trackA!.id]);

      const sourcePlaylist = await createPlaylist(
        db,
        'Anadolu',
        'Favoriler',
        '2026-12-06T10:05:00Z',
      );
      await addTrackToPlaylist(db, sourcePlaylist.id, trackB!.id, '2026-12-06T10:06:00Z');
      await addTrackToPlaylist(db, sourcePlaylist.id, trackA!.id, '2026-12-06T10:07:00Z');

      const cloned = await duplicatePlaylist(
        db,
        sourcePlaylist.id,
        'Anadolu (Kopya)',
        '2026-12-06T10:08:00Z',
      );
      expect(cloned).toMatchObject({
        name: 'Anadolu (Kopya)',
        description: 'Favoriler',
        trackCount: 2,
      });
      expect((await getPlaylistTracks(db, cloned!.id)).map((t) => t.id)).toEqual([
        trackB!.id,
        trackA!.id,
      ]);
      expect(await duplicatePlaylist(db, 'missing_pl', 'Copy')).toBeNull();
    } finally {
      db.close();
    }
  });
});
