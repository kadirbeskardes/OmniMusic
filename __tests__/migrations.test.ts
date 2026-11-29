import {
  CURRENT_SCHEMA_VERSION,
  DatabaseMigrationError,
  migrateDatabase,
  type SqlBindValue,
  type SqlExecutor,
  type SqlRunResult,
} from '@/database/migrations';

interface FakeMigrationDbOptions {
  readonly initialUserVersion?: number;
  readonly failOnV1Sql?: boolean;
  readonly failOnV2Sql?: boolean;
}

class FakeMigrationDb implements SqlExecutor {
  userVersion: number;
  foreignKeysEnabled = false;
  executedSql: string[] = [];
  transactionCount = 0;
  rolledBack = false;
  preservedTracks: string[] = [];
  private readonly failOnV1Sql: boolean;
  private readonly failOnV2Sql: boolean;

  constructor(options: FakeMigrationDbOptions = {}) {
    this.userVersion = options.initialUserVersion ?? 0;
    this.failOnV1Sql = options.failOnV1Sql ?? false;
    this.failOnV2Sql = options.failOnV2Sql ?? false;
  }

  async execAsync(source: string): Promise<void> {
    if (source.includes('PRAGMA foreign_keys = ON')) {
      this.foreignKeysEnabled = true;
    }
    if (this.failOnV1Sql && source.includes('CREATE TABLE')) {
      throw new Error('Disk full during DDL');
    }
    if (this.failOnV2Sql && source.includes('idx_playlist_tracks_order')) {
      throw new Error('Index build failed in v2');
    }
    const versionMatch = source.match(/PRAGMA user_version\s*=\s*(\d+)/);
    if (versionMatch?.[1]) {
      this.userVersion = Number(versionMatch[1]);
    }
    this.executedSql.push(source);
  }

  async runAsync(_source: string, _params: SqlBindValue[]): Promise<SqlRunResult> {
    return { lastInsertRowId: 0, changes: 0 };
  }

  async getFirstAsync<T>(source: string, _params: SqlBindValue[]): Promise<T | null> {
    if (source.trim() === 'PRAGMA user_version') {
      return { user_version: this.userVersion } as T;
    }
    return null;
  }

  async getAllAsync<T>(_source: string, _params: SqlBindValue[]): Promise<T[]> {
    return [];
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    this.transactionCount += 1;
    const savedVersion = this.userVersion;
    try {
      await task();
    } catch (error) {
      this.userVersion = savedVersion;
      this.rolledBack = true;
      throw error;
    }
  }
}

describe('migrateDatabase', () => {
  it('migrates schema from version 0 to CURRENT_SCHEMA_VERSION with all tables', async () => {
    const db = new FakeMigrationDb({ initialUserVersion: 0 });

    const finalVersion = await migrateDatabase(db);

    expect(finalVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(db.foreignKeysEnabled).toBe(true);
    expect(db.transactionCount).toBe(1);
    expect(db.userVersion).toBe(CURRENT_SCHEMA_VERSION);

    const ddl = db.executedSql.join('\n');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS tracks');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS playlists');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS playlist_tracks');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS favorites');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS play_history');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS app_settings');
    expect(ddl).toContain('idx_tracks_provider_content');
    expect(ddl).toContain('idx_favorites_created_at');
    expect(ddl).toContain('idx_playlist_tracks_order');
  });

  it('upgrades database from v1 to v2 preserving user data without re-running v1 DDL', async () => {
    const db = new FakeMigrationDb({ initialUserVersion: 1 });
    db.preservedTracks.push('trk_existing_1');

    const finalVersion = await migrateDatabase(db);

    expect(finalVersion).toBe(2);
    expect(db.userVersion).toBe(2);
    expect(db.transactionCount).toBe(1);
    expect(db.preservedTracks).toEqual(['trk_existing_1']);

    const ddl = db.executedSql.join('\n');
    expect(ddl).not.toContain('CREATE TABLE IF NOT EXISTS tracks');
    expect(ddl).toContain('idx_favorites_created_at');
    expect(ddl).toContain('idx_playlist_tracks_order');
  });

  it('rolls back v1 -> v2 upgrade cleanly on index creation failure', async () => {
    const db = new FakeMigrationDb({ initialUserVersion: 1, failOnV2Sql: true });
    db.preservedTracks.push('trk_existing_1');

    await expect(migrateDatabase(db)).rejects.toMatchObject({
      name: 'DatabaseMigrationError',
      code: 'MIGRATION_FAILED',
    });
    expect(db.rolledBack).toBe(true);
    expect(db.userVersion).toBe(1);
    expect(db.preservedTracks).toEqual(['trk_existing_1']);
  });

  it('is idempotent when already at CURRENT_SCHEMA_VERSION', async () => {
    const db = new FakeMigrationDb({ initialUserVersion: CURRENT_SCHEMA_VERSION });

    const finalVersion = await migrateDatabase(db);

    expect(finalVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(db.transactionCount).toBe(0);
  });

  it('throws UNSUPPORTED_SCHEMA_VERSION without modifying a newer database', async () => {
    const db = new FakeMigrationDb({ initialUserVersion: CURRENT_SCHEMA_VERSION + 2 });

    await expect(migrateDatabase(db)).rejects.toMatchObject({
      name: 'DatabaseMigrationError',
      code: 'UNSUPPORTED_SCHEMA_VERSION',
    });
    expect(db.transactionCount).toBe(0);
    expect(db.userVersion).toBe(CURRENT_SCHEMA_VERSION + 2);
  });

  it('rolls back and throws MIGRATION_FAILED without altering version on DDL failure', async () => {
    const db = new FakeMigrationDb({ initialUserVersion: 0, failOnV1Sql: true });

    let caught: unknown;
    try {
      await migrateDatabase(db);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(DatabaseMigrationError);
    expect((caught as DatabaseMigrationError).code).toBe('MIGRATION_FAILED');
    expect(db.rolledBack).toBe(true);
    expect(db.userVersion).toBe(0);
  });
});
