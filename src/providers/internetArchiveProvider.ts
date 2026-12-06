import { STRINGS } from '@/constants/strings';
import {
  fetchSafeMetadataJson,
  parseAndValidateHttpsUrl,
  sanitizeRemoteMetadataText,
} from '@/providers/urlSecurity';
import type {
  MediaProvider,
  ProviderCapabilities,
  ProviderResolveOptions,
  ProviderResult,
} from '@/providers/types';

const ARCHIVE_HOSTS = new Set(['archive.org', 'www.archive.org']);
const ARCHIVE_API_HOSTS = ['archive.org', 'www.archive.org'] as const;
const ARCHIVE_IDENTIFIER_PATTERN = /^[a-zA-Z0-9._-]{2,120}$/;
const SAFE_ARCHIVE_FILENAME_PATTERN =
  /^[a-zA-Z0-9][a-zA-Z0-9 ._()[\],'-]{0,180}\.(?:mp3|m4a|ogg|flac|wav|opus)$/i;

const AUDIO_EXTENSION_PRIORITY = ['.mp3', '.m4a', '.ogg', '.opus', '.flac', '.wav'] as const;

const ARCHIVE_CAPABILITIES: ProviderCapabilities = {
  canResolveMetadata: true,
  canUseOfficialPlayback: false,
  canPlayDirectStream: true,
  canDownloadAuthorizedMedia: false,
  requiresUserAuthentication: false,
};

function readObject(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function readStringOrFirstArrayItem(value: unknown): string | null {
  if (typeof value === 'string' && value.trim().length > 0) {
    return sanitizeRemoteMetadataText(value);
  }
  if (Array.isArray(value)) {
    const first = value.find((item) => typeof item === 'string' && item.trim().length > 0);
    if (typeof first === 'string') {
      return sanitizeRemoteMetadataText(first);
    }
  }
  return null;
}

function parseDurationToMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw * 1000);
  }
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number.parseFloat(trimmed);
    return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null;
  }
  const parts = trimmed.split(':').map((part) => Number.parseInt(part, 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) {
    return null;
  }
  if (parts.length === 2) {
    const [mins, secs] = parts;
    return ((mins ?? 0) * 60 + (secs ?? 0)) * 1000;
  }
  if (parts.length === 3) {
    const [hrs, mins, secs] = parts;
    return ((hrs ?? 0) * 3600 + (mins ?? 0) * 60 + (secs ?? 0)) * 1000;
  }
  return null;
}

function isSafeArchiveAudioFileName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    return false;
  }
  return SAFE_ARCHIVE_FILENAME_PATTERN.test(trimmed);
}

export function buildInternetArchiveStreamUrl(contentId: string): string | null {
  const slashIndex = contentId.indexOf('/');
  if (slashIndex <= 0) {
    return null;
  }
  const identifier = contentId.slice(0, slashIndex);
  const fileName = contentId.slice(slashIndex + 1);
  if (!ARCHIVE_IDENTIFIER_PATTERN.test(identifier) || !isSafeArchiveAudioFileName(fileName)) {
    return null;
  }
  return `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(fileName)}`;
}

export function buildInternetArchiveDetailsUrl(contentId: string): string | null {
  const identifier = contentId.split('/')[0] ?? '';
  if (!ARCHIVE_IDENTIFIER_PATTERN.test(identifier)) {
    return null;
  }
  return `https://archive.org/details/${encodeURIComponent(identifier)}`;
}

function extractArchiveIdentifier(parsed: URL): string | null {
  if (!ARCHIVE_HOSTS.has(parsed.hostname.toLowerCase())) {
    return null;
  }
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    return null;
  }
  const section = segments[0]?.toLowerCase();
  const identifier = segments[1] ?? '';
  if (
    (section === 'details' || section === 'download' || section === 'embed') &&
    ARCHIVE_IDENTIFIER_PATTERN.test(identifier)
  ) {
    return identifier;
  }
  return null;
}

interface ArchiveAudioFileChoice {
  readonly fileName: string;
  readonly title: string | null;
  readonly artist: string | null;
  readonly durationMs: number | null;
}

function pickPlayableAudioFiles(filesRaw: unknown): ArchiveAudioFileChoice[] {
  if (!Array.isArray(filesRaw)) {
    return [];
  }
  const candidates: { choice: ArchiveAudioFileChoice; priority: number }[] = [];
  for (const entry of filesRaw) {
    const fileObj = readObject(entry);
    const rawName = typeof fileObj?.name === 'string' ? fileObj.name.trim() : '';
    if (!isSafeArchiveAudioFileName(rawName)) {
      continue;
    }
    const lower = rawName.toLowerCase();
    const priority = AUDIO_EXTENSION_PRIORITY.findIndex((ext) => lower.endsWith(ext));
    if (priority < 0) {
      continue;
    }
    candidates.push({
      priority,
      choice: {
        fileName: rawName,
        title: readStringOrFirstArrayItem(fileObj?.title),
        artist: readStringOrFirstArrayItem(fileObj?.creator),
        durationMs: parseDurationToMs(fileObj?.length),
      },
    });
  }
  candidates.sort((a, b) => a.priority - b.priority);
  return candidates.slice(0, 15).map((item) => item.choice);
}

async function resolveArchiveIdentifier(
  identifier: string,
  options?: ProviderResolveOptions,
): Promise<ProviderResult> {
  const detailsUrl = `https://archive.org/details/${encodeURIComponent(identifier)}`;
  const metadataEndpoint = `https://archive.org/metadata/${encodeURIComponent(identifier)}`;
  const response = await fetchSafeMetadataJson(
    metadataEndpoint,
    options?.fetchFn,
    options?.timeoutMs,
    ARCHIVE_API_HOSTS,
  );

  if (!response.ok || !response.data) {
    return {
      ok: false,
      providerId: 'internet_archive',
      providerName: STRINGS.providers.internetArchive.name,
      providerContentId: null,
      normalizedUrl: detailsUrl,
      title: null,
      artist: null,
      thumbnailUrl: null,
      durationMs: null,
      playbackMode: 'unsupported',
      officialExternalUrl: detailsUrl,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.internetArchive.policySummary,
      reason:
        response.errorCode === 'TIMEOUT_OR_OFFLINE'
          ? STRINGS.providers.errors.TIMEOUT_OR_OFFLINE
          : STRINGS.providers.internetArchive.noAudioFilesReason,
      errorCode: response.errorCode ?? 'METADATA_UNAVAILABLE',
      httpStatus: response.httpStatus,
      capabilities: ARCHIVE_CAPABILITIES,
    };
  }

  const metaObj = readObject(response.data.metadata);
  const albumTitle = readStringOrFirstArrayItem(metaObj?.title) ?? identifier;
  const albumArtist = readStringOrFirstArrayItem(metaObj?.creator);
  const thumbnailUrl = `https://archive.org/services/img/${encodeURIComponent(identifier)}`;
  const audioChoices = pickPlayableAudioFiles(response.data.files);

  if (audioChoices.length === 0) {
    return {
      ok: false,
      providerId: 'internet_archive',
      providerName: STRINGS.providers.internetArchive.name,
      providerContentId: null,
      normalizedUrl: detailsUrl,
      title: albumTitle,
      artist: albumArtist,
      thumbnailUrl,
      durationMs: null,
      playbackMode: 'unsupported',
      officialExternalUrl: detailsUrl,
      streamUrl: null,
      expiresAt: null,
      policySummary: STRINGS.providers.internetArchive.policySummary,
      reason: STRINGS.providers.internetArchive.noAudioFilesReason,
      errorCode: 'METADATA_UNAVAILABLE',
      httpStatus: response.httpStatus,
      capabilities: ARCHIVE_CAPABILITIES,
    };
  }

  const mappedItems: ProviderResult[] = audioChoices.map((choice) => {
    const contentId = `${identifier}/${choice.fileName}`;
    const streamUrl = buildInternetArchiveStreamUrl(contentId);
    return {
      ok: true,
      providerId: 'internet_archive',
      providerName: STRINGS.providers.internetArchive.name,
      providerContentId: contentId,
      normalizedUrl: detailsUrl,
      title: choice.title ?? choice.fileName.replace(/\.[^.]+$/, ''),
      artist: choice.artist ?? albumArtist,
      thumbnailUrl,
      durationMs: choice.durationMs,
      playbackMode: 'authorized_stream',
      officialExternalUrl: detailsUrl,
      streamUrl,
      expiresAt: null,
      policySummary: STRINGS.providers.internetArchive.policySummary,
      reason: null,
      errorCode: null,
      httpStatus: response.httpStatus,
      capabilities: ARCHIVE_CAPABILITIES,
    };
  });

  const primary = mappedItems[0]!;
  return {
    ...primary,
    title: audioChoices.length === 1 ? primary.title : albumTitle,
    items: mappedItems.length > 1 ? mappedItems : undefined,
  };
}

/**
 * Searches public Creative Commons / open-license audio items on Internet Archive's official API.
 */
export async function searchInternetArchiveAudio(
  query: string,
  options?: ProviderResolveOptions,
): Promise<{
  readonly items: readonly ProviderResult[];
  readonly errorCode: ProviderResult['errorCode'];
}> {
  const safeQuery = query.replace(/["\\():]/g, ' ').trim();
  if (!safeQuery) {
    return { items: [], errorCode: null };
  }

  const luceneQuery = `mediatype:(audio) AND (${safeQuery})`;
  const endpoint =
    `https://archive.org/advancedsearch.php?q=${encodeURIComponent(luceneQuery)}` +
    '&fl[]=identifier&fl[]=title&fl[]=creator&rows=6&output=json';

  const response = await fetchSafeMetadataJson(
    endpoint,
    options?.fetchFn,
    options?.timeoutMs,
    ARCHIVE_API_HOSTS,
  );

  const body = readObject(response.data?.response);
  const docs = Array.isArray(body?.docs) ? body.docs : null;
  if (!response.ok || !docs) {
    return { items: [], errorCode: response.errorCode ?? 'METADATA_UNAVAILABLE' };
  }

  const identifiers: string[] = [];
  for (const doc of docs) {
    const record = readObject(doc);
    const id = typeof record?.identifier === 'string' ? record.identifier.trim() : '';
    if (ARCHIVE_IDENTIFIER_PATTERN.test(id)) {
      identifiers.push(id);
    }
  }

  const settled = await Promise.allSettled(
    identifiers.slice(0, 5).map((id) => resolveArchiveIdentifier(id, options)),
  );

  const items: ProviderResult[] = [];
  for (const outcome of settled) {
    if (outcome.status === 'fulfilled' && outcome.value.ok && outcome.value.streamUrl) {
      items.push(outcome.value);
    }
  }

  return { items, errorCode: null };
}

export const internetArchiveProvider: MediaProvider = {
  id: 'internet_archive',
  displayName: STRINGS.providers.internetArchive.name,
  policyNote: STRINGS.providers.internetArchive.policySummary,

  canHandle(url: string): boolean {
    try {
      const parsed = parseAndValidateHttpsUrl(url);
      return extractArchiveIdentifier(parsed) !== null;
    } catch {
      return false;
    }
  },

  getCapabilities(): ProviderCapabilities {
    return ARCHIVE_CAPABILITIES;
  },

  async resolve(url: string, options?: ProviderResolveOptions): Promise<ProviderResult> {
    const parsed = parseAndValidateHttpsUrl(url);
    const identifier = extractArchiveIdentifier(parsed);
    if (!identifier) {
      return {
        ok: false,
        providerId: 'internet_archive',
        providerName: STRINGS.providers.internetArchive.name,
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
        policySummary: STRINGS.providers.internetArchive.policySummary,
        reason: STRINGS.providers.internetArchive.invalidItemReason,
        errorCode: 'INVALID_URL',
        httpStatus: null,
        capabilities: ARCHIVE_CAPABILITIES,
      };
    }

    return resolveArchiveIdentifier(identifier, options);
  },
};
