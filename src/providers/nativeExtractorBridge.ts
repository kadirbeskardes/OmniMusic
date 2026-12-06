import {
  getOmniMusicExtractorModule,
  type NativeExtractedStreamResult,
  type NativeExtractorSearchResult,
  type NativeExtractorServiceKey,
} from '../../modules/omnimusic-extractor';

import { parseAndValidateHttpsUrl } from '@/providers/urlSecurity';

const STREAM_EXPIRY_SAFETY_BUFFER_MS = 5 * 60 * 1000;
const DEFAULT_CACHE_TTL_MS = 20 * 60 * 1000;
const MAX_STREAM_CACHE_ENTRIES = 120;

export interface NativeExtractorBridge {
  isAvailable(): boolean;
  extractAudioStream(url: string): Promise<NativeExtractedStreamResult>;
  searchStreams(
    query: string,
    serviceKey: NativeExtractorServiceKey,
    limit?: number,
  ): Promise<NativeExtractorSearchResult>;
}

export interface CachedExtractedStream {
  readonly streamUrl: string;
  readonly expiresAt: string | null;
  readonly durationMs: number | null;
  readonly mimeType: string | null;
  readonly cachedAtMs: number;
}

const extractedStreamCache = new Map<string, CachedExtractedStream>();

function buildCacheKey(providerId: string, contentId: string): string {
  return `${providerId}:${contentId}`;
}

export function getCachedExtractedStream(
  providerId: string,
  contentId: string,
  nowMs: number = Date.now(),
): CachedExtractedStream | null {
  const key = buildCacheKey(providerId, contentId);
  const entry = extractedStreamCache.get(key);
  if (!entry) {
    return null;
  }

  if (entry.expiresAt) {
    const expiryMs = Date.parse(entry.expiresAt);
    if (!Number.isNaN(expiryMs) && expiryMs - nowMs <= STREAM_EXPIRY_SAFETY_BUFFER_MS) {
      extractedStreamCache.delete(key);
      return null;
    }
  } else if (nowMs - entry.cachedAtMs > DEFAULT_CACHE_TTL_MS) {
    extractedStreamCache.delete(key);
    return null;
  }

  try {
    parseAndValidateHttpsUrl(entry.streamUrl);
    return entry;
  } catch {
    extractedStreamCache.delete(key);
    return null;
  }
}

export function setCachedExtractedStream(
  providerId: string,
  contentId: string,
  entry: Omit<CachedExtractedStream, 'cachedAtMs'>,
  nowMs: number = Date.now(),
): void {
  try {
    const validatedUrl = parseAndValidateHttpsUrl(entry.streamUrl).toString();
    const key = buildCacheKey(providerId, contentId);
    if (extractedStreamCache.size >= MAX_STREAM_CACHE_ENTRIES && !extractedStreamCache.has(key)) {
      const oldestKey = extractedStreamCache.keys().next().value;
      if (oldestKey !== undefined) {
        extractedStreamCache.delete(oldestKey);
      }
    }
    extractedStreamCache.set(key, {
      ...entry,
      streamUrl: validatedUrl,
      cachedAtMs: nowMs,
    });
  } catch {
    // Never cache invalid or non-HTTPS URLs.
  }
}

export function invalidateCachedExtractedStream(providerId: string, contentId: string): void {
  extractedStreamCache.delete(buildCacheKey(providerId, contentId));
}

export function clearExtractedStreamCache(): void {
  extractedStreamCache.clear();
}

export const defaultNativeExtractorBridge: NativeExtractorBridge = {
  isAvailable(): boolean {
    try {
      const mod = getOmniMusicExtractorModule();
      return mod !== null && mod.isAvailable();
    } catch {
      return false;
    }
  },

  async extractAudioStream(url: string): Promise<NativeExtractedStreamResult> {
    const mod = getOmniMusicExtractorModule();
    if (!mod) {
      return {
        ok: false,
        serviceKey: null,
        contentId: null,
        canonicalUrl: null,
        title: null,
        artist: null,
        thumbnailUrl: null,
        durationMs: null,
        streamUrl: null,
        mimeType: null,
        bitrateKbps: null,
        deliveryMethod: null,
        expiresAtIso: null,
        errorCode: 'EXTRACTOR_UNAVAILABLE',
        errorMessage: 'Native audio extractor module is not loaded in this runtime.',
      };
    }
    return mod.extractAudioStream(url);
  },

  async searchStreams(
    query: string,
    serviceKey: NativeExtractorServiceKey,
    limit = 10,
  ): Promise<NativeExtractorSearchResult> {
    const mod = getOmniMusicExtractorModule();
    if (!mod) {
      return {
        ok: false,
        serviceKey,
        items: [],
        errorCode: 'EXTRACTOR_UNAVAILABLE',
        errorMessage: 'Native audio extractor module is not loaded in this runtime.',
      };
    }
    return mod.searchStreams(query, serviceKey, limit);
  },
};

export function validateExtractedHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) {
    return null;
  }
  try {
    return parseAndValidateHttpsUrl(raw).toString();
  } catch {
    return null;
  }
}
