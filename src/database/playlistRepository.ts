import type { SqlExecutor } from '@/database/migrations';
import { createStableId, mapTrackRow, type TrackRow } from '@/database/trackRepository';
import type { PlaylistSummary, Track } from '@/types/music';

interface PlaylistRow {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly track_count: number;
  readonly created_at: string;
  readonly updated_at: string;
}

interface PlaylistTrackIdRow {
  readonly track_id: string;
}

interface MaxPositionRow {
  readonly max_pos: number | null;
}

function mapPlaylistRow(row: PlaylistRow): PlaylistSummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    trackCount: row.track_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getAllPlaylists(db: SqlExecutor): Promise<PlaylistSummary[]> {
  const rows = await db.getAllAsync<PlaylistRow>(
    `SELECT p.id,
            p.name,
            p.description,
            COUNT(pt.track_id) AS track_count,
            p.created_at,
            p.updated_at
     FROM playlists p
     LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
     GROUP BY p.id
     ORDER BY p.updated_at DESC, p.name COLLATE NOCASE ASC`,
    [],
  );
  return rows.map(mapPlaylistRow);
}

export async function createPlaylist(
  db: SqlExecutor,
  name: string,
  description: string | null = null,
  nowIso: string = new Date().toISOString(),
): Promise<PlaylistSummary> {
  const trimmedName = name.trim();
  if (!trimmedName) {
    throw new Error('Playlist name cannot be empty.');
  }
  const cleanDescription = description?.trim() || null;
  const randomSuffix = Math.floor(Math.random() * 1_000_000)
    .toString(36)
    .padStart(4, '0');
  const id = createStableId('pl', `${trimmedName}:${nowIso}:${randomSuffix}`);

  await db.runAsync(
    `INSERT INTO playlists (id, name, description, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [id, trimmedName, cleanDescription, nowIso, nowIso],
  );

  return {
    id,
    name: trimmedName,
    description: cleanDescription,
    trackCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function updatePlaylistMetadata(
  db: SqlExecutor,
  playlistId: string,
  name: string,
  description: string | null = null,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const trimmedName = name.trim();
  if (!trimmedName) {
    throw new Error('Playlist name cannot be empty.');
  }
  const cleanDescription = description?.trim() || null;
  await db.runAsync(
    `UPDATE playlists
     SET name = ?, description = ?, updated_at = ?
     WHERE id = ?`,
    [trimmedName, cleanDescription, nowIso, playlistId],
  );
}

export async function deletePlaylist(db: SqlExecutor, playlistId: string): Promise<void> {
  await db.runAsync('DELETE FROM playlists WHERE id = ?', [playlistId]);
}

export async function getPlaylistTracks(db: SqlExecutor, playlistId: string): Promise<Track[]> {
  const rows = await db.getAllAsync<TrackRow>(
    `SELECT t.*
     FROM playlist_tracks pt
     INNER JOIN tracks t ON t.id = pt.track_id
     WHERE pt.playlist_id = ?
     ORDER BY pt.position ASC`,
    [playlistId],
  );
  return rows.map(mapTrackRow);
}

export async function addTrackToPlaylist(
  db: SqlExecutor,
  playlistId: string,
  trackId: string,
  nowIso: string = new Date().toISOString(),
): Promise<boolean> {
  let added = false;

  await db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync<PlaylistTrackIdRow>(
      'SELECT track_id FROM playlist_tracks WHERE playlist_id = ? AND track_id = ? LIMIT 1',
      [playlistId, trackId],
    );
    if (existing) {
      return;
    }

    const posRow = await db.getFirstAsync<MaxPositionRow>(
      'SELECT MAX(position) AS max_pos FROM playlist_tracks WHERE playlist_id = ?',
      [playlistId],
    );
    const nextPosition = (posRow?.max_pos ?? -1) + 1;

    await db.runAsync(
      `INSERT INTO playlist_tracks (playlist_id, track_id, position)
       VALUES (?, ?, ?)`,
      [playlistId, trackId, nextPosition],
    );
    await db.runAsync('UPDATE playlists SET updated_at = ? WHERE id = ?', [nowIso, playlistId]);
    added = true;
  });

  return added;
}

export async function removeTrackFromPlaylist(
  db: SqlExecutor,
  playlistId: string,
  trackId: string,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?', [
      playlistId,
      trackId,
    ]);

    const remaining = await db.getAllAsync<PlaylistTrackIdRow>(
      'SELECT track_id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC',
      [playlistId],
    );
    for (let i = 0; i < remaining.length; i += 1) {
      const row = remaining[i];
      if (row) {
        await db.runAsync(
          'UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND track_id = ?',
          [i, playlistId, row.track_id],
        );
      }
    }

    await db.runAsync('UPDATE playlists SET updated_at = ? WHERE id = ?', [nowIso, playlistId]);
  });
}

export async function moveTrackInPlaylist(
  db: SqlExecutor,
  playlistId: string,
  fromIndex: number,
  toIndex: number,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) {
    return;
  }

  await db.withTransactionAsync(async () => {
    const rows = await db.getAllAsync<PlaylistTrackIdRow>(
      'SELECT track_id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC',
      [playlistId],
    );
    if (fromIndex >= rows.length || toIndex >= rows.length) {
      return;
    }

    const orderedIds = rows.map((row) => row.track_id);
    const [movedId] = orderedIds.splice(fromIndex, 1);
    if (!movedId) {
      return;
    }
    orderedIds.splice(toIndex, 0, movedId);

    for (let i = 0; i < orderedIds.length; i += 1) {
      const id = orderedIds[i];
      if (id) {
        await db.runAsync(
          'UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND track_id = ?',
          [i, playlistId, id],
        );
      }
    }

    await db.runAsync('UPDATE playlists SET updated_at = ? WHERE id = ?', [nowIso, playlistId]);
  });
}

export async function duplicatePlaylist(
  db: SqlExecutor,
  sourcePlaylistId: string,
  newName: string,
  nowIso: string = new Date().toISOString(),
): Promise<PlaylistSummary | null> {
  const trimmedName = newName.trim();
  if (!trimmedName) {
    throw new Error('Playlist name cannot be empty.');
  }

  const source = await db.getFirstAsync<{ readonly description: string | null }>(
    'SELECT description FROM playlists WHERE id = ? LIMIT 1',
    [sourcePlaylistId],
  );
  if (!source) {
    return null;
  }

  const trackRows = await db.getAllAsync<PlaylistTrackIdRow>(
    'SELECT track_id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC',
    [sourcePlaylistId],
  );

  const randomSuffix = Math.floor(Math.random() * 1_000_000)
    .toString(36)
    .padStart(4, '0');
  const newId = createStableId('pl', `${trimmedName}:${nowIso}:${randomSuffix}`);

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO playlists (id, name, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      [newId, trimmedName, source.description, nowIso, nowIso],
    );

    for (let i = 0; i < trackRows.length; i += 1) {
      const row = trackRows[i];
      if (row) {
        await db.runAsync(
          `INSERT INTO playlist_tracks (playlist_id, track_id, position)
           VALUES (?, ?, ?)`,
          [newId, row.track_id, i],
        );
      }
    }
  });

  return {
    id: newId,
    name: trimmedName,
    description: source.description,
    trackCount: trackRows.length,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
