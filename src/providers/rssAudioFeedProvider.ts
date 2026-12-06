import { STRINGS } from '@/constants/strings';
import {
  decodeHtmlEntities,
  fetchSafeTextDocument,
  parseAndValidateHttpsUrl,
  sanitizeRemoteMetadataText,
} from '@/providers/urlSecurity';
import type {
  MediaProvider,
  ProviderCapabilities,
  ProviderResolveOptions,
  ProviderResult,
} from '@/providers/types';

const RSS_PATH_HINTS = ['.rss', '.xml', '/rss', '/feed', '/podcast'] as const;
const MAX_RSS_EPISODES = 25;

const RSS_CAPABILITIES: ProviderCapabilities = {
  canResolveMetadata: true,
  canUseOfficialPlayback: false,
  canPlayDirectStream: true,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: false,
};

function stripCdata(raw: string): string {
  return raw.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, '$1');
}

function extractXmlTagText(xmlBlock: string, tagName: string): string | null {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<${escaped}\\b[^>]*>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const match = pattern.exec(xmlBlock);
  if (!match?.[1]) {
    return null;
  }
  const cleaned = sanitizeRemoteMetadataText(decodeHtmlEntities(stripCdata(match[1].trim())));
  return cleaned.length > 0 ? cleaned : null;
}

function extractTagAttribute(tag: string, attrName: string): string | null {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`\\b${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = pattern.exec(tag);
  const raw = match?.[1] ?? match?.[2] ?? null;
  return raw ? decodeHtmlEntities(raw).trim() : null;
}

function parseItunesDurationMs(raw: string | null): number | null {
  if (!raw) {
    return null;
  }
  if (/^\d+$/.test(raw)) {
    const secs = Number.parseInt(raw, 10);
    return Number.isSafeInteger(secs) && secs > 0 ? secs * 1000 : null;
  }
  const parts = raw.split(':').map((part) => Number.parseInt(part, 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) {
    return null;
  }
  if (parts.length === 2) {
    return ((parts[0] ?? 0) * 60 + (parts[1] ?? 0)) * 1000;
  }
  if (parts.length === 3) {
    return ((parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0)) * 1000;
  }
  return null;
}

function extractAudioEnclosureUrl(itemBlock: string): string | null {
  const enclosureRegex = /<enclosure\b[^>]*>/gi;
  let match = enclosureRegex.exec(itemBlock);
  while (match !== null) {
    const tag = match[0];
    const type = (extractTagAttribute(tag, 'type') ?? '').toLowerCase();
    const url = extractTagAttribute(tag, 'url');
    if (
      url &&
      (type === '' || type.startsWith('audio/') || /\.(?:mp3|m4a|ogg|opus|wav)(?:\?|$)/i.test(url))
    ) {
      try {
        return parseAndValidateHttpsUrl(url).toString();
      } catch {
        return null;
      }
    }
    match = enclosureRegex.exec(itemBlock);
  }
  return null;
}

function extractItunesImageUrl(xmlBlock: string): string | null {
  const match = /<itunes:image\b[^>]*>/i.exec(xmlBlock);
  const href = match ? extractTagAttribute(match[0], 'href') : null;
  if (!href) {
    return null;
  }
  try {
    return parseAndValidateHttpsUrl(href).toString();
  } catch {
    return null;
  }
}

export const rssAudioFeedProvider: MediaProvider = {
  id: 'rss_audio_feed',
  displayName: STRINGS.providers.rssAudio.name,
  policyNote: STRINGS.providers.rssAudio.policySummary,

  canHandle(url: string): boolean {
    try {
      const parsed = parseAndValidateHttpsUrl(url);
      const lowerPath = parsed.pathname.toLowerCase();
      return RSS_PATH_HINTS.some(
        (hint) => lowerPath.endsWith(hint) || lowerPath.includes(`${hint}/`),
      );
    } catch {
      return false;
    }
  },

  getCapabilities(): ProviderCapabilities {
    return RSS_CAPABILITIES;
  },

  async resolve(url: string, options?: ProviderResolveOptions): Promise<ProviderResult> {
    const parsed = parseAndValidateHttpsUrl(url);
    const normalizedUrl = parsed.toString();

    const doc = await fetchSafeTextDocument(normalizedUrl, {
      fetchFn: options?.fetchFn,
      timeoutMs: options?.timeoutMs,
      maxBytes: 256 * 1024,
      accept: 'application/rss+xml, application/xml, text/xml',
    });

    if (!doc.ok || !doc.text || (!doc.text.includes('<rss') && !doc.text.includes('<item'))) {
      return {
        ok: false,
        providerId: 'rss_audio_feed',
        providerName: STRINGS.providers.rssAudio.name,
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
        policySummary: STRINGS.providers.rssAudio.policySummary,
        reason:
          doc.errorCode === 'TIMEOUT_OR_OFFLINE'
            ? STRINGS.providers.errors.TIMEOUT_OR_OFFLINE
            : STRINGS.providers.rssAudio.noAudioItemsReason,
        errorCode: doc.errorCode ?? 'METADATA_UNAVAILABLE',
        httpStatus: doc.httpStatus,
        capabilities: RSS_CAPABILITIES,
      };
    }

    const xml = doc.text;
    const firstItemIndex = xml.search(/<item\b/i);
    const channelHeader = firstItemIndex > 0 ? xml.slice(0, firstItemIndex) : xml.slice(0, 8192);
    const channelTitle = extractXmlTagText(channelHeader, 'title') ?? parsed.hostname;
    const channelAuthor =
      extractXmlTagText(channelHeader, 'itunes:author') ??
      extractXmlTagText(channelHeader, 'author') ??
      channelTitle;
    const channelImage = extractItunesImageUrl(channelHeader);

    const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
    const episodes: ProviderResult[] = [];

    let match = itemRegex.exec(xml);
    while (match !== null && episodes.length < MAX_RSS_EPISODES) {
      const itemBody = match[1] ?? '';
      const audioUrl = extractAudioEnclosureUrl(itemBody);
      if (audioUrl) {
        const epTitle = extractXmlTagText(itemBody, 'title') ?? channelTitle;
        const epArtist =
          extractXmlTagText(itemBody, 'itunes:author') ??
          extractXmlTagText(itemBody, 'author') ??
          channelAuthor;
        const epDurationMs = parseItunesDurationMs(extractXmlTagText(itemBody, 'itunes:duration'));
        const epImage = extractItunesImageUrl(itemBody) ?? channelImage;

        episodes.push({
          ok: true,
          providerId: 'rss_audio_feed',
          providerName: STRINGS.providers.rssAudio.name,
          providerContentId: audioUrl,
          normalizedUrl: audioUrl,
          title: epTitle,
          artist: epArtist,
          thumbnailUrl: epImage,
          durationMs: epDurationMs,
          playbackMode: 'authorized_stream',
          officialExternalUrl: normalizedUrl,
          streamUrl: audioUrl,
          expiresAt: null,
          policySummary: STRINGS.providers.rssAudio.policySummary,
          reason: null,
          errorCode: null,
          httpStatus: doc.httpStatus,
          capabilities: RSS_CAPABILITIES,
        });
      }
      match = itemRegex.exec(xml);
    }

    if (episodes.length === 0) {
      return {
        ok: false,
        providerId: 'rss_audio_feed',
        providerName: STRINGS.providers.rssAudio.name,
        providerContentId: null,
        normalizedUrl,
        title: channelTitle,
        artist: channelAuthor,
        thumbnailUrl: channelImage,
        durationMs: null,
        playbackMode: 'unsupported',
        officialExternalUrl: normalizedUrl,
        streamUrl: null,
        expiresAt: null,
        policySummary: STRINGS.providers.rssAudio.policySummary,
        reason: STRINGS.providers.rssAudio.noAudioItemsReason,
        errorCode: 'METADATA_UNAVAILABLE',
        httpStatus: doc.httpStatus,
        capabilities: RSS_CAPABILITIES,
      };
    }

    const firstEpisode = episodes[0]!;
    return {
      ...firstEpisode,
      title: episodes.length === 1 ? firstEpisode.title : channelTitle,
      artist: channelAuthor,
      items: episodes.length > 1 ? episodes : undefined,
    };
  },
};
