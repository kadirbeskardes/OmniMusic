import { STRINGS } from '@/constants/strings';
import { fetchSafeMetadataJson, parseAndValidateHttpsUrl } from '@/providers/urlSecurity';
import type {
  MediaProvider,
  ProviderCapabilities,
  ProviderResolveOptions,
  ProviderResult,
} from '@/providers/types';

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
  canUseOfficialPlayback: true,
  canPlayDirectStream: false,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: false,
};

function extractYouTubeVideoId(parsed: URL): string | null {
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

function readOptionalSafeHttpsString(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }
  try {
    return parseAndValidateHttpsUrl(value).toString();
  } catch {
    return null;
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

    const isMusicHost = parsed.hostname.toLowerCase() === 'music.youtube.com';
    const canonicalWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const officialExternalUrl = isMusicHost
      ? `https://music.youtube.com/watch?v=${videoId}`
      : canonicalWatchUrl;

    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalWatchUrl)}&format=json`;
    const metaResult = await fetchSafeMetadataJson(
      oembedUrl,
      options?.fetchFn,
      options?.timeoutMs,
      YOUTUBE_OEMBED_HOSTS,
    );

    const title =
      typeof metaResult.data?.title === 'string' && metaResult.data.title.trim().length > 0
        ? metaResult.data.title.trim()
        : STRINGS.providers.youtube.fallbackTitle(videoId);
    const artist =
      typeof metaResult.data?.author_name === 'string' &&
      metaResult.data.author_name.trim().length > 0
        ? metaResult.data.author_name.trim()
        : null;
    const thumbnailUrl = readOptionalSafeHttpsString(metaResult.data?.thumbnail_url);

    return {
      ok: true,
      providerId: 'youtube_official',
      providerName: STRINGS.providers.youtube.name,
      providerContentId: videoId,
      normalizedUrl: officialExternalUrl,
      title,
      artist,
      thumbnailUrl,
      durationMs: null,
      playbackMode: 'official_external',
      officialExternalUrl,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.youtube.policySummary,
      reason: STRINGS.providers.youtube.officialRedirectReason,
      errorCode: metaResult.ok ? null : metaResult.errorCode,
      httpStatus: metaResult.httpStatus,
      capabilities: YOUTUBE_CAPABILITIES,
    };
  },
};
