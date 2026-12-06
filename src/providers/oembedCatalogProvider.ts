import { STRINGS } from '@/constants/strings';
import {
  decodeHtmlEntities,
  fetchSafeMetadataJson,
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

const OEMBED_CATALOG_CAPABILITIES: ProviderCapabilities = {
  canResolveMetadata: true,
  canUseOfficialPlayback: true,
  canPlayDirectStream: false,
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

function readSafeThumbnailUrl(raw: string | null, pageUrl: string): string | null {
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

function toCanonicalCatalogUrl(parsed: URL): string {
  const clean = new URL(parsed.toString());
  clean.hash = '';
  clean.search = '';
  return clean.toString();
}

/**
 * Generic standards-based metadata adapter using official oEmbed discovery and OpenGraph meta tags.
 * Never extracts unauthorized audio streams; links back to the provider's official playback experience.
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
        ? readSafeThumbnailUrl(oembedData.thumbnail_url, effectivePageUrl)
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
    const ogImage = readSafeThumbnailUrl(
      extractMetaContent(headHtml, ['og:image', 'twitter:image']),
      effectivePageUrl,
    );

    const resolvedTitle = oembedTitle ?? ogTitle;
    if (!resolvedTitle) {
      return {
        ok: false,
        providerId: 'oembed_catalog',
        providerName: STRINGS.providers.oembedCatalog.name,
        providerContentId: canonicalContentId,
        normalizedUrl: effectivePageUrl,
        title: null,
        artist: null,
        thumbnailUrl: null,
        durationMs: null,
        playbackMode: 'unsupported',
        officialExternalUrl: null,
        streamUrl: null,
        expiresAt: null,
        policySummary: STRINGS.providers.oembedCatalog.policySummary,
        reason: STRINGS.providers.errors.UNSUPPORTED_PROVIDER,
        errorCode: 'UNSUPPORTED_PROVIDER',
        httpStatus: doc.httpStatus,
        capabilities: OEMBED_CATALOG_CAPABILITIES,
      };
    }

    const displayProviderName =
      oembedProviderName ?? ogSiteName ?? parsed.hostname.replace(/^www\./, '');
    const resolvedArtist = oembedAuthor ?? ogArtist ?? displayProviderName;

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
      playbackMode: 'official_external',
      officialExternalUrl: canonicalContentId,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.oembedCatalog.policySummary,
      reason: STRINGS.providers.oembedCatalog.officialRedirectReason(displayProviderName),
      errorCode: null,
      httpStatus: doc.httpStatus,
      capabilities: OEMBED_CATALOG_CAPABILITIES,
    };
  },
};
