import { STRINGS } from '@/constants/strings';
import {
  fetchSafeMetadataJson,
  parseAndValidateHttpsUrl,
  sanitizeRemoteMetadataText,
} from '@/providers/urlSecurity';
import type {
  MediaProvider,
  ProviderCapabilities,
  ProviderResolveOptions,
  ProviderResult,
} from '@/providers/types';

const AUDIUS_APP_NAME = 'OmniMusic';
const AUDIUS_API_BASE = 'https://api.audius.co/v1';
const AUDIUS_API_HOSTS = ['api.audius.co', 'audius.co', 'www.audius.co'] as const;
const AUDIUS_WEB_HOSTS = new Set(['audius.co', 'www.audius.co']);
const AUDIUS_TRACK_ID_PATTERN = /^[a-zA-Z0-9_-]{3,32}$/;

const AUDIUS_CAPABILITIES: ProviderCapabilities = {
  canResolveMetadata: true,
  canUseOfficialPlayback: false,
  canPlayDirectStream: true,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: false,
};

function readObject(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function readSafeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }
  try {
    return parseAndValidateHttpsUrl(value).toString();
  } catch {
    return null;
  }
}

export function buildAudiusOfficialStreamUrl(trackId: string): string | null {
  const trimmed = trackId.trim();
  if (!AUDIUS_TRACK_ID_PATTERN.test(trimmed)) {
    return null;
  }
  return `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(trimmed)}/stream?app_name=${AUDIUS_APP_NAME}`;
}

export function buildAudiusOfficialWebUrl(trackId: string): string | null {
  const trimmed = trackId.trim();
  if (!AUDIUS_TRACK_ID_PATTERN.test(trimmed)) {
    return null;
  }
  return `https://audius.co/tracks/${encodeURIComponent(trimmed)}`;
}

function mapAudiusTrackObject(
  rawTrack: Record<string, unknown>,
  httpStatus: number | null,
): ProviderResult | null {
  const rawId = typeof rawTrack.id === 'string' ? rawTrack.id.trim() : '';
  const streamUrl = buildAudiusOfficialStreamUrl(rawId);
  if (!streamUrl) {
    return null;
  }
  if (rawTrack.is_streamable === false) {
    return null;
  }

  const rawTitle =
    typeof rawTrack.title === 'string' ? sanitizeRemoteMetadataText(rawTrack.title) : '';
  if (!rawTitle) {
    return null;
  }

  const userObj = readObject(rawTrack.user);
  const artist =
    typeof userObj?.name === 'string' && userObj.name.trim().length > 0
      ? sanitizeRemoteMetadataText(userObj.name)
      : typeof userObj?.handle === 'string' && userObj.handle.trim().length > 0
        ? sanitizeRemoteMetadataText(userObj.handle)
        : null;

  const artworkObj = readObject(rawTrack.artwork);
  const thumbnailUrl =
    readSafeHttpsUrl(artworkObj?.['480x480']) ??
    readSafeHttpsUrl(artworkObj?.['150x150']) ??
    readSafeHttpsUrl(artworkObj?.['1000x1000']);

  const durationSec = typeof rawTrack.duration === 'number' ? rawTrack.duration : null;
  const durationMs =
    durationSec !== null && Number.isFinite(durationSec) && durationSec > 0
      ? Math.round(durationSec * 1000)
      : null;

  const permalink = typeof rawTrack.permalink === 'string' ? rawTrack.permalink.trim() : '';
  const officialExternalUrl =
    permalink.startsWith('/') && permalink.length > 1
      ? readSafeHttpsUrl(`https://audius.co${permalink}`)
      : buildAudiusOfficialWebUrl(rawId);

  return {
    ok: true,
    providerId: 'audius_official',
    providerName: STRINGS.providers.audius.name,
    providerContentId: rawId,
    normalizedUrl: officialExternalUrl ?? streamUrl,
    title: rawTitle,
    artist,
    thumbnailUrl,
    durationMs,
    playbackMode: 'authorized_stream',
    officialExternalUrl,
    streamUrl,
    expiresAt: null,
    policySummary: STRINGS.providers.audius.policySummary,
    reason: null,
    errorCode: null,
    httpStatus,
    capabilities: AUDIUS_CAPABILITIES,
  };
}

/**
 * Searches public streamable tracks via the official Audius REST API (no account/backend required).
 */
export async function searchAudiusTracks(
  query: string,
  options?: ProviderResolveOptions,
): Promise<{
  readonly items: readonly ProviderResult[];
  readonly errorCode: ProviderResult['errorCode'];
}> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { items: [], errorCode: null };
  }

  const endpoint = `${AUDIUS_API_BASE}/tracks/search?query=${encodeURIComponent(trimmed)}&limit=12&app_name=${AUDIUS_APP_NAME}`;
  const response = await fetchSafeMetadataJson(
    endpoint,
    options?.fetchFn,
    options?.timeoutMs,
    AUDIUS_API_HOSTS,
  );

  if (!response.ok || !response.data || !Array.isArray(response.data.data)) {
    return { items: [], errorCode: response.errorCode ?? 'METADATA_UNAVAILABLE' };
  }

  const results: ProviderResult[] = [];
  for (const entry of response.data.data) {
    const record = readObject(entry);
    if (!record) {
      continue;
    }
    const mapped = mapAudiusTrackObject(record, response.httpStatus);
    if (mapped) {
      results.push(mapped);
    }
  }
  return { items: results, errorCode: null };
}

export const audiusOfficialProvider: MediaProvider = {
  id: 'audius_official',
  displayName: STRINGS.providers.audius.name,
  policyNote: STRINGS.providers.audius.policySummary,

  canHandle(url: string): boolean {
    try {
      const parsed = parseAndValidateHttpsUrl(url);
      return AUDIUS_WEB_HOSTS.has(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  },

  getCapabilities(): ProviderCapabilities {
    return AUDIUS_CAPABILITIES;
  },

  async resolve(url: string, options?: ProviderResolveOptions): Promise<ProviderResult> {
    const parsed = parseAndValidateHttpsUrl(url);
    const normalizedUrl = parsed.toString();
    const resolveEndpoint = `${AUDIUS_API_BASE}/resolve?url=${encodeURIComponent(normalizedUrl)}&app_name=${AUDIUS_APP_NAME}`;

    const response = await fetchSafeMetadataJson(
      resolveEndpoint,
      options?.fetchFn,
      options?.timeoutMs,
      AUDIUS_API_HOSTS,
    );

    const trackObj = readObject(response.data?.data);
    if (response.ok && trackObj) {
      const mapped = mapAudiusTrackObject(trackObj, response.httpStatus);
      if (mapped) {
        return mapped;
      }
    }

    return {
      ok: false,
      providerId: 'audius_official',
      providerName: STRINGS.providers.audius.name,
      providerContentId: null,
      normalizedUrl,
      title: null,
      artist: null,
      thumbnailUrl: null,
      durationMs: null,
      playbackMode: 'unsupported',
      officialExternalUrl: normalizedUrl,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.audius.policySummary,
      reason:
        response.errorCode === 'TIMEOUT_OR_OFFLINE'
          ? STRINGS.providers.errors.TIMEOUT_OR_OFFLINE
          : STRINGS.providers.audius.invalidTrackReason,
      errorCode: response.errorCode ?? 'METADATA_UNAVAILABLE',
      httpStatus: response.httpStatus,
      capabilities: AUDIUS_CAPABILITIES,
    };
  },
};
