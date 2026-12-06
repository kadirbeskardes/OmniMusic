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

const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

const YOUTUBE_ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

const YOUTUBE_OEMBED_HOSTS = ['www.youtube.com', 'youtube.com'] as const;

const YOUTUBE_CAPABILITIES: ProviderCapabilities = {
  canResolveMetadata: true,
  canUseOfficialPlayback: false,
  canPlayDirectStream: true,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: false,
};

export function extractYouTubeVideoId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_ALLOWED_HOSTS.has(host)) {
    return null;
  }

  let candidate: string | null = null;
  if (host === 'youtu.be') {
    const first = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
    candidate = first;
  } else if (parsed.pathname === '/watch') {
    candidate = parsed.searchParams.get('v');
  } else {
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (
      segments.length >= 2 &&
      (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live')
    ) {
      candidate = segments[1] ?? null;
    }
  }

  return candidate && YOUTUBE_VIDEO_ID_PATTERN.test(candidate) ? candidate : null;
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

export async function searchYouTubeTracks(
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
    const response = await bridge.searchStreams(trimmed, 'youtube', 10);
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
      const videoId =
        rawItem.contentId && YOUTUBE_VIDEO_ID_PATTERN.test(rawItem.contentId)
          ? rawItem.contentId
          : extractYouTubeVideoId(parsedUrl);
      if (!videoId) {
        continue;
      }

      const canonicalWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const title = sanitizeRemoteMetadataText(rawItem.title);
      if (!title) {
        continue;
      }

      items.push({
        ok: true,
        providerId: 'youtube_official',
        providerName: STRINGS.providers.youtube.name,
        providerContentId: videoId,
        normalizedUrl: canonicalWatchUrl,
        title,
        artist: rawItem.artist ? sanitizeRemoteMetadataText(rawItem.artist) : null,
        thumbnailUrl: validateExtractedHttpsUrl(rawItem.thumbnailUrl),
        durationMs:
          typeof rawItem.durationMs === 'number' && rawItem.durationMs > 0
            ? Math.round(rawItem.durationMs)
            : null,
        playbackMode: 'extracted_stream',
        officialExternalUrl: null,
        streamUrl: null,
        expiresAt: null,
        policySummary: STRINGS.providers.youtube.policySummary,
        reason: STRINGS.providers.youtube.streamReadyReason,
        errorCode: null,
        httpStatus: 200,
        capabilities: YOUTUBE_CAPABILITIES,
      });
    }

    return { items, errorCode: null };
  } catch {
    return { items: [], errorCode: 'TIMEOUT_OR_OFFLINE' };
  }
}

export const youtubeOfficialProvider: MediaProvider = {
  id: 'youtube_official',
  displayName: STRINGS.providers.youtube.name,
  policyNote: STRINGS.providers.youtube.policySummary,

  canHandle(url: string): boolean {
    try {
      const parsed = parseAndValidateHttpsUrl(url);
      return YOUTUBE_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  },

  getCapabilities(): ProviderCapabilities {
    return YOUTUBE_CAPABILITIES;
  },

  async resolve(url: string, options?: ProviderResolveOptions): Promise<ProviderResult> {
    const parsed = parseAndValidateHttpsUrl(url);
    const videoId = extractYouTubeVideoId(parsed);

    if (!videoId) {
      return {
        ok: false,
        providerId: 'youtube_official',
        providerName: STRINGS.providers.youtube.name,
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
        policySummary: STRINGS.providers.youtube.policySummary,
        reason: STRINGS.providers.youtube.invalidVideoReason,
        errorCode: 'INVALID_URL',
        httpStatus: null,
        capabilities: YOUTUBE_CAPABILITIES,
      };
    }

    const canonicalWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const bridge = options?.extractorBridge ?? defaultNativeExtractorBridge;

    if (bridge.isAvailable()) {
      try {
        const extracted = await bridge.extractAudioStream(canonicalWatchUrl);
        const safeStreamUrl = validateExtractedHttpsUrl(extracted.streamUrl);

        if (extracted.ok && safeStreamUrl) {
          const title = extracted.title
            ? sanitizeRemoteMetadataText(extracted.title)
            : STRINGS.providers.youtube.fallbackTitle(videoId);
          const artist = extracted.artist ? sanitizeRemoteMetadataText(extracted.artist) : null;
          const thumbnailUrl = validateExtractedHttpsUrl(extracted.thumbnailUrl);
          const durationMs =
            typeof extracted.durationMs === 'number' && extracted.durationMs > 0
              ? Math.round(extracted.durationMs)
              : null;

          setCachedExtractedStream(
            'youtube_official',
            videoId,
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
            providerId: 'youtube_official',
            providerName: STRINGS.providers.youtube.name,
            providerContentId: videoId,
            normalizedUrl: canonicalWatchUrl,
            title,
            artist,
            thumbnailUrl,
            durationMs,
            playbackMode: 'extracted_stream',
            officialExternalUrl: null,
            streamUrl: safeStreamUrl,
            expiresAt: extracted.expiresAtIso,
            policySummary: STRINGS.providers.youtube.policySummary,
            reason: STRINGS.providers.youtube.streamReadyReason,
            errorCode: null,
            httpStatus: 200,
            capabilities: YOUTUBE_CAPABILITIES,
          };
        }

        const nativeErr = mapNativeErrorCode(extracted.errorCode);
        return {
          ok: false,
          providerId: 'youtube_official',
          providerName: STRINGS.providers.youtube.name,
          providerContentId: videoId,
          normalizedUrl: canonicalWatchUrl,
          title: extracted.title ? sanitizeRemoteMetadataText(extracted.title) : null,
          artist: extracted.artist ? sanitizeRemoteMetadataText(extracted.artist) : null,
          thumbnailUrl: validateExtractedHttpsUrl(extracted.thumbnailUrl),
          durationMs: null,
          playbackMode: 'unsupported',
          officialExternalUrl: null,
          streamUrl: null,
          expiresAt: null,
          policySummary: STRINGS.providers.youtube.policySummary,
          reason: STRINGS.providers.youtube.streamUnavailableReason,
          errorCode: nativeErr,
          httpStatus: null,
          capabilities: YOUTUBE_CAPABILITIES,
        };
      } catch {
        return {
          ok: false,
          providerId: 'youtube_official',
          providerName: STRINGS.providers.youtube.name,
          providerContentId: videoId,
          normalizedUrl: canonicalWatchUrl,
          title: null,
          artist: null,
          thumbnailUrl: null,
          durationMs: null,
          playbackMode: 'unsupported',
          officialExternalUrl: null,
          streamUrl: null,
          expiresAt: null,
          policySummary: STRINGS.providers.youtube.policySummary,
          reason: STRINGS.providers.youtube.streamUnavailableReason,
          errorCode: 'TIMEOUT_OR_OFFLINE',
          httpStatus: null,
          capabilities: YOUTUBE_CAPABILITIES,
        };
      }
    }

    // Native extractor unavailable (e.g. non-Android runtime): fetch safe oEmbed metadata only, never open official app
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalWatchUrl)}&format=json`;
    const metaResult = await fetchSafeMetadataJson(
      oembedUrl,
      options?.fetchFn,
      options?.timeoutMs,
      YOUTUBE_OEMBED_HOSTS,
    );

    const title =
      typeof metaResult.data?.title === 'string' && metaResult.data.title.trim().length > 0
        ? sanitizeRemoteMetadataText(metaResult.data.title)
        : STRINGS.providers.youtube.fallbackTitle(videoId);
    const artist =
      typeof metaResult.data?.author_name === 'string' &&
      metaResult.data.author_name.trim().length > 0
        ? sanitizeRemoteMetadataText(metaResult.data.author_name)
        : null;
    const thumbnailUrl = validateExtractedHttpsUrl(
      typeof metaResult.data?.thumbnail_url === 'string' ? metaResult.data.thumbnail_url : null,
    );

    return {
      ok: false,
      providerId: 'youtube_official',
      providerName: STRINGS.providers.youtube.name,
      providerContentId: videoId,
      normalizedUrl: canonicalWatchUrl,
      title,
      artist,
      thumbnailUrl,
      durationMs: null,
      playbackMode: 'unsupported',
      officialExternalUrl: null,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.youtube.policySummary,
      reason: STRINGS.providers.youtube.extractorUnavailableReason,
      errorCode: metaResult.ok ? 'EXTRACTOR_UNAVAILABLE' : metaResult.errorCode,
      httpStatus: metaResult.httpStatus,
      capabilities: YOUTUBE_CAPABILITIES,
    };
  },
};
