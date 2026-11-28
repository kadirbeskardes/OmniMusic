import * as SQLite from 'expo-sqlite';

import { appEnvironmentConfig } from '@env/app-config';
import { migrateDatabase, type SqlExecutor } from '@/database/migrations';

let openDatabasePromise: Promise<SQLite.SQLiteDatabase> | null = null;
let operationQueue: Promise<void> = Promise.resolve();

async function initializeDatabase(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(appEnvironmentConfig.databaseName);
  try {
    await db.execAsync('PRAGMA journal_mode = WAL;');
    await migrateDatabase(db);
    return db;
  } catch (error) {
    openDatabasePromise = null;
    try {
      await db.closeAsync();
    } catch {
      // Ignore cleanup close failures after a migration error.
    }
    throw error;
  }
}

export async function getDatabase(): Promise<SqlExecutor> {
  if (!openDatabasePromise) {
    openDatabasePromise = initializeDatabase();
  }
  return openDatabasePromise;
}

/**
 * Serializes database operations so transactions never overlap across async callers.
 */
export async function runWithDatabase<T>(task: (db: SqlExecutor) => Promise<T>): Promise<T> {
  let releaseQueue: (() => void) | undefined;
  const currentTurn = operationQueue;
  operationQueue = new Promise<void>((resolve) => {
    releaseQueue = resolve;
  });

  await currentTurn;
  try {
    const db = await getDatabase();
    return await task(db);
  } finally {
    releaseQueue?.();
  }
}

export async function closeDatabase(): Promise<void> {
  const pending = openDatabasePromise;
  openDatabasePromise = null;
  if (!pending) {
    return;
  }
  const db = await pending;
  await db.closeAsync();
}
