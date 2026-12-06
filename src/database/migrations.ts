export type SqlBindPrimitive = string | number | null | boolean;
export type SqlBindValue = SqlBindPrimitive | Uint8Array | ArrayBuffer;

export interface SqlRunResult {
  readonly lastInsertRowId: number;
  readonly changes: number;
}

export interface SqlExecutor {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: SqlBindValue[]): Promise<SqlRunResult>;
  getFirstAsync<T>(source: string, params: SqlBindValue[]): Promise<T | null>;
  getAllAsync<T>(source: string, params: SqlBindValue[]): Promise<T[]>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

export const CURRENT_SCHEMA_VERSION = 2;

export type DatabaseMigrationErrorCode = 'UNSUPPORTED_SCHEMA_VERSION' | 'MIGRATION_FAILED';

/**
 * Typed migration error that preserves user data instead of resetting the database.
 */
export class DatabaseMigrationError extends Error {
  readonly code: DatabaseMigrationErrorCode;
  readonly currentVersion: number;
  readonly targetVersion: number;

  constructor(
    code: DatabaseMigrationErrorCode,
    message: string,
    currentVersion: number,
    targetVersion: number,
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = 'DatabaseMigrationError';
    this.code = code;
    this.currentVersion = currentVersion;
    this.targetVersion = targetVersion;
  }
}

const MIGRATION_V1_SQL = `
  CREATE TABLE IF NOT EXISTS tracks (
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

  CREATE TABLE IF NOT EXISTS playlists (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    description TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS playlist_tracks (
    playlist_id TEXT NOT NULL,
    track_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, track_id),
    FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
    FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS favorites (
    track_id TEXT PRIMARY KEY NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS play_history (
    id TEXT PRIMARY KEY NOT NULL,
    track_id TEXT NOT NULL,
    played_at TEXT NOT NULL,
    position_ms INTEGER NULL,
    FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_tracks_provider_content
    ON tracks(provider_id, provider_content_id)
    WHERE provider_content_id IS NOT NULL;

  CREATE INDEX IF NOT EXISTS idx_tracks_title
    ON tracks(title COLLATE NOCASE);

  CREATE INDEX IF NOT EXISTS idx_tracks_artist
    ON tracks(artist COLLATE NOCASE);

  CREATE INDEX IF NOT EXISTS idx_tracks_album
    ON tracks(album COLLATE NOCASE);

  CREATE INDEX IF NOT EXISTS idx_play_history_played_at
    ON play_history(played_at DESC);
`;

const MIGRATION_V2_SQL = `
  CREATE INDEX IF NOT EXISTS idx_favorites_created_at
    ON favorites(created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_playlist_tracks_order
    ON playlist_tracks(playlist_id, position ASC);
`;

interface UserVersionRow {
  readonly user_version: number;
}

/**
 * Applies versioned schema migrations without ever discarding existing user tables.
 */
export async function migrateDatabase(db: SqlExecutor): Promise<number> {
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const versionRow = await db.getFirstAsync<UserVersionRow>('PRAGMA user_version', []);
  const currentVersion = versionRow?.user_version ?? 0;

  if (currentVersion > CURRENT_SCHEMA_VERSION) {
    const message =
      `Database schema version ${currentVersion} exceeds ` +
      `supported version ${CURRENT_SCHEMA_VERSION}.`;
    throw new DatabaseMigrationError(
      'UNSUPPORTED_SCHEMA_VERSION',
      message,
      currentVersion,
      CURRENT_SCHEMA_VERSION,
    );
  }

  if (currentVersion === CURRENT_SCHEMA_VERSION) {
    return currentVersion;
  }

  try {
    await db.withTransactionAsync(async () => {
      if (currentVersion < 1) {
        await db.execAsync(MIGRATION_V1_SQL);
      }
      if (currentVersion < 2) {
        await db.execAsync(MIGRATION_V2_SQL);
      }
      await db.execAsync(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION};`);
    });
    return CURRENT_SCHEMA_VERSION;
  } catch (error) {
    if (error instanceof DatabaseMigrationError) {
      throw error;
    }
    throw new DatabaseMigrationError(
      'MIGRATION_FAILED',
      'Database schema migration failed; existing data was left untouched.',
      currentVersion,
      CURRENT_SCHEMA_VERSION,
      error,
    );
  }
}
