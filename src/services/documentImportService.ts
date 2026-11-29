import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';

import { readAudioMetadataFromFile } from '@/services/metadataParser';
import type { UpsertTrackInput } from '@/types/music';

const IMPORTED_AUDIO_DIR_NAME = 'imported-audio';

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
      stagedTracks.push({
        providerId: 'local_file',
        providerContentId: storedName,
        title: metadata.title,
        artist: metadata.artist,
        album: metadata.album,
        durationMs: null,
        artworkUri: null,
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
