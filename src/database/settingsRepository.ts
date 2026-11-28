import type { SqlExecutor } from '@/database/migrations';

interface SettingRow {
  readonly value: string;
}

export async function getSetting(db: SqlExecutor, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<SettingRow>(
    'SELECT value FROM app_settings WHERE key = ? LIMIT 1',
    [key],
  );
  return row?.value ?? null;
}

export async function setSetting(db: SqlExecutor, key: string, value: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO app_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
}

export async function deleteSetting(db: SqlExecutor, key: string): Promise<void> {
  await db.runAsync('DELETE FROM app_settings WHERE key = ?', [key]);
}
