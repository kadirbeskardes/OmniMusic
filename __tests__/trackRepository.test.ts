import type { SqlBindValue, SqlExecutor, SqlRunResult } from '@/database/migrations';
import {
  clearPlayHistory,
  getAlbumsSummary,
  getAllTracks,
  getArtistsSummary,
  getDatabaseInspection,
  getFavoriteTrackIds,
  getFavoriteTracks,
  getPlayHistoryItems,
  getRecentTracks,
  recordPlayHistory,
  searchTracks,
  sortTracks,
  toggleFavoriteTrack,
  updateTrackDurationIfMissing,
  upsertTracks,
} from '@/database/trackRepository';

interface StoredTrack {
  id: string;
  provider_id: string;
  provider_content_id: string | null;
  title: string;
  artist: string | null;
  album: string | null;
  duration_ms: number | null;
  artwork_uri: string | null;
  local_uri: string | null;
  playback_mode: string;
  created_at: string;
  updated_at: string;
}

interface StoredHistory {
  id: string;
  track_id: string;
  played_at: string;
  position_ms: number | null;
}

interface StoredFavorite {
  track_id: string;
  created_at: string;
}

class InMemoryTrackDb implements SqlExecutor {
  tracks: StoredTrack[] = [];
  history: StoredHistory[] = [];
  favorites: StoredFavorite[] = [];

  async execAsync(_source: string): Promise<void> {}

  async runAsync(source: string, params: SqlBindValue[]): Promise<SqlRunResult> {
    if (source.startsWith('INSERT INTO tracks')) {
      this.tracks.push({
        id: String(params[0]),
        provider_id: String(params[1]),
        provider_content_id: (params[2] as string | null) ?? null,
        title: String(params[3]),
        artist: (params[4] as string | null) ?? null,
        album: (params[5] as string | null) ?? null,
        duration_ms: (params[6] as number | null) ?? null,
        artwork_uri: (params[7] as string | null) ?? null,
        local_uri: (params[8] as string | null) ?? null,
        playback_mode: String(params[9]),
        created_at: String(params[10]),
        updated_at: String(params[11]),
      });
      return { lastInsertRowId: this.tracks.length, changes: 1 };
    }

    if (source.startsWith('UPDATE tracks') && source.includes('WHERE id = ? AND')) {
      const durationMs = Number(params[0]);
      const updatedAt = String(params[1]);
      const id = String(params[2]);
      const row = this.tracks.find((item) => item.id === id);
      if (row && (row.duration_ms === null || row.duration_ms <= 0)) {
        row.duration_ms = durationMs;
        row.updated_at = updatedAt;
        return { lastInsertRowId: 0, changes: 1 };
      }
      return { lastInsertRowId: 0, changes: 0 };
    }

    if (source.startsWith('UPDATE tracks')) {
      const id = String(params[8]);
      const row = this.tracks.find((item) => item.id === id);
      if (row) {
        row.title = String(params[0]);
        row.artist = (params[1] as string | null) ?? null;
        row.album = (params[2] as string | null) ?? null;
        row.duration_ms = (params[3] as number | null) ?? row.duration_ms;
        row.artwork_uri = (params[4] as string | null) ?? row.artwork_uri;
        row.local_uri = (params[5] as string | null) ?? null;
        row.playback_mode = String(params[6]);
        row.updated_at = String(params[7]);
      }
      return { lastInsertRowId: 0, changes: row ? 1 : 0 };
    }

    if (source.startsWith('INSERT INTO play_history')) {
      this.history.push({
        id: String(params[0]),
        track_id: String(params[1]),
        played_at: String(params[2]),
        position_ms: (params[3] as number | null) ?? null,
      });
      return { lastInsertRowId: this.history.length, changes: 1 };
    }

    if (source.startsWith('DELETE FROM play_history')) {
      const removed = this.history.length;
      this.history = [];
      return { lastInsertRowId: 0, changes: removed };
    }

    if (source.startsWith('INSERT INTO favorites')) {
      this.favorites.push({
        track_id: String(params[0]),
        created_at: String(params[1]),
      });
      return { lastInsertRowId: this.favorites.length, changes: 1 };
    }

    if (source.startsWith('DELETE FROM favorites WHERE track_id = ?')) {
      const prevLen = this.favorites.length;
      this.favorites = this.favorites.filter((item) => item.track_id !== params[0]);
      return { lastInsertRowId: 0, changes: prevLen - this.favorites.length };
    }

    return { lastInsertRowId: 0, changes: 0 };
  }

  async getFirstAsync<T>(source: string, params: SqlBindValue[]): Promise<T | null> {
    if (source === 'PRAGMA user_version') {
      return { user_version: 2 } as T;
    }
    if (source.includes('SELECT track_id FROM favorites WHERE track_id = ?')) {
      const found = this.favorites.find((item) => item.track_id === params[0]);
      return (found ? { track_id: found.track_id } : null) as T | null;
    }
    if (source.includes('SELECT id FROM tracks WHERE provider_id = ? AND provider_content_id')) {
      const found = this.tracks.find(
        (t) => t.provider_id === params[0] && t.provider_content_id === params[1],
      );
      return (found ? { id: found.id } : null) as T | null;
    }
    if (source.includes('SELECT id FROM tracks WHERE provider_id = ? AND local_uri')) {
      const found = this.tracks.find(
        (t) => t.provider_id === params[0] && t.local_uri === params[1],
      );
      return (found ? { id: found.id } : null) as T | null;
    }
    if (source.startsWith('SELECT * FROM tracks WHERE id = ?')) {
      const found = this.tracks.find((t) => t.id === params[0]);
      return (found ?? null) as T | null;
    }
    if (source.startsWith('SELECT COUNT(*) AS count FROM')) {
      const table = source.split(' ').pop();
      if (table === 'tracks') return { count: this.tracks.length } as T;
      if (table === 'play_history') return { count: this.history.length } as T;
      if (table === 'favorites') return { count: this.favorites.length } as T;
      return { count: 0 } as T;
    }
    return null;
  }

  async getAllAsync<T>(source: string, params: SqlBindValue[]): Promise<T[]> {
    if (source.includes('WHERE title LIKE')) {
      const rawPattern = String(params[0] ?? '');
      const unescaped = rawPattern
        .replace(/^%/, '')
        .replace(/%$/, '')
        .replace(/\\([\\%_])/g, '$1')
        .toLowerCase();
      return this.tracks.filter(
        (t) =>
          t.title.toLowerCase().includes(unescaped) ||
          (t.artist ?? '').toLowerCase().includes(unescaped) ||
          (t.album ?? '').toLowerCase().includes(unescaped),
      ) as T[];
    }
    if (source.startsWith('SELECT * FROM tracks ORDER BY')) {
      return [...this.tracks].sort((a, b) => a.title.localeCompare(b.title)) as T[];
    }
    if (source.startsWith('SELECT track_id FROM favorites ORDER BY')) {
      return [...this.favorites]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((fav) => ({ track_id: fav.track_id })) as T[];
    }
    if (source.includes('INNER JOIN favorites f')) {
      return [...this.favorites]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((fav) => this.tracks.find((track) => track.id === fav.track_id))
        .filter((track): track is StoredTrack => Boolean(track)) as T[];
    }
    if (source.includes('FROM play_history h') && source.includes('h.id AS history_id')) {
      return [...this.history]
        .sort((a, b) => b.played_at.localeCompare(a.played_at))
        .map((entry) => {
          const track = this.tracks.find((t) => t.id === entry.track_id);
          return track
            ? {
                ...track,
                history_id: entry.id,
                played_at: entry.played_at,
                position_ms: entry.position_ms,
              }
            : null;
        })
        .filter((item): item is NonNullable<typeof item> => item !== null) as T[];
    }
    if (source.includes('AS artist_name, COUNT(*) AS track_count')) {
      const map = new Map<string, number>();
      for (const track of this.tracks) {
        const key = track.artist?.trim() || '';
        map.set(key, (map.get(key) ?? 0) + 1);
      }
      return Array.from(map.entries()).map(([artist_name, track_count]) => ({
        artist_name: artist_name || null,
        track_count,
      })) as T[];
    }
    if (source.includes('AS album_title')) {
      const map = new Map<string, { artist: string | null; count: number }>();
      for (const track of this.tracks) {
        const key = track.album?.trim() || '';
        const existing = map.get(key);
        map.set(key, {
          artist: existing?.artist ?? track.artist,
          count: (existing?.count ?? 0) + 1,
        });
      }
      return Array.from(map.entries()).map(([album_title, info]) => ({
        album_title: album_title || null,
        artist_name: info.artist,
        track_count: info.count,
      })) as T[];
    }
    if (source.includes('INNER JOIN')) {
      const latestByTrack = new Map<string, string>();
      for (const entry of this.history) {
        const prev = latestByTrack.get(entry.track_id);
        if (!prev || entry.played_at > prev) {
          latestByTrack.set(entry.track_id, entry.played_at);
        }
      }
      return this.tracks
        .filter((t) => latestByTrack.has(t.id))
        .sort((a, b) =>
          (latestByTrack.get(b.id) ?? '').localeCompare(latestByTrack.get(a.id) ?? ''),
        ) as T[];
    }
    if (source.startsWith('SELECT title FROM tracks')) {
      return this.tracks.map((t) => ({ title: t.title })) as T[];
    }
    return [];
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    await task();
  }
}

describe('trackRepository', () => {
  it('upserts tracks stably, preserves IDs on rescan, and updates metadata/duration', async () => {
    const db = new InMemoryTrackDb();

    const firstSave = await upsertTracks(
      db,
      [
        {
          providerId: 'local_mediastore',
          providerContentId: 'content://media/external/audio/101',
          title: 'Initial Title',
          artist: 'Artist A',
          album: 'Album A',
          durationMs: null,
          artworkUri: null,
          localUri: 'content://media/external/audio/101',
          playbackMode: 'local_file',
        },
        {
          providerId: 'local_file',
          providerContentId: 'demo.mp3',
          title: 'Demo Song',
          artist: null,
          album: null,
          durationMs: 120_000,
          artworkUri: null,
          localUri: 'file:///docs/imported-audio/demo.mp3',
          playbackMode: 'local_file',
        },
      ],
      '2026-11-28T12:00:00Z',
    );

    expect(firstSave).toHaveLength(2);
    const originalId = firstSave[0]!.id;

    await updateTrackDurationIfMissing(db, originalId, 185_000, '2026-11-28T12:01:00Z');
    await recordPlayHistory(db, originalId, 0, '2026-11-28T12:02:00Z');

    const rescan = await upsertTracks(
      db,
      [
        {
          providerId: 'local_mediastore',
          providerContentId: 'content://media/external/audio/101',
          title: 'Updated Title',
          artist: 'Artist A',
          album: 'Album A',
          durationMs: null,
          artworkUri: null,
          localUri: 'content://media/external/audio/101',
          playbackMode: 'local_file',
        },
      ],
      '2026-11-28T12:05:00Z',
    );

    expect(rescan[0]?.id).toBe(originalId);
    expect(rescan[0]?.title).toBe('Updated Title');
    expect(rescan[0]?.durationMs).toBe(185_000);

    const all = await getAllTracks(db);
    expect(all.map((t) => t.title)).toEqual(['Demo Song', 'Updated Title']);

    const matches = await searchTracks(db, 'updated');
    expect(matches).toHaveLength(1);
    expect(matches[0]?.id).toBe(originalId);

    const artists = await getArtistsSummary(db, 'Bilinmeyen Sanatçı');
    expect(artists).toEqual([
      { name: 'Artist A', trackCount: 1 },
      { name: 'Bilinmeyen Sanatçı', trackCount: 1 },
    ]);

    const albums = await getAlbumsSummary(db, 'Bilinmeyen Albüm');
    expect(albums).toHaveLength(2);

    const recent = await getRecentTracks(db, 5);
    expect(recent).toHaveLength(1);
    expect(recent[0]?.id).toBe(originalId);

    const inspection = await getDatabaseInspection(db, 'omnimusic-test.db');
    expect(inspection.schemaVersion).toBe(2);
    expect(inspection.tableCounts.find((c) => c.table === 'tracks')?.count).toBe(2);
    expect(inspection.tableCounts.find((c) => c.table === 'play_history')?.count).toBe(1);
  });

  it('toggles favorites, reads and clears play history, and sorts tracks across modes', async () => {
    const db = new InMemoryTrackDb();
    const firstBatch = await upsertTracks(
      db,
      [
        {
          providerId: 'local_file',
          providerContentId: 'zeta.mp3',
          title: 'Şarkı Zeta',
          artist: null,
          album: null,
          durationMs: 300_000,
          artworkUri: null,
          localUri: 'file:///zeta.mp3',
          playbackMode: 'local_file',
        },
      ],
      '2026-11-29T09:00:00Z',
    );
    const secondBatch = await upsertTracks(
      db,
      [
        {
          providerId: 'local_file',
          providerContentId: 'alpha.mp3',
          title: 'Çiçek 100%',
          artist: 'Beta Artist',
          album: 'Album B',
          durationMs: 90_000,
          artworkUri: null,
          localUri: 'file:///alpha.mp3',
          playbackMode: 'local_file',
        },
      ],
      '2026-11-29T10:00:00Z',
    );
    const zeta = firstBatch[0]!;
    const alpha = secondBatch[0]!;

    expect(await toggleFavoriteTrack(db, alpha.id, '2026-11-29T09:05:00Z')).toBe(true);
    expect(await toggleFavoriteTrack(db, zeta.id, '2026-11-29T09:06:00Z')).toBe(true);
    expect(await getFavoriteTrackIds(db)).toEqual([zeta.id, alpha.id]);
    expect((await getFavoriteTracks(db)).map((t) => t.id)).toEqual([zeta.id, alpha.id]);

    expect(await toggleFavoriteTrack(db, zeta.id)).toBe(false);
    expect(await getFavoriteTrackIds(db)).toEqual([alpha.id]);

    await recordPlayHistory(db, alpha.id, 12_000, '2026-11-29T09:10:00Z');
    await recordPlayHistory(db, zeta.id, 25_000, '2026-11-29T09:15:00Z');
    const historyItems = await getPlayHistoryItems(db, 10);
    expect(historyItems).toHaveLength(2);
    expect(historyItems[0]?.track.id).toBe(zeta.id);
    expect(historyItems[0]?.positionMs).toBe(25_000);

    await clearPlayHistory(db);
    expect(await getPlayHistoryItems(db, 10)).toEqual([]);

    expect(await searchTracks(db, '100%')).toEqual([alpha]);

    expect(sortTracks([zeta, alpha], 'title_asc').map((t) => t.title)).toEqual([
      'Çiçek 100%',
      'Şarkı Zeta',
    ]);
    expect(sortTracks([zeta, alpha], 'artist_asc').map((t) => t.title)).toEqual([
      'Çiçek 100%',
      'Şarkı Zeta',
    ]);
    expect(sortTracks([zeta, alpha], 'recent_added').map((t) => t.title)).toEqual([
      'Çiçek 100%',
      'Şarkı Zeta',
    ]);
    expect(sortTracks([alpha, zeta], 'duration_desc').map((t) => t.title)).toEqual([
      'Şarkı Zeta',
      'Çiçek 100%',
    ]);
  });
});
