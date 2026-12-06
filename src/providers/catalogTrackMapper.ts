import { STRINGS } from '@/constants/strings';
import {
  buildAudiusOfficialStreamUrl,
  buildAudiusOfficialWebUrl,
} from '@/providers/audiusOfficialProvider';
import {
  buildInternetArchiveDetailsUrl,
  buildInternetArchiveStreamUrl,
} from '@/providers/internetArchiveProvider';
import {
  getCachedExtractedStream,
  invalidateCachedExtractedStream,
} from '@/providers/nativeExtractorBridge';
import { resolveMediaSourceUrl } from '@/providers/providerRegistry';
import type { ProviderResolveOptions, ProviderResult } from '@/providers/types';
import { parseAndValidateHttpsUrl } from '@/providers/urlSecurity';
import type { RemoteCatalogProviderId, Track, UpsertTrackInput } from '@/types/music';

const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const DAILYMOTION_VIDEO_ID_PATTERN = /^[a-zA-Z0-9]{5,12}$/;
const SOUNDCLOUD_SLUG_PATH_PATTERN = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;
const STREAM_EXPIRY_BUFFER_MS = 2 * 60 * 1000;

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
  // RSS feeds store the enclosure URL as providerContentId; never persist signed/expiring RSS URLs.
  if (
    result.providerId === 'rss_audio_feed' &&
    (result.expiresAt !== null || hasSensitiveOrExpiringQueryParams(result.providerContentId))
  ) {
    return false;
  }
  return true;
}

/**
 * Maps a resolved remote provider catalog item into a SQLite track upsert input.
 * Temporary/signed extracted stream URLs are never persisted in SQLite — only permanent catalog IDs.
 */
export function providerResultToUpsertTrackInput(result: ProviderResult): UpsertTrackInput | null {
  if (!canSaveProviderResultToLibrary(result) || !result.providerContentId || !result.title) {
    return null;
  }

  const providerId = result.providerId as RemoteCatalogProviderId;
  const playbackMode =
    result.playbackMode === 'authorized_stream' ? 'authorized_stream' : 'extracted_stream';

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
 * Builds a playable Track object for authorized open-API, direct HTTPS, or extracted audio streams.
 * Extracted search results may carry streamUrl: null and resolve their fresh audio stream on demand.
 */
export function providerResultToPlayableTrack(result: ProviderResult): Track | null {
  if (
    !result.ok ||
    (result.playbackMode !== 'authorized_stream' && result.playbackMode !== 'extracted_stream')
  ) {
    return null;
  }

  let validatedStreamUrl: string | null = null;
  if (result.streamUrl) {
    try {
      validatedStreamUrl = parseAndValidateHttpsUrl(result.streamUrl).toString();
    } catch {
      return null;
    }
  }

  if (result.playbackMode === 'authorized_stream' && !validatedStreamUrl) {
    return null;
  }
  if (
    result.playbackMode === 'extracted_stream' &&
    !validatedStreamUrl &&
    !result.providerContentId
  ) {
    return null;
  }

  const nowIso = new Date().toISOString();
  const safeIdSeed = (result.providerContentId ?? result.title ?? 'stream')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);

  const trackProviderId =
    result.providerId === 'youtube_official' ||
    result.providerId === 'soundcloud_official' ||
    result.providerId === 'dailymotion_official' ||
    result.providerId === 'oembed_catalog' ||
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
    playbackMode: result.playbackMode,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Reconstructs and strictly validates the canonical source URL for a saved remote Track.
 */
export function resolveTrackCanonicalSourceUrl(track: Track): string | null {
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

/**
 * Synchronously resolves a validated HTTPS stream URI if already deterministic or cached in memory.
 */
export function resolveTrackStreamUrl(track: Track, nowMs: number = Date.now()): string | null {
  if (track.playbackMode !== 'authorized_stream' && track.playbackMode !== 'extracted_stream') {
    return null;
  }

  if (track.streamUrl) {
    if (track.expiresAt) {
      const expiresMs = Date.parse(track.expiresAt);
      const buffer = track.playbackMode === 'extracted_stream' ? STREAM_EXPIRY_BUFFER_MS : 0;
      if (!Number.isNaN(expiresMs) && expiresMs - nowMs <= buffer) {
        if (track.playbackMode === 'authorized_stream') {
          return null;
        }
      } else {
        try {
          return parseAndValidateHttpsUrl(track.streamUrl).toString();
        } catch {
          return null;
        }
      }
    } else {
      try {
        return parseAndValidateHttpsUrl(track.streamUrl).toString();
      } catch {
        return null;
      }
    }
  }

  if (track.providerContentId) {
    if (track.playbackMode === 'extracted_stream') {
      const cached = getCachedExtractedStream(track.providerId, track.providerContentId, nowMs);
      if (cached) {
        return cached.streamUrl;
      }
      return null;
    }

    let deterministic: string | null = null;
    if (track.providerId === 'audius_official') {
      deterministic = buildAudiusOfficialStreamUrl(track.providerContentId);
    } else if (track.providerId === 'internet_archive') {
      deterministic = buildInternetArchiveStreamUrl(track.providerContentId);
    } else if (track.providerId === 'rss_audio_feed') {
      deterministic = track.providerContentId;
    }

    if (deterministic) {
      try {
        return parseAndValidateHttpsUrl(deterministic).toString();
      } catch {
        return null;
      }
    }
  }

  return null;
}

/**
 * Checks whether a track can be played inside OmniMusic's own player (either immediately or via on-demand extraction).
 */
export function isTrackPlayableInApp(track: Track): boolean {
  if (track.playbackMode === 'local_file') {
    return Boolean(track.localUri);
  }
  if (track.playbackMode === 'authorized_stream') {
    return Boolean(resolveTrackStreamUrl(track));
  }
  if (track.playbackMode === 'extracted_stream') {
    return Boolean(resolveTrackStreamUrl(track) || resolveTrackCanonicalSourceUrl(track));
  }
  return false;
}

export interface TrackStreamResolutionResult {
  readonly ok: boolean;
  readonly uri: string | null;
  readonly durationMs: number | null;
  readonly expiresAt: string | null;
  readonly errorMessage: string | null;
}

export interface TrackStreamResolutionOptions extends ProviderResolveOptions {
  readonly forceRefresh?: boolean;
}

/**
 * Resolves a fresh playable URI for any Track (local file, deterministic stream, or on-demand extracted stream).
 */
export async function resolvePlayableStreamForTrackAsync(
  track: Track,
  options?: TrackStreamResolutionOptions,
): Promise<TrackStreamResolutionResult> {
  if (track.playbackMode === 'local_file') {
    if (!track.localUri) {
      return {
        ok: false,
        uri: null,
        durationMs: null,
        expiresAt: null,
        errorMessage: STRINGS.player.localFileMissing,
      };
    }
    return {
      ok: true,
      uri: track.localUri,
      durationMs: track.durationMs,
      expiresAt: null,
      errorMessage: null,
    };
  }

  if (track.playbackMode === 'authorized_stream') {
    const nowMs = options?.nowMs ?? Date.now();
    if (track.expiresAt) {
      const expiresMs = Date.parse(track.expiresAt);
      if (!Number.isNaN(expiresMs) && expiresMs <= nowMs) {
        return {
          ok: false,
          uri: null,
          durationMs: null,
          expiresAt: track.expiresAt,
          errorMessage: STRINGS.providers.errors.URL_EXPIRED,
        };
      }
    }
    const streamUrl = resolveTrackStreamUrl(track, nowMs);
    if (!streamUrl) {
      return {
        ok: false,
        uri: null,
        durationMs: null,
        expiresAt: null,
        errorMessage: STRINGS.player.localFileMissing,
      };
    }
    return {
      ok: true,
      uri: streamUrl,
      durationMs: track.durationMs,
      expiresAt: track.expiresAt ?? null,
      errorMessage: null,
    };
  }

  // extracted_stream: check in-memory cache first unless forceRefresh requested
  const nowMs = options?.nowMs ?? Date.now();
  if (options?.forceRefresh && track.providerContentId) {
    invalidateCachedExtractedStream(track.providerId, track.providerContentId);
  }

  if (!options?.forceRefresh) {
    const cachedOrAttached = resolveTrackStreamUrl(track, nowMs);
    if (cachedOrAttached) {
      const cachedMeta = track.providerContentId
        ? getCachedExtractedStream(track.providerId, track.providerContentId, nowMs)
        : null;
      return {
        ok: true,
        uri: cachedOrAttached,
        durationMs: cachedMeta?.durationMs ?? track.durationMs,
        expiresAt: cachedMeta?.expiresAt ?? track.expiresAt ?? null,
        errorMessage: null,
      };
    }
  }

  const canonicalUrl = resolveTrackCanonicalSourceUrl(track);
  if (!canonicalUrl) {
    return {
      ok: false,
      uri: null,
      durationMs: null,
      expiresAt: null,
      errorMessage: STRINGS.searchAdd.streamPlayFailed,
    };
  }

  const extracted = await resolveMediaSourceUrl(canonicalUrl, options);
  if (!extracted.ok || !extracted.streamUrl) {
    return {
      ok: false,
      uri: null,
      durationMs: null,
      expiresAt: null,
      errorMessage: extracted.reason ?? STRINGS.searchAdd.streamPlayFailed,
    };
  }

  try {
    const safeUri = parseAndValidateHttpsUrl(extracted.streamUrl).toString();
    return {
      ok: true,
      uri: safeUri,
      durationMs: extracted.durationMs ?? track.durationMs,
      expiresAt: extracted.expiresAt,
      errorMessage: null,
    };
  } catch {
    return {
      ok: false,
      uri: null,
      durationMs: null,
      expiresAt: null,
      errorMessage: STRINGS.providers.errors.INSECURE_URL,
    };
  }
}
