import { type NativeModule, requireOptionalNativeModule } from 'expo-modules-core';

export type NativeExtractorServiceKey =
  'youtube' | 'soundcloud' | 'dailymotion' | 'bandcamp' | 'peertube' | 'mediaccc';

export interface NativeExtractedStreamResult {
  readonly ok: boolean;
  readonly serviceKey: string | null;
  readonly contentId: string | null;
  readonly canonicalUrl: string | null;
  readonly title: string | null;
  readonly artist: string | null;
  readonly thumbnailUrl: string | null;
  readonly durationMs: number | null;
  readonly streamUrl: string | null;
  readonly mimeType: string | null;
  readonly bitrateKbps: number | null;
  readonly deliveryMethod: string | null;
  readonly expiresAtIso: string | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
}

export interface NativeExtractorSearchItem {
  readonly serviceKey: string;
  readonly contentId: string | null;
  readonly url: string;
  readonly title: string;
  readonly artist: string | null;
  readonly thumbnailUrl: string | null;
  readonly durationMs: number | null;
}

export interface NativeExtractorSearchResult {
  readonly ok: boolean;
  readonly serviceKey: string;
  readonly items: readonly NativeExtractorSearchItem[];
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
}

export interface OmniMusicExtractorNativeModule extends NativeModule {
  isAvailable(): boolean;
  getSupportedServices(): readonly string[];
  extractAudioStream(url: string): Promise<NativeExtractedStreamResult>;
  searchStreams(
    query: string,
    serviceKey: NativeExtractorServiceKey,
    limit: number,
  ): Promise<NativeExtractorSearchResult>;
}

export function getOmniMusicExtractorModule(): OmniMusicExtractorNativeModule | null {
  return requireOptionalNativeModule<OmniMusicExtractorNativeModule>('OmniMusicExtractor');
}
