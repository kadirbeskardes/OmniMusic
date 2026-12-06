import { STRINGS } from '@/constants/strings';
import {
  buildAudiusOfficialStreamUrl,
  buildAudiusOfficialWebUrl,
} from '@/providers/audiusOfficialProvider';
import {
  buildInternetArchiveDetailsUrl,
  buildInternetArchiveStreamUrl,
} from '@/providers/internetArchiveProvider';
import type { ProviderResult } from '@/providers/types';
import { parseAndValidateHttpsUrl } from '@/providers/urlSecurity';
import type { RemoteCatalogProviderId, Track, UpsertTrackInput } from '@/types/music';

const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const DAILYMOTION_VIDEO_ID_PATTERN = /^[a-zA-Z0-9]{5,12}$/;
const SOUNDCLOUD_SLUG_PATH_PATTERN = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;
const SENSITIVE_PERSIST_PARAMS = [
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

const SAVEABLE_CATALOG_PROVIDERS: ReadonlySet<string> = new Set<RemoteCatalogProviderId>([
  'youtube_official',
  'soundcloud_official',
  'dailymotion_official',
  'oembed_catalog',
  'audius_official',
  'internet_archive',
  'rss_audio_feed',
]);

function hasSensitiveOrExpiringQueryParams(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    for (const key of parsed.searchParams.keys()) {
      const lower = key.toLowerCase();
      if (SENSITIVE_PERSIST_PARAMS.some((token) => lower.includes(token))) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

export function canSaveProviderResultToLibrary(result: ProviderResult): boolean {
  if (!result.ok || !result.providerContentId || !result.title) {
    return false;
  }
  if (!SAVEABLE_CATALOG_PROVIDERS.has(result.providerId)) {
    return false;
  }
  if (result.playbackMode === 'unsupported') {
    return false;
  }
  if (result.expiresAt !== null) {
    return false;
  }
  if (
    result.providerId === 'rss_audio_feed' &&
    hasSensitiveOrExpiringQueryParams(result.providerContentId)
  ) {
    return false;
  }
  return true;
}

/**
 * Maps a resolved remote provider catalog item into a SQLite track upsert input.
 * Per docs/08-data-model.md, signed/temporary stream URLs are never persisted in SQLite.
 */
export function providerResultToUpsertTrackInput(result: ProviderResult): UpsertTrackInput | null {
  if (!canSaveProviderResultToLibrary(result) || !result.providerContentId || !result.title) {
    return null;
  }

  const providerId = result.providerId as RemoteCatalogProviderId;
  const playbackMode =
    result.playbackMode === 'authorized_stream' ? 'authorized_stream' : 'official_external';

  return {
    providerId,
    providerContentId: result.providerContentId,
    title: result.title,
    artist: result.artist,
    album: result.providerName,
    durationMs: result.durationMs,
    artworkUri: result.thumbnailUrl,
    localUri: null,
    playbackMode,
  };
}

/**
 * Builds an immediately playable Track object for authorized open-API or direct HTTPS streams.
 */
export function providerResultToPlayableTrack(result: ProviderResult): Track | null {
  if (!result.ok || result.playbackMode !== 'authorized_stream' || !result.streamUrl) {
    return null;
  }

  let validatedStreamUrl: string;
  try {
    validatedStreamUrl = parseAndValidateHttpsUrl(result.streamUrl).toString();
  } catch {
    return null;
  }

  const nowIso = new Date().toISOString();
  const safeIdSeed = (result.providerContentId ?? result.title ?? 'stream')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);

  const trackProviderId =
    result.providerId === 'audius_official' ||
    result.providerId === 'internet_archive' ||
    result.providerId === 'rss_audio_feed' ||
    result.providerId === 'direct_audio_url'
      ? result.providerId
      : 'direct_audio_url';

  return {
    id: `stream_${trackProviderId}_${safeIdSeed}`,
    providerId: trackProviderId,
    providerContentId: result.providerContentId,
    title: result.title ?? STRINGS.providers.directAudio.fallbackTitle,
    artist: result.artist,
    album: result.providerName,
    durationMs: result.durationMs,
    artworkUri: result.thumbnailUrl,
    localUri: null,
    streamUrl: validatedStreamUrl,
    expiresAt: result.expiresAt,
    playbackMode: 'authorized_stream',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Resolves a fresh, validated HTTPS stream URI for an authorized_stream Track on demand.
 */
export function resolveTrackStreamUrl(track: Track): string | null {
  if (track.playbackMode !== 'authorized_stream') {
    return null;
  }
  if (track.expiresAt) {
    const expiresMs = Date.parse(track.expiresAt);
    if (!Number.isNaN(expiresMs) && expiresMs <= Date.now()) {
      return null;
    }
  }

  let candidate: string | null = track.streamUrl ?? null;
  if (!candidate && track.providerContentId) {
    if (track.providerId === 'audius_official') {
      candidate = buildAudiusOfficialStreamUrl(track.providerContentId);
    } else if (track.providerId === 'internet_archive') {
      candidate = buildInternetArchiveStreamUrl(track.providerContentId);
    } else if (track.providerId === 'rss_audio_feed') {
      candidate = track.providerContentId;
    }
  }

  if (!candidate) {
    return null;
  }

  try {
    return parseAndValidateHttpsUrl(candidate).toString();
  } catch {
    return null;
  }
}

/**
 * Reconstructs and strictly validates the canonical official provider URL for a catalog Track.
 */
export function resolveTrackOfficialExternalUrl(track: Track): string | null {
  const contentId = track.providerContentId?.trim() ?? '';
  if (!contentId) {
    return null;
  }

  let candidate: string | null = null;
  switch (track.providerId) {
    case 'youtube_official':
      candidate = YOUTUBE_VIDEO_ID_PATTERN.test(contentId)
        ? `https://www.youtube.com/watch?v=${contentId}`
        : null;
      break;
    case 'soundcloud_official':
      candidate = SOUNDCLOUD_SLUG_PATH_PATTERN.test(contentId)
        ? `https://soundcloud.com/${contentId}`
        : null;
      break;
    case 'dailymotion_official':
      candidate = DAILYMOTION_VIDEO_ID_PATTERN.test(contentId)
        ? `https://www.dailymotion.com/video/${contentId}`
        : null;
      break;
    case 'oembed_catalog':
      candidate = contentId;
      break;
    case 'audius_official':
      candidate = buildAudiusOfficialWebUrl(contentId);
      break;
    case 'internet_archive':
      candidate = buildInternetArchiveDetailsUrl(contentId);
      break;
    default:
      candidate = null;
      break;
  }

  if (!candidate) {
    return null;
  }

  try {
    return parseAndValidateHttpsUrl(candidate).toString();
  } catch {
    return null;
  }
}
