import type { NativeExtractorBridge } from '@/providers/nativeExtractorBridge';

export type MediaProviderId =
  | 'youtube_official'
  | 'soundcloud_official'
  | 'dailymotion_official'
  | 'audius_official'
  | 'internet_archive'
  | 'rss_audio_feed'
  | 'direct_audio_url'
  | 'oembed_catalog'
  | 'unsupported';

export type ProviderPlaybackMode =
  'local_file' | 'authorized_stream' | 'extracted_stream' | 'unsupported';

export type ProviderErrorCode =
  | 'EMPTY_URL'
  | 'INVALID_URL'
  | 'INSECURE_URL'
  | 'BLOCKED_HOST'
  | 'URL_EXPIRED'
  | 'UNSUPPORTED_PROVIDER'
  | 'METADATA_UNAVAILABLE'
  | 'STREAM_UNAVAILABLE'
  | 'EXTRACTOR_UNAVAILABLE'
  | 'TIMEOUT_OR_OFFLINE';

export interface ProviderCapabilities {
  readonly canResolveMetadata: boolean;
  readonly canUseOfficialPlayback: boolean;
  readonly canPlayDirectStream: boolean;
  readonly canDownloadAuthorizedMedia: boolean;
  readonly requiresUserAuthentication: boolean;
}

export interface ProviderResolveOptions {
  readonly fetchFn?: typeof fetch;
  readonly timeoutMs?: number;
  readonly nowMs?: number;
  readonly extractorBridge?: NativeExtractorBridge;
}

export interface ProviderResult {
  readonly ok: boolean;
  readonly providerId: MediaProviderId;
  readonly providerName: string;
  readonly providerContentId: string | null;
  readonly normalizedUrl: string;
  readonly title: string | null;
  readonly artist: string | null;
  readonly thumbnailUrl: string | null;
  readonly durationMs: number | null;
  readonly playbackMode: ProviderPlaybackMode;
  readonly officialExternalUrl: string | null;
  readonly streamUrl: string | null;
  readonly expiresAt: string | null;
  readonly policySummary: string;
  readonly reason: string | null;
  readonly errorCode: ProviderErrorCode | null;
  readonly httpStatus: number | null;
  readonly capabilities: ProviderCapabilities;
  /**
   * Optional sub-items returned by multi-track feeds (e.g. RSS/Podcast audio feeds).
   */
  readonly items?: readonly ProviderResult[];
}

export type OpenCatalogSearchSource =
  | 'all'
  | 'youtube_official'
  | 'dailymotion_official'
  | 'soundcloud_official'
  | 'audius_official'
  | 'internet_archive';

export interface OpenCatalogSearchResponse {
  readonly query: string;
  readonly source: OpenCatalogSearchSource;
  readonly items: readonly ProviderResult[];
  readonly errors: readonly ProviderErrorCode[];
}

export interface MediaProvider {
  readonly id: Exclude<MediaProviderId, 'unsupported'>;
  readonly displayName: string;
  readonly policyNote: string;
  canHandle(url: string): boolean;
  getCapabilities(): ProviderCapabilities;
  resolve(url: string, options?: ProviderResolveOptions): Promise<ProviderResult>;
}

export interface ProviderDiagnosticEvent {
  readonly id: string;
  readonly providerId: MediaProviderId;
  readonly playbackMode: ProviderPlaybackMode;
  readonly redactedUrl: string;
  readonly httpStatus: number | null;
  readonly durationMs: number;
  readonly errorCode: ProviderErrorCode | null;
  readonly timestampIso: string;
}
