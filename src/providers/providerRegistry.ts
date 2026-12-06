import { STRINGS } from '@/constants/strings';
import { audiusOfficialProvider, searchAudiusTracks } from '@/providers/audiusOfficialProvider';
import { dailymotionOfficialProvider } from '@/providers/dailymotionOfficialProvider';
import { directAudioUrlProvider } from '@/providers/directAudioUrlProvider';
import {
  internetArchiveProvider,
  searchInternetArchiveAudio,
} from '@/providers/internetArchiveProvider';
import { oembedCatalogProvider } from '@/providers/oembedCatalogProvider';
import { rssAudioFeedProvider } from '@/providers/rssAudioFeedProvider';
import { soundcloudOfficialProvider } from '@/providers/soundcloudOfficialProvider';
import type {
  MediaProvider,
  OpenCatalogSearchResponse,
  OpenCatalogSearchSource,
  ProviderCapabilities,
  ProviderDiagnosticEvent,
  ProviderErrorCode,
  ProviderResolveOptions,
  ProviderResult,
} from '@/providers/types';
import {
  parseAndValidateHttpsUrl,
  ProviderUrlError,
  redactSensitiveUrl,
} from '@/providers/urlSecurity';
import { youtubeOfficialProvider } from '@/providers/youtubeOfficialProvider';

const MAX_DIAGNOSTIC_EVENTS = 20;

const UNSUPPORTED_CAPABILITIES: ProviderCapabilities = {
  canResolveMetadata: false,
  canUseOfficialPlayback: false,
  canPlayDirectStream: false,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: false,
};

const SPECIALIZED_PROVIDERS: readonly MediaProvider[] = [
  youtubeOfficialProvider,
  soundcloudOfficialProvider,
  dailymotionOfficialProvider,
  audiusOfficialProvider,
  internetArchiveProvider,
  directAudioUrlProvider,
  rssAudioFeedProvider,
];

const REGISTERED_PROVIDERS: readonly MediaProvider[] = [
  ...SPECIALIZED_PROVIDERS,
  oembedCatalogProvider,
];

const diagnosticBuffer: ProviderDiagnosticEvent[] = [];
let diagnosticCounter = 0;

function recordDiagnostic(event: Omit<ProviderDiagnosticEvent, 'id' | 'timestampIso'>): void {
  diagnosticCounter += 1;
  diagnosticBuffer.unshift({
    ...event,
    id: `prov_diag_${diagnosticCounter}`,
    timestampIso: new Date().toISOString(),
  });
  if (diagnosticBuffer.length > MAX_DIAGNOSTIC_EVENTS) {
    diagnosticBuffer.length = MAX_DIAGNOSTIC_EVENTS;
  }
}

export function listMediaProviders(): readonly MediaProvider[] {
  return REGISTERED_PROVIDERS;
}

export function getRecentProviderDiagnostics(): readonly ProviderDiagnosticEvent[] {
  return [...diagnosticBuffer];
}

export function clearProviderDiagnostics(): void {
  diagnosticBuffer.length = 0;
}

export function findProviderForUrl(rawUrl: string): MediaProvider | null {
  for (const provider of SPECIALIZED_PROVIDERS) {
    if (provider.canHandle(rawUrl)) {
      return provider;
    }
  }
  return oembedCatalogProvider.canHandle(rawUrl) ? oembedCatalogProvider : null;
}

/**
 * Validates, normalizes, and resolves an external URL via the matching policy-compliant adapter,
 * falling back to unified oEmbed/OpenGraph metadata discovery for general HTTPS media pages.
 */
export async function resolveMediaSourceUrl(
  rawUrl: string,
  options?: ProviderResolveOptions,
): Promise<ProviderResult> {
  const startedAt = Date.now();
  const redacted = redactSensitiveUrl(rawUrl);

  let validatedUrl: URL;
  try {
    validatedUrl = parseAndValidateHttpsUrl(rawUrl);
  } catch (error) {
    const code = error instanceof ProviderUrlError ? error.code : 'INVALID_URL';
    const reason = STRINGS.providers.errors[code];
    const result: ProviderResult = {
      ok: false,
      providerId: 'unsupported',
      providerName: STRINGS.providers.unsupported.name,
      providerContentId: null,
      normalizedUrl: redacted,
      title: null,
      artist: null,
      thumbnailUrl: null,
      durationMs: null,
      playbackMode: 'unsupported',
      officialExternalUrl: null,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.unsupported.policySummary,
      reason,
      errorCode: code,
      httpStatus: null,
      capabilities: UNSUPPORTED_CAPABILITIES,
    };
    recordDiagnostic({
      providerId: result.providerId,
      playbackMode: result.playbackMode,
      redactedUrl: redacted,
      httpStatus: null,
      durationMs: Math.max(0, Date.now() - startedAt),
      errorCode: code,
    });
    return result;
  }

  const normalized = validatedUrl.toString();
  const provider = findProviderForUrl(normalized);

  if (!provider) {
    const result: ProviderResult = {
      ok: false,
      providerId: 'unsupported',
      providerName: STRINGS.providers.unsupported.name,
      providerContentId: null,
      normalizedUrl: normalized,
      title: null,
      artist: null,
      thumbnailUrl: null,
      durationMs: null,
      playbackMode: 'unsupported',
      officialExternalUrl: null,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.unsupported.policySummary,
      reason: STRINGS.providers.errors.UNSUPPORTED_PROVIDER,
      errorCode: 'UNSUPPORTED_PROVIDER',
      httpStatus: null,
      capabilities: UNSUPPORTED_CAPABILITIES,
    };
    recordDiagnostic({
      providerId: result.providerId,
      playbackMode: result.playbackMode,
      redactedUrl: redactSensitiveUrl(normalized),
      httpStatus: null,
      durationMs: Math.max(0, Date.now() - startedAt),
      errorCode: result.errorCode,
    });
    return result;
  }

  const resolved = await provider.resolve(normalized, options);
  recordDiagnostic({
    providerId: resolved.providerId,
    playbackMode: resolved.playbackMode,
    redactedUrl: redactSensitiveUrl(resolved.normalizedUrl),
    httpStatus: resolved.httpStatus,
    durationMs: Math.max(0, Date.now() - startedAt),
    errorCode: resolved.errorCode,
  });
  return resolved;
}

/**
 * Searches official open-API audio catalogs (Audius & Internet Archive) for native streamable tracks.
 */
export async function searchOpenMusicCatalogs(
  query: string,
  source: OpenCatalogSearchSource = 'all',
  options?: ProviderResolveOptions,
): Promise<OpenCatalogSearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { query: '', source, items: [], errors: [] };
  }

  const startedAt = Date.now();
  const tasks: Promise<{
    readonly providerId: 'audius_official' | 'internet_archive';
    readonly items: readonly ProviderResult[];
    readonly errorCode: ProviderErrorCode | null;
  }>[] = [];

  if (source === 'all' || source === 'audius_official') {
    tasks.push(
      searchAudiusTracks(trimmed, options).then((res) => ({
        providerId: 'audius_official' as const,
        ...res,
      })),
    );
  }
  if (source === 'all' || source === 'internet_archive') {
    tasks.push(
      searchInternetArchiveAudio(trimmed, options).then((res) => ({
        providerId: 'internet_archive' as const,
        ...res,
      })),
    );
  }

  const outcomes = await Promise.all(tasks);
  const items: ProviderResult[] = [];
  const errors: ProviderErrorCode[] = [];

  for (const outcome of outcomes) {
    items.push(...outcome.items);
    if (outcome.errorCode) {
      errors.push(outcome.errorCode);
    }
    recordDiagnostic({
      providerId: outcome.providerId,
      playbackMode: outcome.items.length > 0 ? 'authorized_stream' : 'unsupported',
      redactedUrl: `search://${outcome.providerId}?q=${encodeURIComponent(trimmed.slice(0, 40))}`,
      httpStatus: outcome.items[0]?.httpStatus ?? null,
      durationMs: Math.max(0, Date.now() - startedAt),
      errorCode: outcome.errorCode,
    });
  }

  return {
    query: trimmed,
    source,
    items,
    errors,
  };
}
