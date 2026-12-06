import { STRINGS } from '@/constants/strings';
import { fetchSafeMetadataJson, parseAndValidateHttpsUrl } from '@/providers/urlSecurity';
import type {
  MediaProvider,
  ProviderCapabilities,
  ProviderResolveOptions,
  ProviderResult,
} from '@/providers/types';

const DAILYMOTION_VIDEO_ID_PATTERN = /^[a-zA-Z0-9]{5,12}$/;

const DAILYMOTION_ALLOWED_HOSTS = new Set(['dailymotion.com', 'www.dailymotion.com', 'dai.ly']);

const DAILYMOTION_OEMBED_HOSTS = ['www.dailymotion.com', 'dailymotion.com'] as const;

const DAILYMOTION_CAPABILITIES: ProviderCapabilities = {
  canResolveMetadata: true,
  canUseOfficialPlayback: true,
  canPlayDirectStream: false,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: false,
};

function extractDailymotionVideoId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase();
  if (!DAILYMOTION_ALLOWED_HOSTS.has(host)) {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  let candidate: string | null = null;

  if (host === 'dai.ly') {
    candidate = segments[0] ?? null;
  } else if (segments.length >= 2 && (segments[0] === 'video' || segments[0] === 'embed')) {
    candidate =
      segments[0] === 'embed' && segments[1] === 'video'
        ? (segments[2] ?? null)
        : (segments[1] ?? null);
  }

  return candidate && DAILYMOTION_VIDEO_ID_PATTERN.test(candidate) ? candidate : null;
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

export const dailymotionOfficialProvider: MediaProvider = {
  id: 'dailymotion_official',
  displayName: STRINGS.providers.dailymotion.name,
  policyNote: STRINGS.providers.dailymotion.policySummary,

  canHandle(url: string): boolean {
    try {
      const parsed = parseAndValidateHttpsUrl(url);
      return DAILYMOTION_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  },

  getCapabilities(): ProviderCapabilities {
    return DAILYMOTION_CAPABILITIES;
  },

  async resolve(url: string, options?: ProviderResolveOptions): Promise<ProviderResult> {
    const parsed = parseAndValidateHttpsUrl(url);
    const videoId = extractDailymotionVideoId(parsed);

    if (!videoId) {
      return {
        ok: false,
        providerId: 'dailymotion_official',
        providerName: STRINGS.providers.dailymotion.name,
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
        policySummary: STRINGS.providers.dailymotion.policySummary,
        reason: STRINGS.providers.dailymotion.invalidVideoReason,
        errorCode: 'INVALID_URL',
        httpStatus: null,
        capabilities: DAILYMOTION_CAPABILITIES,
      };
    }

    const canonicalUrl = `https://www.dailymotion.com/video/${videoId}`;
    const oembedUrl = `https://www.dailymotion.com/services/oembed?format=json&url=${encodeURIComponent(canonicalUrl)}`;
    const metaResult = await fetchSafeMetadataJson(
      oembedUrl,
      options?.fetchFn,
      options?.timeoutMs,
      DAILYMOTION_OEMBED_HOSTS,
    );

    const title =
      typeof metaResult.data?.title === 'string' && metaResult.data.title.trim().length > 0
        ? metaResult.data.title.trim()
        : STRINGS.providers.dailymotion.fallbackTitle(videoId);
    const artist =
      typeof metaResult.data?.author_name === 'string' &&
      metaResult.data.author_name.trim().length > 0
        ? metaResult.data.author_name.trim()
        : null;
    const thumbnailUrl = readOptionalSafeHttpsString(metaResult.data?.thumbnail_url);

    return {
      ok: true,
      providerId: 'dailymotion_official',
      providerName: STRINGS.providers.dailymotion.name,
      providerContentId: videoId,
      normalizedUrl: canonicalUrl,
      title,
      artist,
      thumbnailUrl,
      durationMs: null,
      playbackMode: 'official_external',
      officialExternalUrl: canonicalUrl,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.dailymotion.policySummary,
      reason: STRINGS.providers.dailymotion.officialRedirectReason,
      errorCode: metaResult.ok ? null : metaResult.errorCode,
      httpStatus: metaResult.httpStatus,
      capabilities: DAILYMOTION_CAPABILITIES,
    };
  },
};
