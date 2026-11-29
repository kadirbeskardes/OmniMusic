import {
  Asset,
  AssetField,
  MediaType,
  type PermissionResponse,
  PermissionStatus,
  Query,
  getPermissionsAsync,
  requestPermissionsAsync,
} from 'expo-media-library';

import { parseFilenameMetadata, readId3TagsFromFile } from '@/services/metadataParser';
import type { MediaPermissionState, UpsertTrackInput } from '@/types/music';

const AUDIO_SCAN_PAGE_SIZE = 100;

export function mapMediaPermissionState(response: PermissionResponse): MediaPermissionState {
  if (response.granted) {
    return 'granted';
  }
  if (response.status === PermissionStatus.UNDETERMINED) {
    return 'unknown';
  }
  return response.canAskAgain ? 'denied' : 'blocked';
}

export async function checkAudioMediaPermission(): Promise<MediaPermissionState> {
  const response = await getPermissionsAsync(false, ['audio']);
  return mapMediaPermissionState(response);
}

export async function requestAudioMediaPermission(): Promise<MediaPermissionState> {
  const response = await requestPermissionsAsync(false, ['audio']);
  return mapMediaPermissionState(response);
}

/**
 * Scans device audio assets via the SDK 58 MediaLibrary Query API.
 */
export async function scanLocalMediaStoreAudio(): Promise<UpsertTrackInput[]> {
  const collected: UpsertTrackInput[] = [];
  let offset = 0;

  while (true) {
    const page = await new Query()
      .eq(AssetField.MEDIA_TYPE, MediaType.AUDIO)
      .orderBy(AssetField.MODIFICATION_TIME)
      .limit(AUDIO_SCAN_PAGE_SIZE)
      .offset(offset)
      .exeForMetadata();

    if (page.length === 0) {
      break;
    }

    for (const item of page) {
      const asset = new Asset(item.id);
      let resolvedUri = item.id;
      try {
        const assetUri = await asset.getUri();
        if (assetUri) {
          resolvedUri = assetUri;
        }
      } catch {
        // On Android, item.id is already a playable content:// MediaStore URI.
      }

      const fallbackFilename = item.filename ?? `audio_${item.id.slice(-8)}`;
      const filenameFallback = parseFilenameMetadata(fallbackFilename);
      let tags = await readId3TagsFromFile(resolvedUri);
      let playableUri = resolvedUri;

      if (!tags && resolvedUri !== item.id) {
        const contentTags = await readId3TagsFromFile(item.id);
        if (contentTags) {
          tags = contentTags;
          playableUri = item.id;
        }
      }

      // MediaLibrary returns MediaStore.DURATION in milliseconds on Android and iOS.
      const durationMs =
        item.duration !== null && item.duration > 0 ? Math.round(item.duration) : null;

      collected.push({
        providerId: 'local_mediastore',
        providerContentId: item.id,
        title: tags?.title ?? filenameFallback.title,
        artist: tags?.artist ?? filenameFallback.artist,
        album: tags?.album ?? filenameFallback.album,
        durationMs,
        artworkUri: null,
        localUri: playableUri,
        playbackMode: 'local_file',
      });
    }

    if (page.length < AUDIO_SCAN_PAGE_SIZE) {
      break;
    }
    offset += AUDIO_SCAN_PAGE_SIZE;
  }

  return collected;
}
