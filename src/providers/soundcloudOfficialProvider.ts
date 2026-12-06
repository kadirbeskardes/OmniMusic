import { STRINGS } from '@/constants/strings';
import { fetchSafeMetadataJson, parseAndValidateHttpsUrl } from '@/providers/urlSecurity';
import type {
  MediaProvider,
  ProviderCapabilities,
  ProviderResolveOptions,
  ProviderResult,
} from '@/providers/types';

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
  canUseOfficialPlayback: true,
  canPlayDirectStream: false,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: true,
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
    const oembedUrl = `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(canonicalUrl)}`;
    const metaResult = await fetchSafeMetadataJson(
      oembedUrl,
      options?.fetchFn,
      options?.timeoutMs,
      SOUNDCLOUD_OEMBED_HOSTS,
    );

    const title =
      typeof metaResult.data?.title === 'string' && metaResult.data.title.trim().length > 0
        ? metaResult.data.title.trim()
        : trackPath.track.replace(/[-_]+/g, ' ');
    const artist =
      typeof metaResult.data?.author_name === 'string' &&
      metaResult.data.author_name.trim().length > 0
        ? metaResult.data.author_name.trim()
        : trackPath.user;
    const thumbnailUrl = readOptionalSafeHttpsString(metaResult.data?.thumbnail_url);

    return {
      ok: true,
      providerId: 'soundcloud_official',
      providerName: STRINGS.providers.soundcloud.name,
      providerContentId: contentId,
      normalizedUrl: canonicalUrl,
      title,
      artist,
      thumbnailUrl,
      durationMs: null,
      playbackMode: 'official_external',
      officialExternalUrl: canonicalUrl,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.soundcloud.policySummary,
      reason: STRINGS.providers.soundcloud.officialRedirectReason,
      errorCode: metaResult.ok ? null : metaResult.errorCode,
      httpStatus: metaResult.httpStatus,
      capabilities: SOUNDCLOUD_CAPABILITIES,
    };
  },
};
