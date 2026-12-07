import { STRINGS } from '@/constants/strings';
import {
  defaultNativeExtractorBridge,
  setCachedExtractedStream,
  validateExtractedHttpsUrl,
} from '@/providers/nativeExtractorBridge';
import type {
  MediaProvider,
  ProviderCapabilities,
  ProviderResolveOptions,
  ProviderResult,
} from '@/providers/types';
import {
  decodeHtmlEntities,
  fetchSafeMetadataJson,
  fetchSafeTextDocument,
  parseAndValidateHttpsUrl,
  sanitizeRemoteMetadataText,
} from '@/providers/urlSecurity';

const OEMBED_CATALOG_CAPABILITIES: ProviderCapabilities = {
  canResolveMetadata: true,
  canUseOfficialPlayback: false,
  canPlayDirectStream: true,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: false,
};

function readTagAttribute(tag: string, attrName: string): string | null {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`\\b${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = pattern.exec(tag);
  const raw = match?.[1] ?? match?.[2] ?? null;
  return raw ? decodeHtmlEntities(raw).trim() : null;
}

function extractHeadSlice(html: string): string {
  const headMatch = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html);
  return headMatch?.[1] ?? html.slice(0, 32 * 1024);
}

function extractMetaContent(headHtml: string, targetKeys: readonly string[]): string | null {
  const metaRegex = /<meta\b[^>]*>/gi;
  const targets = new Set(targetKeys.map((key) => key.toLowerCase()));

  let match = metaRegex.exec(headHtml);
  while (match !== null) {
    const tag = match[0];
    const property = readTagAttribute(tag, 'property')?.toLowerCase();
    const name = readTagAttribute(tag, 'name')?.toLowerCase();
    if ((property && targets.has(property)) || (name && targets.has(name))) {
      const content = readTagAttribute(tag, 'content');
      if (content) {
        const clean = sanitizeRemoteMetadataText(content);
        if (clean.length > 0) {
          return clean;
        }
      }
    }
    match = metaRegex.exec(headHtml);
  }
  return null;
}

function extractHtmlTitle(headHtml: string): string | null {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(headHtml);
  if (!match?.[1]) {
    return null;
  }
  const clean = sanitizeRemoteMetadataText(decodeHtmlEntities(match[1]));
  return clean.length > 0 ? clean : null;
}

function extractOembedJsonUrl(headHtml: string, pageUrl: string): string | null {
  const linkRegex = /<link\b[^>]*>/gi;
  let match = linkRegex.exec(headHtml);
  while (match !== null) {
    const tag = match[0];
    const rel = readTagAttribute(tag, 'rel')?.toLowerCase() ?? '';
    const type = readTagAttribute(tag, 'type')?.toLowerCase() ?? '';
    if (rel.includes('alternate') && type.includes('json+oembed')) {
      const href = readTagAttribute(tag, 'href');
      if (href) {
        try {
          const resolved = new URL(href, pageUrl).toString();
          return parseAndValidateHttpsUrl(resolved).toString();
        } catch {
          return null;
        }
      }
    }
    match = linkRegex.exec(headHtml);
  }
  return null;
}

function resolveSafePageRelativeHttpsUrl(raw: string | null, pageUrl: string): string | null {
  if (!raw) {
    return null;
  }
  try {
    const resolved = new URL(raw, pageUrl).toString();
    return parseAndValidateHttpsUrl(resolved).toString();
  } catch {
    return null;
  }
}

/**
 * Extracts embedded direct HTTPS audio streams from HTML pages (og:audio, <audio>, <source type="audio/...">).
 */
function extractEmbeddedHtmlAudioUrl(
  html: string,
  headHtml: string,
  pageUrl: string,
): string | null {
  const ogAudioRaw = extractMetaContent(headHtml, [
    'og:audio:secure_url',
    'og:audio',
    'twitter:player:stream',
  ]);
  const ogAudio = resolveSafePageRelativeHttpsUrl(ogAudioRaw, pageUrl);
  if (ogAudio) {
    return ogAudio;
  }

  const audioTagRegex = /<audio\b[^>]*>/gi;
  let audioMatch = audioTagRegex.exec(html);
  while (audioMatch !== null) {
    const src = readTagAttribute(audioMatch[0], 'src');
    const resolved = resolveSafePageRelativeHttpsUrl(src, pageUrl);
    if (resolved) {
      return resolved;
    }
    audioMatch = audioTagRegex.exec(html);
  }

  const sourceTagRegex = /<source\b[^>]*>/gi;
  let sourceMatch = sourceTagRegex.exec(html);
  while (sourceMatch !== null) {
    const tag = sourceMatch[0];
    const type = readTagAttribute(tag, 'type')?.toLowerCase() ?? '';
    const src = readTagAttribute(tag, 'src');
    if (
      src &&
      (type.startsWith('audio/') || /\.(?:mp3|m4a|ogg|opus|wav|flac|aac)(?:$|\?)/i.test(src))
    ) {
      const resolved = resolveSafePageRelativeHttpsUrl(src, pageUrl);
      if (resolved) {
        return resolved;
      }
    }
    sourceMatch = sourceTagRegex.exec(html);
  }

  return null;
}

function toCanonicalCatalogUrl(parsed: URL): string {
  const clean = new URL(parsed.toString());
  clean.hash = '';
  clean.search = '';
  return clean.toString();
}

/**
 * Universal in-app audio extractor fallback:
 * 1) Tries native NewPipeExtractor (Bandcamp, PeerTube, MediaCCC, etc.).
 * 2) Falls back to extracting embedded HTTPS audio (<meta property="og:audio">, <audio>, <source>)
 *    alongside oEmbed/OpenGraph metadata. Never opens an external official player.
 */
export const oembedCatalogProvider: MediaProvider = {
  id: 'oembed_catalog',
  displayName: STRINGS.providers.oembedCatalog.name,
  policyNote: STRINGS.providers.oembedCatalog.policySummary,

  canHandle(url: string): boolean {
    try {
      parseAndValidateHttpsUrl(url);
      return true;
    } catch {
      return false;
    }
  },

  getCapabilities(): ProviderCapabilities {
    return OEMBED_CATALOG_CAPABILITIES;
  },

  async resolve(url: string, options?: ProviderResolveOptions): Promise<ProviderResult> {
    const parsed = parseAndValidateHttpsUrl(url);
    const normalizedUrl = parsed.toString();
    const canonicalContentId = toCanonicalCatalogUrl(parsed);

    // 1. Try native extractor first (supports Bandcamp, PeerTube, MediaCCC, etc.)
    const bridge = options?.extractorBridge ?? defaultNativeExtractorBridge;
    if (bridge.isAvailable()) {
      try {
        const extracted = await bridge.extractAudioStream(normalizedUrl);
        const safeStreamUrl = validateExtractedHttpsUrl(extracted.streamUrl);
        if (extracted.ok && safeStreamUrl) {
          const siteLabel =
            extracted.serviceKey && extracted.serviceKey.length > 0
              ? extracted.serviceKey.charAt(0).toUpperCase() + extracted.serviceKey.slice(1)
              : parsed.hostname.replace(/^www\./, '');
          const canonical = validateExtractedHttpsUrl(extracted.canonicalUrl) ?? canonicalContentId;
          const title = extracted.title ? sanitizeRemoteMetadataText(extracted.title) : siteLabel;
          const artist = extracted.artist
            ? sanitizeRemoteMetadataText(extracted.artist)
            : siteLabel;
          const durationMs =
            typeof extracted.durationMs === 'number' && extracted.durationMs > 0
              ? Math.round(extracted.durationMs)
              : null;

          setCachedExtractedStream(
            'oembed_catalog',
            canonical,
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
            providerId: 'oembed_catalog',
            providerName: STRINGS.providers.oembedCatalog.providerLabel(siteLabel),
            providerContentId: canonical,
            normalizedUrl: canonical,
            title,
            artist,
            thumbnailUrl: validateExtractedHttpsUrl(extracted.thumbnailUrl),
            durationMs,
            playbackMode: 'extracted_stream',
            officialExternalUrl: null,
            streamUrl: safeStreamUrl,
            expiresAt: extracted.expiresAtIso,
            policySummary: STRINGS.providers.oembedCatalog.policySummary,
            reason: STRINGS.providers.oembedCatalog.streamReadyReason(siteLabel),
            errorCode: null,
            httpStatus: 200,
            capabilities: OEMBED_CATALOG_CAPABILITIES,
          };
        }
      } catch {
        // Fall through to HTML embedded audio discovery
      }
    }

    // 2. HTML metadata + embedded <audio> / og:audio discovery
    const doc = await fetchSafeTextDocument(normalizedUrl, {
      fetchFn: options?.fetchFn,
      timeoutMs: options?.timeoutMs,
      maxBytes: 128 * 1024,
      accept: 'text/html, application/xhtml+xml',
    });

    if (!doc.ok || !doc.text) {
      return {
        ok: false,
        providerId: 'oembed_catalog',
        providerName: STRINGS.providers.oembedCatalog.name,
        providerContentId: canonicalContentId,
        normalizedUrl,
        title: null,
        artist: null,
        thumbnailUrl: null,
        durationMs: null,
        playbackMode: 'unsupported',
        officialExternalUrl: null,
        streamUrl: null,
        expiresAt: null,
        policySummary: STRINGS.providers.oembedCatalog.policySummary,
        reason:
          doc.errorCode === 'TIMEOUT_OR_OFFLINE'
            ? STRINGS.providers.errors.TIMEOUT_OR_OFFLINE
            : STRINGS.providers.errors.UNSUPPORTED_PROVIDER,
        errorCode: doc.errorCode ?? 'METADATA_UNAVAILABLE',
        httpStatus: doc.httpStatus,
        capabilities: OEMBED_CATALOG_CAPABILITIES,
      };
    }

    const effectivePageUrl = doc.finalUrl ?? normalizedUrl;
    const headHtml = extractHeadSlice(doc.text);

    const oembedEndpoint = extractOembedJsonUrl(headHtml, effectivePageUrl);
    let oembedData: Record<string, unknown> | null = null;
    if (oembedEndpoint) {
      const oembedRes = await fetchSafeMetadataJson(
        oembedEndpoint,
        options?.fetchFn,
        options?.timeoutMs,
      );
      if (oembedRes.ok && oembedRes.data) {
        oembedData = oembedRes.data;
      }
    }

    const oembedTitle =
      typeof oembedData?.title === 'string' && oembedData.title.trim().length > 0
        ? sanitizeRemoteMetadataText(oembedData.title)
        : null;
    const oembedAuthor =
      typeof oembedData?.author_name === 'string' && oembedData.author_name.trim().length > 0
        ? sanitizeRemoteMetadataText(oembedData.author_name)
        : null;
    const oembedProviderName =
      typeof oembedData?.provider_name === 'string' && oembedData.provider_name.trim().length > 0
        ? sanitizeRemoteMetadataText(oembedData.provider_name, 60)
        : null;
    const oembedThumb =
      typeof oembedData?.thumbnail_url === 'string'
        ? resolveSafePageRelativeHttpsUrl(oembedData.thumbnail_url, effectivePageUrl)
        : null;

    const ogTitle =
      extractMetaContent(headHtml, ['og:title', 'twitter:title']) ?? extractHtmlTitle(headHtml);
    const ogSiteName = extractMetaContent(headHtml, ['og:site_name']);
    const ogArtist = extractMetaContent(headHtml, [
      'music:musician',
      'music:creator',
      'author',
      'twitter:creator',
    ]);
    const ogImage = resolveSafePageRelativeHttpsUrl(
      extractMetaContent(headHtml, ['og:image', 'twitter:image']),
      effectivePageUrl,
    );

    const resolvedTitle = oembedTitle ?? ogTitle;
    const displayProviderName =
      oembedProviderName ?? ogSiteName ?? parsed.hostname.replace(/^www\./, '');
    const resolvedArtist = oembedAuthor ?? ogArtist ?? displayProviderName;
    const embeddedAudioUrl = extractEmbeddedHtmlAudioUrl(doc.text, headHtml, effectivePageUrl);

    if (!resolvedTitle || !embeddedAudioUrl) {
      return {
        ok: false,
        providerId: 'oembed_catalog',
        providerName: STRINGS.providers.oembedCatalog.providerLabel(displayProviderName),
        providerContentId: canonicalContentId,
        normalizedUrl: effectivePageUrl,
        title: resolvedTitle,
        artist: resolvedTitle ? resolvedArtist : null,
        thumbnailUrl: oembedThumb ?? ogImage,
        durationMs: null,
        playbackMode: 'unsupported',
        officialExternalUrl: null,
        streamUrl: null,
        expiresAt: null,
        policySummary: STRINGS.providers.oembedCatalog.policySummary,
        reason: resolvedTitle
          ? STRINGS.providers.oembedCatalog.streamUnavailableReason(displayProviderName)
          : STRINGS.providers.errors.UNSUPPORTED_PROVIDER,
        errorCode: resolvedTitle ? 'STREAM_UNAVAILABLE' : 'UNSUPPORTED_PROVIDER',
        httpStatus: doc.httpStatus,
        capabilities: OEMBED_CATALOG_CAPABILITIES,
      };
    }

    setCachedExtractedStream(
      'oembed_catalog',
      canonicalContentId,
      {
        streamUrl: embeddedAudioUrl,
        expiresAt: null,
        durationMs: null,
        mimeType: null,
      },
      options?.nowMs,
    );

    return {
      ok: true,
      providerId: 'oembed_catalog',
      providerName: STRINGS.providers.oembedCatalog.providerLabel(displayProviderName),
      providerContentId: canonicalContentId,
      normalizedUrl: canonicalContentId,
      title: resolvedTitle,
      artist: resolvedArtist,
      thumbnailUrl: oembedThumb ?? ogImage,
      durationMs: null,
      playbackMode: 'extracted_stream',
      officialExternalUrl: null,
      streamUrl: embeddedAudioUrl,
      expiresAt: null,
      policySummary: STRINGS.providers.oembedCatalog.policySummary,
      reason: STRINGS.providers.oembedCatalog.streamReadyReason(displayProviderName),
      errorCode: null,
      httpStatus: doc.httpStatus,
      capabilities: OEMBED_CATALOG_CAPABILITIES,
    };
  },
};
