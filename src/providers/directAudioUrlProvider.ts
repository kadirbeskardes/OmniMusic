import { STRINGS } from '@/constants/strings';
import { parseAndValidateHttpsUrl } from '@/providers/urlSecurity';
import type {
  MediaProvider,
  ProviderCapabilities,
  ProviderResolveOptions,
  ProviderResult,
} from '@/providers/types';
import { parseFilenameMetadata } from '@/services/metadataParser';
import type { Track } from '@/types/music';

const DIRECT_AUDIO_EXTENSIONS = [
  '.mp3',
  '.m4a',
  '.aac',
  '.wav',
  '.ogg',
  '.flac',
  '.opus',
  '.webm',
] as const;

const AWS_BASIC_ISO_PATTERN = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;
const UNIX_SECONDS_PATTERN = /^\d{9,11}$/;

const DIRECT_AUDIO_CAPABILITIES: ProviderCapabilities = {
  canResolveMetadata: true,
  canUseOfficialPlayback: false,
  canPlayDirectStream: true,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: false,
};

function extractAudioFileName(parsedUrl: URL): string | null {
  const segments = parsedUrl.pathname.split('/').filter(Boolean);
  const lastSegment = segments[segments.length - 1];
  if (!lastSegment) {
    return null;
  }
  let decoded = lastSegment;
  try {
    decoded = decodeURIComponent(lastSegment);
  } catch {
    decoded = lastSegment;
  }
  const lower = decoded.toLowerCase();
  const hasSupportedExtension = DIRECT_AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
  return hasSupportedExtension ? decoded : null;
}

function getQueryParamCaseInsensitive(parsedUrl: URL, targetName: string): string | null {
  const lowerTarget = targetName.toLowerCase();
  for (const [key, value] of parsedUrl.searchParams.entries()) {
    if (key.toLowerCase() === lowerTarget) {
      return value.trim();
    }
  }
  return null;
}

/**
 * Extracts expiration timestamp from signed URL query parameters when present (AWS SigV4 / Unix epoch).
 */
export function extractSignedUrlExpiryIso(parsedUrl: URL): string | null {
  const amzDate = getQueryParamCaseInsensitive(parsedUrl, 'x-amz-date');
  const amzExpires = getQueryParamCaseInsensitive(parsedUrl, 'x-amz-expires');
  if (amzDate && amzExpires && /^\d{1,7}$/.test(amzExpires)) {
    const match = AWS_BASIC_ISO_PATTERN.exec(amzDate);
    if (match) {
      const isoBase = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`;
      const baseMs = Date.parse(isoBase);
      const ttlSeconds = Number.parseInt(amzExpires, 10);
      if (!Number.isNaN(baseMs) && Number.isSafeInteger(ttlSeconds) && ttlSeconds > 0) {
        return new Date(baseMs + ttlSeconds * 1000).toISOString();
      }
    }
  }

  for (const param of ['expires', 'exp']) {
    const raw = getQueryParamCaseInsensitive(parsedUrl, param);
    if (raw && UNIX_SECONDS_PATTERN.test(raw)) {
      const epochSec = Number.parseInt(raw, 10);
      if (Number.isSafeInteger(epochSec) && epochSec > 0) {
        return new Date(epochSec * 1000).toISOString();
      }
    }
  }

  return null;
}

export const directAudioUrlProvider: MediaProvider = {
  id: 'direct_audio_url',
  displayName: STRINGS.providers.directAudio.name,
  policyNote: STRINGS.providers.directAudio.policySummary,

  canHandle(url: string): boolean {
    try {
      const parsed = parseAndValidateHttpsUrl(url);
      return extractAudioFileName(parsed) !== null;
    } catch {
      return false;
    }
  },

  getCapabilities(): ProviderCapabilities {
    return DIRECT_AUDIO_CAPABILITIES;
  },

  async resolve(url: string, options?: ProviderResolveOptions): Promise<ProviderResult> {
    const parsed = parseAndValidateHttpsUrl(url);
    const fileName = extractAudioFileName(parsed);
    const normalizedUrl = parsed.toString();

    if (!fileName) {
      return {
        ok: false,
        providerId: 'direct_audio_url',
        providerName: STRINGS.providers.directAudio.name,
        providerContentId: null,
        normalizedUrl,
        title: null,
        artist: null,
        thumbnailUrl: null,
        durationMs: null,
        playbackMode: 'unsupported',
        officialExternalUrl: null,
        streamUrl: null,
        expiresAt: null,
        policySummary: STRINGS.providers.directAudio.policySummary,
        reason: STRINGS.providers.errors.UNSUPPORTED_FORMAT,
        errorCode: 'UNSUPPORTED_PROVIDER',
        httpStatus: null,
        capabilities: DIRECT_AUDIO_CAPABILITIES,
      };
    }

    const parsedMeta = parseFilenameMetadata(fileName);
    const stableContentKey = `${parsed.hostname}${parsed.pathname}`;
    const expiresAt = extractSignedUrlExpiryIso(parsed);
    const nowMs = options?.nowMs ?? Date.now();

    if (expiresAt && Date.parse(expiresAt) <= nowMs) {
      return {
        ok: false,
        providerId: 'direct_audio_url',
        providerName: STRINGS.providers.directAudio.name,
        providerContentId: stableContentKey,
        normalizedUrl,
        title: parsedMeta.title,
        artist: parsedMeta.artist ?? parsed.hostname,
        thumbnailUrl: null,
        durationMs: null,
        playbackMode: 'unsupported',
        officialExternalUrl: null,
        streamUrl: null,
        expiresAt,
        policySummary: STRINGS.providers.directAudio.policySummary,
        reason: STRINGS.providers.errors.URL_EXPIRED,
        errorCode: 'URL_EXPIRED',
        httpStatus: null,
        capabilities: DIRECT_AUDIO_CAPABILITIES,
      };
    }

    return {
      ok: true,
      providerId: 'direct_audio_url',
      providerName: STRINGS.providers.directAudio.name,
      providerContentId: stableContentKey,
      normalizedUrl,
      title: parsedMeta.title,
      artist: parsedMeta.artist ?? parsed.hostname,
      thumbnailUrl: null,
      durationMs: null,
      playbackMode: 'authorized_stream',
      officialExternalUrl: null,
      streamUrl: normalizedUrl,
      expiresAt,
      policySummary: STRINGS.providers.directAudio.policySummary,
      reason: null,
      errorCode: null,
      httpStatus: null,
      capabilities: DIRECT_AUDIO_CAPABILITIES,
    };
  },
};

/**
 * Builds an ephemeral playback Track for an authorized HTTPS audio stream.
 * Per docs/08-data-model.md, temporary stream URLs are never persisted in SQLite.
 */
export function createEphemeralStreamTrack(result: ProviderResult): Track | null {
  if (result.playbackMode !== 'authorized_stream' || !result.streamUrl) {
    return null;
  }
  const nowIso = new Date().toISOString();
  const safeIdSeed = (result.providerContentId ?? result.title ?? 'stream')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);

  return {
    id: `stream_${safeIdSeed}`,
    providerId: 'direct_audio_url',
    providerContentId: result.providerContentId,
    title: result.title ?? STRINGS.providers.directAudio.fallbackTitle,
    artist: result.artist,
    album: STRINGS.providers.directAudio.name,
    durationMs: result.durationMs,
    artworkUri: result.thumbnailUrl,
    localUri: null,
    streamUrl: result.streamUrl,
    expiresAt: result.expiresAt,
    playbackMode: 'authorized_stream',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
