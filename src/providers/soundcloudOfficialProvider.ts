import { STRINGS } from '@/constants/strings';
import {
  defaultNativeExtractorBridge,
  setCachedExtractedStream,
  validateExtractedHttpsUrl,
} from '@/providers/nativeExtractorBridge';
import type {
  MediaProvider,
  ProviderCapabilities,
  ProviderErrorCode,
  ProviderResolveOptions,
  ProviderResult,
} from '@/providers/types';
import {
  fetchSafeMetadataJson,
  parseAndValidateHttpsUrl,
  sanitizeRemoteMetadataText,
} from '@/providers/urlSecurity';

const SOUNDCLOUD_ALLOWED_HOSTS = new Set([
  'soundcloud.com',
  'www.soundcloud.com',
  'm.soundcloud.com',
]);

const RESERVED_ROOT_SEGMENTS = new Set([
  'discover',
  'search',
  'settings',
  'signin',
  'signup',
  'upload',
  'terms-of-use',
  'pages',
  'you',
  'stream',
  'feed',
]);

const SAFE_SLUG_PATTERN = /^[a-zA-Z0-9._-]+$/;
const SOUNDCLOUD_OEMBED_HOSTS = ['soundcloud.com', 'www.soundcloud.com'] as const;

const SOUNDCLOUD_CAPABILITIES: ProviderCapabilities = {
  canResolveMetadata: true,
  canUseOfficialPlayback: false,
  canPlayDirectStream: true,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: false,
};

function extractSoundCloudPath(parsed: URL): { user: string; track: string } | null {
  const host = parsed.hostname.toLowerCase();
  if (!SOUNDCLOUD_ALLOWED_HOSTS.has(host)) {
    return null;
  }
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    return null;
  }
  const user = segments[0] ?? '';
  const track = segments[1] ?? '';
  if (
    !user ||
    !track ||
    RESERVED_ROOT_SEGMENTS.has(user.toLowerCase()) ||
    !SAFE_SLUG_PATTERN.test(user) ||
    !SAFE_SLUG_PATTERN.test(track)
  ) {
    return null;
  }
  return { user, track };
}

function mapNativeErrorCode(raw: string | null): ProviderErrorCode {
  switch (raw) {
    case 'EMPTY_URL':
    case 'INVALID_URL':
    case 'INSECURE_URL':
    case 'BLOCKED_HOST':
    case 'URL_EXPIRED':
    case 'UNSUPPORTED_PROVIDER':
    case 'METADATA_UNAVAILABLE':
    case 'STREAM_UNAVAILABLE':
    case 'EXTRACTOR_UNAVAILABLE':
    case 'TIMEOUT_OR_OFFLINE':
      return raw;
    default:
      return 'STREAM_UNAVAILABLE';
  }
}

export async function searchSoundCloudTracks(
  query: string,
  options?: ProviderResolveOptions,
): Promise<{
  readonly items: readonly ProviderResult[];
  readonly errorCode: ProviderErrorCode | null;
}> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { items: [], errorCode: null };
  }

  const bridge = options?.extractorBridge ?? defaultNativeExtractorBridge;
  if (!bridge.isAvailable()) {
    return { items: [], errorCode: 'EXTRACTOR_UNAVAILABLE' };
  }

  try {
    const response = await bridge.searchStreams(trimmed, 'soundcloud', 10);
    if (!response.ok) {
      return { items: [], errorCode: mapNativeErrorCode(response.errorCode) };
    }

    const items: ProviderResult[] = [];
    for (const rawItem of response.items) {
      const safeUrl = validateExtractedHttpsUrl(rawItem.url);
      if (!safeUrl) {
        continue;
      }
      let parsedUrl: URL;
      try {
        parsedUrl = parseAndValidateHttpsUrl(safeUrl);
      } catch {
        continue;
      }
      const trackPath = extractSoundCloudPath(parsedUrl);
      if (!trackPath) {
        continue;
      }
      const contentId = `${trackPath.user}/${trackPath.track}`;
      const canonicalUrl = `https://soundcloud.com/${contentId}`;
      const title = sanitizeRemoteMetadataText(rawItem.title);
      if (!title) {
        continue;
      }

      items.push({
        ok: true,
        providerId: 'soundcloud_official',
        providerName: STRINGS.providers.soundcloud.name,
        providerContentId: contentId,
        normalizedUrl: canonicalUrl,
        title,
        artist: rawItem.artist ? sanitizeRemoteMetadataText(rawItem.artist) : trackPath.user,
        thumbnailUrl: validateExtractedHttpsUrl(rawItem.thumbnailUrl),
        durationMs:
          typeof rawItem.durationMs === 'number' && rawItem.durationMs > 0
            ? Math.round(rawItem.durationMs)
            : null,
        playbackMode: 'extracted_stream',
        officialExternalUrl: null,
        streamUrl: null,
        expiresAt: null,
        policySummary: STRINGS.providers.soundcloud.policySummary,
        reason: STRINGS.providers.soundcloud.streamReadyReason,
        errorCode: null,
        httpStatus: 200,
        capabilities: SOUNDCLOUD_CAPABILITIES,
      });
    }

    return { items, errorCode: null };
  } catch {
    return { items: [], errorCode: 'TIMEOUT_OR_OFFLINE' };
  }
}

export const soundcloudOfficialProvider: MediaProvider = {
  id: 'soundcloud_official',
  displayName: STRINGS.providers.soundcloud.name,
  policyNote: STRINGS.providers.soundcloud.policySummary,

  canHandle(url: string): boolean {
    try {
      const parsed = parseAndValidateHttpsUrl(url);
      return SOUNDCLOUD_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  },

  getCapabilities(): ProviderCapabilities {
    return SOUNDCLOUD_CAPABILITIES;
  },

  async resolve(url: string, options?: ProviderResolveOptions): Promise<ProviderResult> {
    const parsed = parseAndValidateHttpsUrl(url);
    const trackPath = extractSoundCloudPath(parsed);

    if (!trackPath) {
      return {
        ok: false,
        providerId: 'soundcloud_official',
        providerName: STRINGS.providers.soundcloud.name,
        providerContentId: null,
        normalizedUrl: parsed.toString(),
        title: null,
        artist: null,
        thumbnailUrl: null,
        durationMs: null,
        playbackMode: 'unsupported',
        officialExternalUrl: null,
        streamUrl: null,
        expiresAt: null,
        policySummary: STRINGS.providers.soundcloud.policySummary,
        reason: STRINGS.providers.soundcloud.invalidTrackReason,
        errorCode: 'INVALID_URL',
        httpStatus: null,
        capabilities: SOUNDCLOUD_CAPABILITIES,
      };
    }

    const contentId = `${trackPath.user}/${trackPath.track}`;
    const canonicalUrl = `https://soundcloud.com/${contentId}`;
    const bridge = options?.extractorBridge ?? defaultNativeExtractorBridge;

    if (bridge.isAvailable()) {
      try {
        const extracted = await bridge.extractAudioStream(canonicalUrl);
        const safeStreamUrl = validateExtractedHttpsUrl(extracted.streamUrl);

        if (extracted.ok && safeStreamUrl) {
          const title = extracted.title
            ? sanitizeRemoteMetadataText(extracted.title)
            : trackPath.track.replace(/[-_]+/g, ' ');
          const artist = extracted.artist
            ? sanitizeRemoteMetadataText(extracted.artist)
            : trackPath.user;
          const thumbnailUrl = validateExtractedHttpsUrl(extracted.thumbnailUrl);
          const durationMs =
            typeof extracted.durationMs === 'number' && extracted.durationMs > 0
              ? Math.round(extracted.durationMs)
              : null;

          setCachedExtractedStream(
            'soundcloud_official',
            contentId,
            {
              streamUrl: safeStreamUrl,
              expiresAt: extracted.expiresAtIso,
              durationMs,
              mimeType: extracted.mimeType,
            },
            options?.nowMs,
          );

          return {
            ok: true,
            providerId: 'soundcloud_official',
            providerName: STRINGS.providers.soundcloud.name,
            providerContentId: contentId,
            normalizedUrl: canonicalUrl,
            title,
            artist,
            thumbnailUrl,
            durationMs,
            playbackMode: 'extracted_stream',
            officialExternalUrl: null,
            streamUrl: safeStreamUrl,
            expiresAt: extracted.expiresAtIso,
            policySummary: STRINGS.providers.soundcloud.policySummary,
            reason: STRINGS.providers.soundcloud.streamReadyReason,
            errorCode: null,
            httpStatus: 200,
            capabilities: SOUNDCLOUD_CAPABILITIES,
          };
        }

        return {
          ok: false,
          providerId: 'soundcloud_official',
          providerName: STRINGS.providers.soundcloud.name,
          providerContentId: contentId,
          normalizedUrl: canonicalUrl,
          title: extracted.title ? sanitizeRemoteMetadataText(extracted.title) : null,
          artist: extracted.artist ? sanitizeRemoteMetadataText(extracted.artist) : null,
          thumbnailUrl: validateExtractedHttpsUrl(extracted.thumbnailUrl),
          durationMs: null,
          playbackMode: 'unsupported',
          officialExternalUrl: null,
          streamUrl: null,
          expiresAt: null,
          policySummary: STRINGS.providers.soundcloud.policySummary,
          reason: STRINGS.providers.soundcloud.streamUnavailableReason,
          errorCode: mapNativeErrorCode(extracted.errorCode),
          httpStatus: null,
          capabilities: SOUNDCLOUD_CAPABILITIES,
        };
      } catch {
        return {
          ok: false,
          providerId: 'soundcloud_official',
          providerName: STRINGS.providers.soundcloud.name,
          providerContentId: contentId,
          normalizedUrl: canonicalUrl,
          title: null,
          artist: null,
          thumbnailUrl: null,
          durationMs: null,
          playbackMode: 'unsupported',
          officialExternalUrl: null,
          streamUrl: null,
          expiresAt: null,
          policySummary: STRINGS.providers.soundcloud.policySummary,
          reason: STRINGS.providers.soundcloud.streamUnavailableReason,
          errorCode: 'TIMEOUT_OR_OFFLINE',
          httpStatus: null,
          capabilities: SOUNDCLOUD_CAPABILITIES,
        };
      }
    }

    // Native extractor unavailable: fetch safe oEmbed metadata only, never redirect to official app
    const oembedUrl = `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(canonicalUrl)}`;
    const metaResult = await fetchSafeMetadataJson(
      oembedUrl,
      options?.fetchFn,
      options?.timeoutMs,
      SOUNDCLOUD_OEMBED_HOSTS,
    );

    const title =
      typeof metaResult.data?.title === 'string' && metaResult.data.title.trim().length > 0
        ? sanitizeRemoteMetadataText(metaResult.data.title)
        : trackPath.track.replace(/[-_]+/g, ' ');
    const artist =
      typeof metaResult.data?.author_name === 'string' &&
      metaResult.data.author_name.trim().length > 0
        ? sanitizeRemoteMetadataText(metaResult.data.author_name)
        : trackPath.user;
    const thumbnailUrl = validateExtractedHttpsUrl(
      typeof metaResult.data?.thumbnail_url === 'string' ? metaResult.data.thumbnail_url : null,
    );

    return {
      ok: false,
      providerId: 'soundcloud_official',
      providerName: STRINGS.providers.soundcloud.name,
      providerContentId: contentId,
      normalizedUrl: canonicalUrl,
      title,
      artist,
      thumbnailUrl,
      durationMs: null,
      playbackMode: 'unsupported',
      officialExternalUrl: null,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.soundcloud.policySummary,
      reason: STRINGS.providers.soundcloud.extractorUnavailableReason,
      errorCode: metaResult.ok ? 'EXTRACTOR_UNAVAILABLE' : metaResult.errorCode,
      httpStatus: metaResult.httpStatus,
      capabilities: SOUNDCLOUD_CAPABILITIES,
    };
  },
};
