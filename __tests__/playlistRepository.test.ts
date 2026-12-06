import type { SqlBindValue, SqlExecutor, SqlRunResult } from '@/database/migrations';
import {
  addTrackToPlaylist,
  createPlaylist,
  deletePlaylist,
  getAllPlaylists,
  getPlaylistTracks,
  moveTrackInPlaylist,
  removeTrackFromPlaylist,
  updatePlaylistMetadata,
} from '@/database/playlistRepository';
import { upsertTracks } from '@/database/trackRepository';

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

interface StoredPlaylist {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

interface StoredPlaylistTrack {
  playlist_id: string;
  track_id: string;
  position: number;
}

class InMemoryPlaylistDb implements SqlExecutor {
  tracks: StoredTrack[] = [];
  playlists: StoredPlaylist[] = [];
  playlistTracks: StoredPlaylistTrack[] = [];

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
    if (source.startsWith('INSERT INTO playlists')) {
      this.playlists.push({
        id: String(params[0]),
        name: String(params[1]),
        description: (params[2] as string | null) ?? null,
        created_at: String(params[3]),
        updated_at: String(params[4]),
      });
      return { lastInsertRowId: this.playlists.length, changes: 1 };
    }
    if (source.startsWith('UPDATE playlists') && source.includes('SET name = ?')) {
      const target = this.playlists.find((item) => item.id === params[3]);
      if (target) {
        target.name = String(params[0]);
        target.description = (params[1] as string | null) ?? null;
        target.updated_at = String(params[2]);
      }
      return { lastInsertRowId: 0, changes: target ? 1 : 0 };
    }
    if (source.startsWith('UPDATE playlists SET updated_at = ?')) {
      const target = this.playlists.find((item) => item.id === params[1]);
      if (target) {
        target.updated_at = String(params[0]);
      }
      return { lastInsertRowId: 0, changes: target ? 1 : 0 };
    }
    if (source.startsWith('DELETE FROM playlists WHERE id = ?')) {
      const id = String(params[0]);
      this.playlists = this.playlists.filter((item) => item.id !== id);
      this.playlistTracks = this.playlistTracks.filter((item) => item.playlist_id !== id);
      return { lastInsertRowId: 0, changes: 1 };
    }
    if (source.startsWith('INSERT INTO playlist_tracks')) {
      this.playlistTracks.push({
        playlist_id: String(params[0]),
        track_id: String(params[1]),
        position: Number(params[2]),
      });
      return { lastInsertRowId: this.playlistTracks.length, changes: 1 };
    }
    if (source.startsWith('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?')) {
      this.playlistTracks = this.playlistTracks.filter(
        (item) => !(item.playlist_id === params[0] && item.track_id === params[1]),
      );
      return { lastInsertRowId: 0, changes: 1 };
    }
    if (source.startsWith('UPDATE playlist_tracks SET position = ?')) {
      const item = this.playlistTracks.find(
        (entry) => entry.playlist_id === params[1] && entry.track_id === params[2],
      );
      if (item) {
        item.position = Number(params[0]);
      }
      return { lastInsertRowId: 0, changes: item ? 1 : 0 };
    }
    return { lastInsertRowId: 0, changes: 0 };
  }

  async getFirstAsync<T>(source: string, params: SqlBindValue[]): Promise<T | null> {
    if (source.startsWith('SELECT * FROM tracks WHERE id = ?')) {
      return (this.tracks.find((item) => item.id === params[0]) ?? null) as T | null;
    }
    if (
      source.includes('SELECT track_id FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?')
    ) {
      const found = this.playlistTracks.find(
        (item) => item.playlist_id === params[0] && item.track_id === params[1],
      );
      return (found ? { track_id: found.track_id } : null) as T | null;
    }
    if (source.includes('SELECT MAX(position) AS max_pos FROM playlist_tracks')) {
      const matching = this.playlistTracks.filter((item) => item.playlist_id === params[0]);
      const maxPos =
        matching.length > 0 ? Math.max(...matching.map((item) => item.position)) : null;
      return { max_pos: maxPos } as T;
    }
    return null;
  }

  async getAllAsync<T>(source: string, params: SqlBindValue[]): Promise<T[]> {
    if (source.includes('FROM playlists p')) {
      return [...this.playlists]
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.name.localeCompare(b.name))
        .map((playlist) => ({
          ...playlist,
          track_count: this.playlistTracks.filter((pt) => pt.playlist_id === playlist.id).length,
        })) as T[];
    }
    if (source.includes('FROM playlist_tracks pt') && source.includes('INNER JOIN tracks t')) {
      return this.playlistTracks
        .filter((pt) => pt.playlist_id === params[0])
        .sort((a, b) => a.position - b.position)
        .map((pt) => this.tracks.find((track) => track.id === pt.track_id))
        .filter((track): track is StoredTrack => Boolean(track)) as T[];
    }
    if (
      source.startsWith(
        'SELECT track_id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position',
      )
    ) {
      return this.playlistTracks
        .filter((pt) => pt.playlist_id === params[0])
        .sort((a, b) => a.position - b.position)
        .map((pt) => ({ track_id: pt.track_id })) as T[];
    }
    return [];
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    await task();
  }
}

describe('playlistRepository', () => {
  it('supports CRUD, deduplicated track additions, reordering, and position cleanup on removal', async () => {
    const db = new InMemoryPlaylistDb();
    const savedTracks = await upsertTracks(
      db,
      [
        {
          providerId: 'local_file',
          providerContentId: 'one.mp3',
          title: 'Track One',
          artist: 'Artist A',
          album: 'Album A',
          durationMs: 120_000,
          artworkUri: null,
          localUri: 'file:///one.mp3',
          playbackMode: 'local_file',
        },
        {
          providerId: 'local_file',
          providerContentId: 'two.mp3',
          title: 'Track Two',
          artist: 'Artist B',
          album: 'Album B',
          durationMs: 180_000,
          artworkUri: null,
          localUri: 'file:///two.mp3',
          playbackMode: 'local_file',
        },
        {
          providerId: 'local_file',
          providerContentId: 'three.mp3',
          title: 'Track Three',
          artist: 'Artist C',
          album: 'Album C',
          durationMs: 240_000,
          artworkUri: null,
          localUri: 'file:///three.mp3',
          playbackMode: 'local_file',
        },
      ],
      '2026-11-29T10:00:00Z',
    );

    await expect(createPlaylist(db, '   ')).rejects.toThrow('Playlist name cannot be empty.');

    const playlist = await createPlaylist(
      db,
      'Yolculuk',
      'Uzun yol listesi',
      '2026-11-29T10:05:00Z',
    );
    expect(playlist.name).toBe('Yolculuk');
    expect(playlist.description).toBe('Uzun yol listesi');

    expect(
      await addTrackToPlaylist(db, playlist.id, savedTracks[0]!.id, '2026-11-29T10:06:00Z'),
    ).toBe(true);
    expect(
      await addTrackToPlaylist(db, playlist.id, savedTracks[0]!.id, '2026-11-29T10:07:00Z'),
    ).toBe(false);
    expect(
      await addTrackToPlaylist(db, playlist.id, savedTracks[1]!.id, '2026-11-29T10:08:00Z'),
    ).toBe(true);
    expect(
      await addTrackToPlaylist(db, playlist.id, savedTracks[2]!.id, '2026-11-29T10:09:00Z'),
    ).toBe(true);

    const orderedBefore = await getPlaylistTracks(db, playlist.id);
    expect(orderedBefore.map((t) => t.title)).toEqual(['Track One', 'Track Two', 'Track Three']);

    await moveTrackInPlaylist(db, playlist.id, 2, 0, '2026-11-29T10:10:00Z');
    const orderedAfterMove = await getPlaylistTracks(db, playlist.id);
    expect(orderedAfterMove.map((t) => t.title)).toEqual(['Track Three', 'Track One', 'Track Two']);

    await removeTrackFromPlaylist(db, playlist.id, savedTracks[0]!.id, '2026-11-29T10:11:00Z');
    const orderedAfterRemove = await getPlaylistTracks(db, playlist.id);
    expect(orderedAfterRemove.map((t) => t.title)).toEqual(['Track Three', 'Track Two']);
    expect(
      db.playlistTracks
        .filter((pt) => pt.playlist_id === playlist.id)
        .sort((a, b) => a.position - b.position)
        .map((pt) => pt.position),
    ).toEqual([0, 1]);

    await updatePlaylistMetadata(db, playlist.id, 'Gece Yolculuğu', null, '2026-11-29T10:12:00Z');
    const summaries = await getAllPlaylists(db);
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      name: 'Gece Yolculuğu',
      description: null,
      trackCount: 2,
    });

    await deletePlaylist(db, playlist.id);
    expect(await getAllPlaylists(db)).toEqual([]);
    expect(db.playlistTracks).toEqual([]);
  });
});
