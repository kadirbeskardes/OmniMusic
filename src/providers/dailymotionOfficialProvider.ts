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
  fetchSafeTextDocument,
  parseAndValidateHttpsUrl,
  sanitizeRemoteMetadataText,
} from '@/providers/urlSecurity';

const DAILYMOTION_VIDEO_ID_PATTERN = /^[a-zA-Z0-9]{5,12}$/;
const DAILYMOTION_ALLOWED_HOSTS = new Set(['dailymotion.com', 'www.dailymotion.com', 'dai.ly']);
const DAILYMOTION_METADATA_HOSTS = ['www.dailymotion.com', 'dailymotion.com'] as const;
const DAILYMOTION_API_HOSTS = ['api.dailymotion.com'] as const;
const DAILYMOTION_AUTH_EXPIRY_RE = /^(\d{10})-/;
const HLS_DEFAULT_AUDIO_RE = /#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*DEFAULT=YES[^\n]*URI="([^"]+)"/i;
const HLS_ANY_AUDIO_RE = /#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*URI="([^"]+)"/i;

const DAILYMOTION_CAPABILITIES: ProviderCapabilities = {
  canResolveMetadata: true,
  canUseOfficialPlayback: false,
  canPlayDirectStream: true,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: false,
};

export function extractDailymotionVideoId(parsed: URL): string | null {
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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractDailymotionStreamExpiryIso(streamUrl: string): string | null {
  try {
    const parsed = new URL(streamUrl);
    const auth = parsed.searchParams.get('auth');
    if (auth) {
      const match = DAILYMOTION_AUTH_EXPIRY_RE.exec(auth);
      const sec = match?.[1] ? Number.parseInt(match[1], 10) : NaN;
      if (Number.isFinite(sec) && sec > 1_500_000_000) {
        return new Date(sec * 1000).toISOString();
      }
    }
    const expRaw =
      parsed.searchParams.get('exp') ??
      parsed.searchParams.get('expires') ??
      parsed.searchParams.get('expire');
    if (expRaw && /^\d{10}$/.test(expRaw)) {
      return new Date(Number.parseInt(expRaw, 10) * 1000).toISOString();
    }
  } catch {
    return null;
  }
  return null;
}

function pickQualityStreamFromList(
  entries: unknown,
  preferHls: boolean,
): { readonly url: string; readonly mimeType: string; readonly isHls: boolean } | null {
  if (!Array.isArray(entries)) {
    return null;
  }
  for (const item of entries) {
    if (!isPlainRecord(item)) {
      continue;
    }
    const rawUrl = typeof item.url === 'string' ? item.url : null;
    const validUrl = validateExtractedHttpsUrl(rawUrl);
    if (!validUrl) {
      continue;
    }
    const mimeType = typeof item.type === 'string' ? item.type.trim() : '';
    const isHls =
      mimeType.toLowerCase().includes('mpegurl') || validUrl.toLowerCase().includes('.m3u8');
    if (preferHls && !isHls) {
      continue;
    }
    return {
      url: validUrl,
      mimeType: mimeType || (isHls ? 'application/vnd.apple.mpegurl' : 'video/mp4'),
      isHls,
    };
  }
  return null;
}

export function extractAudioVariantFromHlsMaster(
  playlistText: string,
  masterUrl: string,
): string | null {
  const match = HLS_DEFAULT_AUDIO_RE.exec(playlistText) ?? HLS_ANY_AUDIO_RE.exec(playlistText);
  const rawUri = match?.[1]?.trim();
  if (!rawUri) {
    return null;
  }
  try {
    const resolved = new URL(rawUri, masterUrl).toString();
    return parseAndValidateHttpsUrl(resolved).toString();
  } catch {
    return null;
  }
}

export async function searchDailymotionTracks(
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

  const searchUrl =
    `https://api.dailymotion.com/videos?search=${encodeURIComponent(trimmed)}` +
    '&fields=id,title,owner.screenname,duration,thumbnail_480_url&limit=10';

  const res = await fetchSafeMetadataJson(
    searchUrl,
    options?.fetchFn,
    options?.timeoutMs,
    DAILYMOTION_API_HOSTS,
  );

  if (!res.ok || !res.data) {
    return { items: [], errorCode: res.errorCode ?? 'METADATA_UNAVAILABLE' };
  }

  const rawList = Array.isArray(res.data.list) ? res.data.list : [];
  const items: ProviderResult[] = [];

  for (const entry of rawList) {
    if (!isPlainRecord(entry)) {
      continue;
    }
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!DAILYMOTION_VIDEO_ID_PATTERN.test(id)) {
      continue;
    }
    const rawTitle = typeof entry.title === 'string' ? entry.title : '';
    const title = sanitizeRemoteMetadataText(rawTitle);
    if (!title) {
      continue;
    }

    const rawOwner =
      typeof entry['owner.screenname'] === 'string' ? entry['owner.screenname'] : null;
    const artist = rawOwner ? sanitizeRemoteMetadataText(rawOwner) : null;
    const durationSec = typeof entry.duration === 'number' ? entry.duration : 0;
    const durationMs =
      Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 1000) : null;
    const thumbnailUrl = validateExtractedHttpsUrl(
      typeof entry.thumbnail_480_url === 'string' ? entry.thumbnail_480_url : null,
    );
    const canonicalUrl = `https://www.dailymotion.com/video/${id}`;

    items.push({
      ok: true,
      providerId: 'dailymotion_official',
      providerName: STRINGS.providers.dailymotion.name,
      providerContentId: id,
      normalizedUrl: canonicalUrl,
      title,
      artist,
      thumbnailUrl,
      durationMs,
      playbackMode: 'extracted_stream',
      officialExternalUrl: null,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.dailymotion.policySummary,
      reason: STRINGS.providers.dailymotion.streamReadyReason,
      errorCode: null,
      httpStatus: res.httpStatus,
      capabilities: DAILYMOTION_CAPABILITIES,
    });
  }

  return { items, errorCode: null };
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

    // Prefer native extractor on Android when no custom fetchFn test harness is injected
    const bridge = options?.extractorBridge ?? defaultNativeExtractorBridge;
    if (!options?.fetchFn && bridge.isAvailable()) {
      try {
        const nativeRes = await bridge.extractAudioStream(canonicalUrl);
        const safeStreamUrl = validateExtractedHttpsUrl(nativeRes.streamUrl);
        if (nativeRes.ok && safeStreamUrl) {
          const title = nativeRes.title
            ? sanitizeRemoteMetadataText(nativeRes.title)
            : STRINGS.providers.dailymotion.fallbackTitle(videoId);
          const artist = nativeRes.artist ? sanitizeRemoteMetadataText(nativeRes.artist) : null;
          const thumbnailUrl = validateExtractedHttpsUrl(nativeRes.thumbnailUrl);
          const durationMs =
            typeof nativeRes.durationMs === 'number' && nativeRes.durationMs > 0
              ? Math.round(nativeRes.durationMs)
              : null;
          const expiresAt =
            nativeRes.expiresAtIso ?? extractDailymotionStreamExpiryIso(safeStreamUrl);

          setCachedExtractedStream(
            'dailymotion_official',
            videoId,
            {
              streamUrl: safeStreamUrl,
              expiresAt,
              durationMs,
              mimeType: nativeRes.mimeType,
            },
            options?.nowMs,
          );

          return {
            ok: true,
            providerId: 'dailymotion_official',
            providerName: STRINGS.providers.dailymotion.name,
            providerContentId: videoId,
            normalizedUrl: canonicalUrl,
            title,
            artist,
            thumbnailUrl,
            durationMs,
            playbackMode: 'extracted_stream',
            officialExternalUrl: null,
            streamUrl: safeStreamUrl,
            expiresAt,
            policySummary: STRINGS.providers.dailymotion.policySummary,
            reason: STRINGS.providers.dailymotion.streamReadyReason,
            errorCode: null,
            httpStatus: 200,
            capabilities: DAILYMOTION_CAPABILITIES,
          };
        }
      } catch {
        // Fall through to pure-JS Dailymotion player metadata extractor
      }
    }

    // Pure-JS Dailymotion player metadata + HLS audio-variant extractor
    const metadataUrl = `https://www.dailymotion.com/player/metadata/video/${videoId}`;
    const metaResult = await fetchSafeMetadataJson(
      metadataUrl,
      options?.fetchFn,
      options?.timeoutMs,
      DAILYMOTION_METADATA_HOSTS,
    );

    if (!metaResult.ok || !metaResult.data) {
      return {
        ok: false,
        providerId: 'dailymotion_official',
        providerName: STRINGS.providers.dailymotion.name,
        providerContentId: videoId,
        normalizedUrl: canonicalUrl,
        title: STRINGS.providers.dailymotion.fallbackTitle(videoId),
        artist: null,
        thumbnailUrl: null,
        durationMs: null,
        playbackMode: 'unsupported',
        officialExternalUrl: null,
        streamUrl: null,
        expiresAt: null,
        policySummary: STRINGS.providers.dailymotion.policySummary,
        reason: STRINGS.providers.dailymotion.streamUnavailableReason,
        errorCode: metaResult.errorCode ?? 'METADATA_UNAVAILABLE',
        httpStatus: metaResult.httpStatus,
        capabilities: DAILYMOTION_CAPABILITIES,
      };
    }

    const data = metaResult.data;
    if (isPlainRecord(data.error)) {
      return {
        ok: false,
        providerId: 'dailymotion_official',
        providerName: STRINGS.providers.dailymotion.name,
        providerContentId: videoId,
        normalizedUrl: canonicalUrl,
        title: null,
        artist: null,
        thumbnailUrl: null,
        durationMs: null,
        playbackMode: 'unsupported',
        officialExternalUrl: null,
        streamUrl: null,
        expiresAt: null,
        policySummary: STRINGS.providers.dailymotion.policySummary,
        reason: STRINGS.providers.dailymotion.streamUnavailableReason,
        errorCode: 'STREAM_UNAVAILABLE',
        httpStatus: metaResult.httpStatus,
        capabilities: DAILYMOTION_CAPABILITIES,
      };
    }

    const title =
      typeof data.title === 'string' && data.title.trim().length > 0
        ? sanitizeRemoteMetadataText(data.title)
        : STRINGS.providers.dailymotion.fallbackTitle(videoId);
    const owner = isPlainRecord(data.owner) ? data.owner : null;
    const rawOwner =
      (typeof owner?.screenname === 'string' && owner.screenname.trim()) ||
      (typeof owner?.username === 'string' && owner.username.trim()) ||
      null;
    const artist = rawOwner ? sanitizeRemoteMetadataText(rawOwner) : null;

    const durationSec = typeof data.duration === 'number' ? data.duration : 0;
    const durationMs =
      Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 1000) : null;

    const posters = isPlainRecord(data.posters) ? data.posters : null;
    const rawThumb =
      (typeof posters?.['720'] === 'string' && posters['720']) ||
      (typeof posters?.['480'] === 'string' && posters['480']) ||
      (typeof posters?.['240'] === 'string' && posters['240']) ||
      (typeof data.filmstrip_60_url === 'string' && data.filmstrip_60_url) ||
      null;
    const thumbnailUrl = validateExtractedHttpsUrl(rawThumb);

    const qualities = isPlainRecord(data.qualities) ? data.qualities : null;
    let selectedStream = qualities ? pickQualityStreamFromList(qualities.auto, true) : null;
    if (!selectedStream && qualities) {
      for (const qualityKey of ['240', '380', '480', '720', '1080', 'auto']) {
        selectedStream = pickQualityStreamFromList(qualities[qualityKey], false);
        if (selectedStream) {
          break;
        }
      }
    }

    if (!selectedStream) {
      return {
        ok: false,
        providerId: 'dailymotion_official',
        providerName: STRINGS.providers.dailymotion.name,
        providerContentId: videoId,
        normalizedUrl: canonicalUrl,
        title,
        artist,
        thumbnailUrl,
        durationMs,
        playbackMode: 'unsupported',
        officialExternalUrl: null,
        streamUrl: null,
        expiresAt: null,
        policySummary: STRINGS.providers.dailymotion.policySummary,
        reason: STRINGS.providers.dailymotion.streamUnavailableReason,
        errorCode: 'STREAM_UNAVAILABLE',
        httpStatus: metaResult.httpStatus,
        capabilities: DAILYMOTION_CAPABILITIES,
      };
    }

    let finalStreamUrl = selectedStream.url;
    if (selectedStream.isHls) {
      const hlsDoc = await fetchSafeTextDocument(selectedStream.url, {
        fetchFn: options?.fetchFn,
        timeoutMs: options?.timeoutMs,
        maxBytes: 64 * 1024,
        accept: 'application/vnd.apple.mpegurl, text/plain',
      });
      if (hlsDoc.ok && hlsDoc.text) {
        const audioOnlyUrl = extractAudioVariantFromHlsMaster(
          hlsDoc.text,
          hlsDoc.finalUrl ?? selectedStream.url,
        );
        if (audioOnlyUrl) {
          finalStreamUrl = audioOnlyUrl;
        }
      }
    }

    const expiresAt = extractDailymotionStreamExpiryIso(finalStreamUrl);
    setCachedExtractedStream(
      'dailymotion_official',
      videoId,
      {
        streamUrl: finalStreamUrl,
        expiresAt,
        durationMs,
        mimeType: selectedStream.mimeType,
      },
      options?.nowMs,
    );

    return {
      ok: true,
      providerId: 'dailymotion_official',
      providerName: STRINGS.providers.dailymotion.name,
      providerContentId: videoId,
      normalizedUrl: canonicalUrl,
      title,
      artist,
      thumbnailUrl,
      durationMs,
      playbackMode: 'extracted_stream',
      officialExternalUrl: null,
      streamUrl: finalStreamUrl,
      expiresAt,
      policySummary: STRINGS.providers.dailymotion.policySummary,
      reason: STRINGS.providers.dailymotion.streamReadyReason,
      errorCode: null,
      httpStatus: metaResult.httpStatus,
      capabilities: DAILYMOTION_CAPABILITIES,
    };
  },
};
