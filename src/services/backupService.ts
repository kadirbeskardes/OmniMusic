import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';

import {
  addTrackToPlaylist,
  createPlaylist,
  getAllPlaylists,
  getPlaylistTracks,
} from '@/database/playlistRepository';
import { getSetting, setSetting } from '@/database/settingsRepository';
import {
  getAllTracks,
  getFavoriteTrackIds,
  toggleFavoriteTrack,
  upsertTracks,
} from '@/database/trackRepository';
import { type SqlExecutor } from '@/database/migrations';
import { resolveTrackCanonicalSourceUrl } from '@/providers/catalogTrackMapper';
import { parseAndValidateHttpsUrl } from '@/providers/urlSecurity';
import { validateLocalSourceUri } from '@/services/converter/localConversionService';
import type {
  BackupExportResult,
  BackupImportResult,
  LocalProviderId,
  PlaybackMode,
  PlaybackRate,
  RemoteCatalogProviderId,
  RepeatMode,
  Track,
  TrackSortOrder,
  UpsertTrackInput,
} from '@/types/music';

export const BACKUP_SCHEMA_VERSION = 1;
export const MAX_BACKUP_JSON_BYTES = 5 * 1024 * 1024;
export const MAX_BACKUP_TRACKS = 10_000;
export const MAX_BACKUP_PLAYLISTS = 500;
const BACKUP_DIR_NAME = 'backups';
const EXPORTS_DIR_NAME = 'exports';

const PROTOTYPE_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const VALID_LOCAL_PROVIDERS: ReadonlySet<LocalProviderId> = new Set([
  'local_mediastore',
  'local_file',
]);

const VALID_REMOTE_PROVIDERS: ReadonlySet<RemoteCatalogProviderId> = new Set([
  'youtube_official',
  'soundcloud_official',
  'dailymotion_official',
  'oembed_catalog',
  'audius_official',
  'internet_archive',
  'rss_audio_feed',
]);

const SENSITIVE_QUERY_TOKENS = [
  'token',
  'key',
  'sig',
  'auth',
  'pass',
  'secret',
  'cookie',
  'session',
  'credential',
  'expires',
  'exp',
  'x-amz-',
  'x-goog-',
] as const;

export interface BackupTrackEntry {
  readonly id: string;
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

export interface BackupPlaylistEntry {
  readonly name: string;
  readonly description: string | null;
  readonly trackIds: readonly string[];
}

export interface BackupPreferences {
  readonly sortOrder?: TrackSortOrder;
  readonly repeatMode?: RepeatMode;
  readonly shuffleEnabled?: boolean;
  readonly playbackRate?: PlaybackRate;
}

export interface OmniMusicBackupPayload {
  readonly schemaVersion: number;
  readonly exportedAt: string;
  readonly tracks: readonly BackupTrackEntry[];
  readonly favorites: readonly string[];
  readonly playlists: readonly BackupPlaylistEntry[];
  readonly preferences: BackupPreferences;
}

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function containsPrototypePollutionKey(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsPrototypePollutionKey(item, depth + 1));
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (PROTOTYPE_POLLUTION_KEYS.has(key)) {
      return true;
    }
    if (containsPrototypePollutionKey(record[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

function sanitizeBackupText(raw: unknown, maxLength: number): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
  return cleaned.length > 0 ? cleaned : null;
}

function validateSafeArtworkUri(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith('https://')) {
    try {
      return parseAndValidateHttpsUrl(trimmed).toString();
    } catch {
      return null;
    }
  }
  if (trimmed.startsWith('file://')) {
    return validateLocalSourceUri(trimmed);
  }
  return null;
}

function hasSensitiveParams(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    for (const key of parsed.searchParams.keys()) {
      const lower = key.toLowerCase();
      if (SENSITIVE_QUERY_TOKENS.some((token) => lower.includes(token))) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

function validateBackupTrackEntry(raw: unknown): BackupTrackEntry | null {
  if (!isPlainRecord(raw)) {
    return null;
  }

  const id = sanitizeBackupText(raw.id, 96);
  const title = sanitizeBackupText(raw.title, 240);
  const rawProvider = typeof raw.providerId === 'string' ? raw.providerId.trim() : '';
  const rawMode = typeof raw.playbackMode === 'string' ? raw.playbackMode.trim() : '';

  if (!id || !title) {
    return null;
  }

  const isLocalProvider = VALID_LOCAL_PROVIDERS.has(rawProvider as LocalProviderId);
  const isRemoteProvider = VALID_REMOTE_PROVIDERS.has(rawProvider as RemoteCatalogProviderId);
  if (!isLocalProvider && !isRemoteProvider) {
    return null;
  }

  const providerId = rawProvider as LocalProviderId | RemoteCatalogProviderId;
  const providerContentId = sanitizeBackupText(raw.providerContentId, 512);
  const artist = sanitizeBackupText(raw.artist, 200);
  const album = sanitizeBackupText(raw.album, 200);
  const durationMs =
    typeof raw.durationMs === 'number' && Number.isFinite(raw.durationMs) && raw.durationMs > 0
      ? Math.round(raw.durationMs)
      : null;
  const artworkUri = validateSafeArtworkUri(raw.artworkUri);

  if (isLocalProvider) {
    const localUri = validateLocalSourceUri(typeof raw.localUri === 'string' ? raw.localUri : null);
    if (!localUri || rawMode !== 'local_file') {
      return null;
    }
    return {
      id,
      providerId,
      providerContentId,
      title,
      artist,
      album,
      durationMs,
      artworkUri,
      localUri,
      playbackMode: 'local_file',
    };
  }

  if (rawMode !== 'authorized_stream' && rawMode !== 'extracted_stream') {
    return null;
  }
  if (!providerContentId) {
    return null;
  }
  if (providerId === 'rss_audio_feed') {
    try {
      const validated = parseAndValidateHttpsUrl(providerContentId).toString();
      if (hasSensitiveParams(validated)) {
        return null;
      }
    } catch {
      return null;
    }
  } else if (providerId === 'oembed_catalog') {
    try {
      parseAndValidateHttpsUrl(providerContentId);
    } catch {
      return null;
    }
  }

  return {
    id,
    providerId,
    providerContentId,
    title,
    artist,
    album,
    durationMs,
    artworkUri,
    localUri: null,
    playbackMode: rawMode,
  };
}

function parseSortOrder(raw: unknown): TrackSortOrder | undefined {
  if (
    raw === 'title_asc' ||
    raw === 'artist_asc' ||
    raw === 'recent_added' ||
    raw === 'duration_desc'
  ) {
    return raw;
  }
  return undefined;
}

function parseRepeatMode(raw: unknown): RepeatMode | undefined {
  if (raw === 'off' || raw === 'all' || raw === 'one') {
    return raw;
  }
  return undefined;
}

function parsePlaybackRate(raw: unknown): PlaybackRate | undefined {
  if (raw === 0.75 || raw === 1 || raw === 1.25 || raw === 1.5 || raw === 2) {
    return raw;
  }
  return undefined;
}

/**
 * Builds a sanitized local backup snapshot from SQLite without ephemeral stream URLs or secrets.
 */
export async function buildLibraryBackupPayload(
  db: SqlExecutor,
  exportedAtIso: string = new Date().toISOString(),
): Promise<OmniMusicBackupPayload> {
  const [tracks, favoriteIds, playlists, sortRaw, repeatRaw, shuffleRaw, rateRaw] =
    await Promise.all([
      getAllTracks(db),
      getFavoriteTrackIds(db),
      getAllPlaylists(db),
      getSetting(db, 'library.sortOrder'),
      getSetting(db, 'playback.repeatMode'),
      getSetting(db, 'playback.shuffleEnabled'),
      getSetting(db, 'playback.rate'),
    ]);

  const exportTracks: BackupTrackEntry[] = [];
  for (const track of tracks) {
    if (track.providerId === 'direct_audio_url') {
      continue;
    }
    if (track.playbackMode === 'local_file' && !track.localUri) {
      continue;
    }
    exportTracks.push({
      id: track.id,
      providerId: track.providerId as LocalProviderId | RemoteCatalogProviderId,
      providerContentId: track.providerContentId,
      title: track.title,
      artist: track.artist,
      album: track.album,
      durationMs: track.durationMs,
      artworkUri: track.artworkUri,
      localUri: track.localUri,
      playbackMode: track.playbackMode,
    });
  }

  const exportPlaylists: BackupPlaylistEntry[] = [];
  for (const playlist of playlists) {
    const playlistTracks = await getPlaylistTracks(db, playlist.id);
    exportPlaylists.push({
      name: playlist.name,
      description: playlist.description,
      trackIds: playlistTracks.map((item) => item.id),
    });
  }

  const preferences: BackupPreferences = {
    ...(parseSortOrder(sortRaw) ? { sortOrder: parseSortOrder(sortRaw) } : {}),
    ...(parseRepeatMode(repeatRaw) ? { repeatMode: parseRepeatMode(repeatRaw) } : {}),
    ...(shuffleRaw === 'true' || shuffleRaw === 'false'
      ? { shuffleEnabled: shuffleRaw === 'true' }
      : {}),
    ...(rateRaw !== null && parsePlaybackRate(Number(rateRaw))
      ? { playbackRate: parsePlaybackRate(Number(rateRaw)) }
      : {}),
  };

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: exportedAtIso,
    tracks: exportTracks,
    favorites: favoriteIds,
    playlists: exportPlaylists,
    preferences,
  };
}

export function serializeLibraryBackup(payload: OmniMusicBackupPayload): string {
  return JSON.stringify(payload, null, 2);
}

/**
 * Strictly parses and validates an imported backup JSON string, rejecting oversized payloads,
 * prototype pollution, and unsafe or insecure track URIs.
 */
export function parseAndValidateLibraryBackup(rawJsonText: string): {
  readonly payload: OmniMusicBackupPayload;
  readonly skippedItems: number;
} {
  if (rawJsonText.length === 0 || rawJsonText.length > MAX_BACKUP_JSON_BYTES) {
    throw new BackupValidationError('Backup payload size out of range.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText) as unknown;
  } catch {
    throw new BackupValidationError('Invalid JSON backup syntax.');
  }

  if (!isPlainRecord(parsed) || containsPrototypePollutionKey(parsed)) {
    throw new BackupValidationError('Unsafe or malformed backup root object.');
  }

  if (parsed.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new BackupValidationError('Unsupported backup schema version.');
  }

  if (!Array.isArray(parsed.tracks) || parsed.tracks.length > MAX_BACKUP_TRACKS) {
    throw new BackupValidationError('Invalid backup tracks array.');
  }

  let skippedItems = 0;
  const tracks: BackupTrackEntry[] = [];
  for (const rawTrack of parsed.tracks) {
    const validated = validateBackupTrackEntry(rawTrack);
    if (validated) {
      tracks.push(validated);
    } else {
      skippedItems += 1;
    }
  }

  const favorites = Array.isArray(parsed.favorites)
    ? parsed.favorites
        .map((item) => sanitizeBackupText(item, 96))
        .filter((item): item is string => item !== null)
    : [];

  const rawPlaylists = Array.isArray(parsed.playlists) ? parsed.playlists : [];
  if (rawPlaylists.length > MAX_BACKUP_PLAYLISTS) {
    throw new BackupValidationError('Too many playlists in backup.');
  }

  const playlists: BackupPlaylistEntry[] = [];
  for (const rawPl of rawPlaylists) {
    if (!isPlainRecord(rawPl)) {
      skippedItems += 1;
      continue;
    }
    const name = sanitizeBackupText(rawPl.name, 120);
    if (!name) {
      skippedItems += 1;
      continue;
    }
    const description = sanitizeBackupText(rawPl.description, 300);
    const trackIds = Array.isArray(rawPl.trackIds)
      ? rawPl.trackIds
          .map((item) => sanitizeBackupText(item, 96))
          .filter((item): item is string => item !== null)
      : [];
    playlists.push({ name, description, trackIds });
  }

  const rawPrefs = isPlainRecord(parsed.preferences) ? parsed.preferences : {};
  const preferences: BackupPreferences = {
    ...(parseSortOrder(rawPrefs.sortOrder)
      ? { sortOrder: parseSortOrder(rawPrefs.sortOrder) }
      : {}),
    ...(parseRepeatMode(rawPrefs.repeatMode)
      ? { repeatMode: parseRepeatMode(rawPrefs.repeatMode) }
      : {}),
    ...(typeof rawPrefs.shuffleEnabled === 'boolean'
      ? { shuffleEnabled: rawPrefs.shuffleEnabled }
      : {}),
    ...(parsePlaybackRate(rawPrefs.playbackRate)
      ? { playbackRate: parsePlaybackRate(rawPrefs.playbackRate) }
      : {}),
  };

  return {
    payload: {
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: sanitizeBackupText(parsed.exportedAt, 64) ?? new Date().toISOString(),
      tracks,
      favorites,
      playlists,
      preferences,
    },
    skippedItems,
  };
}

/**
 * Restores validated backup records into SQLite non-destructively (upserting tracks and
 * merging favorites/playlists without deleting existing user library data).
 */
export async function restoreLibraryBackupIntoDatabase(
  db: SqlExecutor,
  rawJsonText: string,
  nowIso: string = new Date().toISOString(),
): Promise<BackupImportResult> {
  const { payload, skippedItems } = parseAndValidateLibraryBackup(rawJsonText);

  const upsertInputs: UpsertTrackInput[] = payload.tracks.map((entry) => ({
    id: entry.id,
    providerId: entry.providerId,
    providerContentId: entry.providerContentId,
    title: entry.title,
    artist: entry.artist,
    album: entry.album,
    durationMs: entry.durationMs,
    artworkUri: entry.artworkUri,
    localUri: entry.localUri,
    playbackMode: entry.playbackMode,
  }));

  const savedTracks = await upsertTracks(db, upsertInputs, nowIso);
  const oldIdToResolvedId = new Map<string, string>();
  for (let i = 0; i < payload.tracks.length; i += 1) {
    const sourceEntry = payload.tracks[i];
    const resolvedTrack = savedTracks[i];
    if (sourceEntry && resolvedTrack) {
      oldIdToResolvedId.set(sourceEntry.id, resolvedTrack.id);
    }
  }

  const allCurrentTracks = await getAllTracks(db);
  const validTrackIdSet = new Set(allCurrentTracks.map((item) => item.id));
  const currentFavoriteSet = new Set(await getFavoriteTrackIds(db));

  let restoredFavorites = 0;
  for (const favOldId of payload.favorites) {
    const resolvedId = oldIdToResolvedId.get(favOldId) ?? favOldId;
    if (validTrackIdSet.has(resolvedId) && !currentFavoriteSet.has(resolvedId)) {
      await toggleFavoriteTrack(db, resolvedId, nowIso);
      currentFavoriteSet.add(resolvedId);
      restoredFavorites += 1;
    }
  }

  const existingPlaylists = await getAllPlaylists(db);
  const playlistByName = new Map(
    existingPlaylists.map((pl) => [pl.name.toLocaleLowerCase('tr'), pl]),
  );

  let restoredPlaylists = 0;
  for (const plEntry of payload.playlists) {
    const lowerName = plEntry.name.toLocaleLowerCase('tr');
    let targetPlaylist = playlistByName.get(lowerName) ?? null;
    if (!targetPlaylist) {
      targetPlaylist = await createPlaylist(db, plEntry.name, plEntry.description, nowIso);
      playlistByName.set(lowerName, targetPlaylist);
      restoredPlaylists += 1;
    }
    for (const oldTrackId of plEntry.trackIds) {
      const resolvedId = oldIdToResolvedId.get(oldTrackId) ?? oldTrackId;
      if (validTrackIdSet.has(resolvedId)) {
        await addTrackToPlaylist(db, targetPlaylist.id, resolvedId, nowIso);
      }
    }
  }

  if (payload.preferences.sortOrder) {
    await setSetting(db, 'library.sortOrder', payload.preferences.sortOrder);
  }
  if (payload.preferences.repeatMode) {
    await setSetting(db, 'playback.repeatMode', payload.preferences.repeatMode);
  }
  if (typeof payload.preferences.shuffleEnabled === 'boolean') {
    await setSetting(db, 'playback.shuffleEnabled', String(payload.preferences.shuffleEnabled));
  }
  if (payload.preferences.playbackRate) {
    await setSetting(db, 'playback.rate', String(payload.preferences.playbackRate));
  }

  return {
    canceled: false,
    importedTracks: savedTracks.length,
    restoredPlaylists,
    restoredFavorites,
    skippedItems,
  };
}

function sanitizeExportFileName(rawName: string, extension: string): string {
  const safeBase = rawName
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^[._]+/, '')
    .slice(0, 80);
  const base = safeBase || 'omnimusic_export';
  return base.toLowerCase().endsWith(extension) ? base : `${base}${extension}`;
}

function isPickerCancellationError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const msg = `${error.name} ${error.message}`.toLowerCase();
  return msg.includes('cancel') || msg.includes('dismiss');
}

async function writeExportTextFile(
  fileName: string,
  mimeType: string,
  content: string,
  fallbackSubdir: string,
): Promise<{ readonly canceled: boolean; readonly fileUri: string }> {
  if (typeof Directory.pickDirectoryAsync === 'function') {
    try {
      const pickedDir = await Directory.pickDirectoryAsync();
      const targetFile = pickedDir.createFile(fileName, mimeType);
      await targetFile.write(content);
      return { canceled: false, fileUri: targetFile.uri };
    } catch (error) {
      if (isPickerCancellationError(error)) {
        return { canceled: true, fileUri: '' };
      }
      // Fall through to app-private directory if SAF picker is unavailable in this environment
    }
  }

  const fallbackDir = new Directory(Paths.document, fallbackSubdir);
  if (!fallbackDir.exists) {
    fallbackDir.create({ intermediates: true, idempotent: true });
  }
  const fallbackFile = new File(fallbackDir, fileName);
  if (!fallbackFile.exists) {
    fallbackFile.create({ intermediates: true, overwrite: true });
  }
  await fallbackFile.write(content);
  return { canceled: false, fileUri: fallbackFile.uri };
}

export async function exportLibraryBackupToDevice(db: SqlExecutor): Promise<BackupExportResult> {
  const payload = await buildLibraryBackupPayload(db);
  const dateStamp = payload.exportedAt.slice(0, 10).replace(/[^0-9-]/g, '');
  const fileName = sanitizeExportFileName(`omnimusic-backup-${dateStamp}`, '.json');
  const serialized = serializeLibraryBackup(payload);

  const written = await writeExportTextFile(
    fileName,
    'application/json',
    serialized,
    BACKUP_DIR_NAME,
  );
  if (written.canceled) {
    return {
      canceled: true,
      fileName: null,
      fileUri: null,
      trackCount: 0,
      playlistCount: 0,
      favoriteCount: 0,
    };
  }

  return {
    canceled: false,
    fileName,
    fileUri: written.fileUri,
    trackCount: payload.tracks.length,
    playlistCount: payload.playlists.length,
    favoriteCount: payload.favorites.length,
  };
}

export async function pickAndReadBackupJson(): Promise<{
  readonly canceled: boolean;
  readonly text: string | null;
}> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain'],
    multiple: false,
    copyToCacheDirectory: true,
  });

  if (picked.canceled || picked.assets.length === 0) {
    return { canceled: true, text: null };
  }

  const asset = picked.assets[0];
  if (!asset) {
    return { canceled: true, text: null };
  }
  if (typeof asset.size === 'number' && asset.size > MAX_BACKUP_JSON_BYTES) {
    throw new BackupValidationError('Selected backup file exceeds 5 MB limit.');
  }

  const file = new File(asset.uri);
  const text = await file.text();
  return { canceled: false, text };
}

/**
 * Generates standard UTF-8 M3U (#EXTM3U) playlist text using local URIs or canonical
 * catalog URLs (never signed/expiring stream URLs).
 */
export function buildM3uPlaylistContent(playlistName: string, tracks: readonly Track[]): string {
  const safeHeaderName = playlistName.replace(/[\r\n]/g, ' ').trim() || 'OmniMusic Playlist';
  const lines = ['#EXTM3U', `#PLAYLIST:${safeHeaderName}`];

  for (const track of tracks) {
    const location =
      track.playbackMode === 'local_file'
        ? validateLocalSourceUri(track.localUri)
        : resolveTrackCanonicalSourceUrl(track);
    if (!location) {
      continue;
    }
    const seconds =
      track.durationMs && track.durationMs > 0 ? Math.round(track.durationMs / 1000) : -1;
    const cleanArtist = (track.artist ?? '').replace(/[\r\n]/g, ' ').trim();
    const cleanTitle = track.title.replace(/[\r\n]/g, ' ').trim();
    const displayLabel = cleanArtist ? `${cleanArtist} - ${cleanTitle}` : cleanTitle;
    lines.push(`#EXTINF:${seconds},${displayLabel}`);
    lines.push(location);
  }

  return `${lines.join('\n')}\n`;
}

export async function exportPlaylistAsM3u(
  playlistName: string,
  tracks: readonly Track[],
): Promise<{ readonly canceled: boolean; readonly fileName: string | null }> {
  const content = buildM3uPlaylistContent(playlistName, tracks);
  const fileName = sanitizeExportFileName(playlistName, '.m3u');
  const written = await writeExportTextFile(fileName, 'audio/x-mpegurl', content, EXPORTS_DIR_NAME);
  if (written.canceled) {
    return { canceled: true, fileName: null };
  }
  return { canceled: false, fileName };
}
