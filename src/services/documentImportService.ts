import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, FileMode, Paths } from 'expo-file-system';

import { extractId3ArtworkFromBytes, readAudioMetadataFromFile } from '@/services/metadataParser';
import type { Track, UpsertTrackInput } from '@/types/music';

const IMPORTED_AUDIO_DIR_NAME = 'imported-audio';
const CONVERTED_AUDIO_DIR_NAME = 'converted-audio';
const ARTWORK_CACHE_DIR_NAME = 'artwork-cache';
const MAX_ARTWORK_HEADER_READ_BYTES = 524_288;

const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.m4a',
  '.aac',
  '.flac',
  '.wav',
  '.ogg',
  '.opus',
  '.wma',
  '.amr',
  '.3gp',
  '.aiff',
  '.alac',
]);

export interface PickedAudioFilesOutcome {
  readonly canceled: boolean;
  readonly tracks: readonly UpsertTrackInput[];
  readonly skippedCount: number;
}

function hasSupportedAudioExtension(filename: string): boolean {
  const dotIndex = filename.lastIndexOf('.');
  if (dotIndex < 0) {
    return false;
  }
  return SUPPORTED_AUDIO_EXTENSIONS.has(filename.slice(dotIndex).toLowerCase());
}

export function isSupportedAudioAsset(name: string, mimeType?: string): boolean {
  if (mimeType && mimeType.toLowerCase().startsWith('audio/')) {
    return true;
  }
  return hasSupportedAudioExtension(name);
}

function sanitizeStoredFilename(name: string, size?: number): string {
  const sanitized = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  const sizePrefix = typeof size === 'number' && size > 0 ? `${size}_` : '';
  return `${sizePrefix}${sanitized || 'track.audio'}`;
}

function ensureImportedAudioDirectory(): Directory {
  const directory = new Directory(Paths.document, IMPORTED_AUDIO_DIR_NAME);
  if (!directory.exists) {
    directory.create({ intermediates: true, idempotent: true });
  }
  return directory;
}

function extractAndCacheArtworkSync(sourceUri: string, storedName: string): string | null {
  try {
    const file = new File(sourceUri);
    const handle = file.open(FileMode.ReadOnly);
    let headerBytes: Uint8Array;
    try {
      headerBytes = handle.readBytesSync(MAX_ARTWORK_HEADER_READ_BYTES);
    } finally {
      handle.close();
    }
    const artwork = extractId3ArtworkFromBytes(headerBytes);
    if (!artwork) {
      return null;
    }

    const artworkDir = new Directory(Paths.document, ARTWORK_CACHE_DIR_NAME);
    if (!artworkDir.exists) {
      artworkDir.create({ intermediates: true, idempotent: true });
    }
    const safeKey = storedName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const artworkFile = new File(artworkDir, `${safeKey}.${artwork.extension}`);
    if (typeof artworkFile.writeSync === 'function') {
      artworkFile.writeSync(artwork.data);
      return artworkFile.uri;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Opens the system document picker, copies selected audio into private app storage,
 * and returns normalized track inputs ready for SQLite persistence.
 */
export async function pickAndStageLocalAudioFiles(): Promise<PickedAudioFilesOutcome> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'audio/*',
    multiple: true,
    copyToCacheDirectory: true,
  });

  if (result.canceled) {
    return {
      canceled: true,
      tracks: [],
      skippedCount: 0,
    };
  }

  const importedDir = ensureImportedAudioDirectory();
  const stagedTracks: UpsertTrackInput[] = [];
  let skippedCount = 0;

  for (const asset of result.assets) {
    if (!isSupportedAudioAsset(asset.name, asset.mimeType)) {
      skippedCount += 1;
      continue;
    }

    const storedName = sanitizeStoredFilename(asset.name, asset.size);
    const sourceFile = new File(asset.uri);
    const targetFile = new File(importedDir, storedName);

    try {
      if (sourceFile.uri !== targetFile.uri) {
        await sourceFile.copy(targetFile, { overwrite: true });
      }
      const metadata = await readAudioMetadataFromFile(targetFile.uri, asset.name);
      const artworkUri = extractAndCacheArtworkSync(targetFile.uri, storedName);
      stagedTracks.push({
        providerId: 'local_file',
        providerContentId: storedName,
        title: metadata.title,
        artist: metadata.artist,
        album: metadata.album,
        durationMs: null,
        artworkUri,
        localUri: targetFile.uri,
        playbackMode: 'local_file',
      });
    } catch {
      skippedCount += 1;
    }
  }

  return {
    canceled: false,
    tracks: stagedTracks,
    skippedCount,
  };
}

export function isAppOwnedLocalFileUri(localUri: string | null | undefined): boolean {
  if (!localUri || !localUri.startsWith('file://')) {
    return false;
  }
  const docUri = Paths.document?.uri;
  if (!docUri) {
    return false;
  }
  const normalizedDoc = docUri.endsWith('/') ? docUri : `${docUri}/`;
  return (
    localUri.startsWith(`${normalizedDoc}${IMPORTED_AUDIO_DIR_NAME}/`) ||
    localUri.startsWith(`${normalizedDoc}${CONVERTED_AUDIO_DIR_NAME}/`)
  );
}

export function removeAppOwnedLocalFile(localUri: string | null | undefined): boolean {
  if (!isAppOwnedLocalFileUri(localUri) || !localUri) {
    return false;
  }
  try {
    const file = new File(localUri);
    if (file.exists) {
      file.delete();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function findMissingAppLocalTrackIds(tracks: readonly Track[]): string[] {
  const missing: string[] = [];
  for (const track of tracks) {
    if (track.playbackMode !== 'local_file' || !track.localUri) {
      continue;
    }
    if (!track.localUri.startsWith('file://')) {
      continue;
    }
    try {
      const file = new File(track.localUri);
      if (file.exists === false) {
        missing.push(track.id);
      }
    } catch {
      missing.push(track.id);
    }
  }
  return missing;
}
