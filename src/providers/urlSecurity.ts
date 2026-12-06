import type { ProviderErrorCode } from '@/providers/types';

export const MAX_PROVIDER_URL_LENGTH = 2048;
export const DEFAULT_PROVIDER_TIMEOUT_MS = 6_000;
export const MAX_PROVIDER_METADATA_BYTES = 64 * 1024;
export const MAX_PROVIDER_DOCUMENT_BYTES = 256 * 1024;

const CONTROL_CHARS_PATTERN = /[\u0000-\u001f\u007f]/;
const CONTROL_CHARS_GLOBAL = /[\u0000-\u001f\u007f]/g;
const DNS_HOST_PATTERN = /^[a-z0-9.-]+$/;
const DNS_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const ALPHA_TLD_PATTERN = /^[a-z]{2,24}$/;
const NUMERIC_OR_HEX_LABEL_PATTERN = /^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i;
const PROTOTYPE_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.home.arpa',
  '.lan',
  '.corp',
  '.intranet',
] as const;

const SENSITIVE_QUERY_TOKENS = [
  'token',
  'key',
  'sig',
  'auth',
  'pass',
  'secret',
  'cookie',
  'session',
  'credential',
  'expires',
  'x-amz-',
  'x-goog-',
] as const;

export class ProviderUrlError extends Error {
  readonly code: Extract<
    ProviderErrorCode,
    'EMPTY_URL' | 'INVALID_URL' | 'INSECURE_URL' | 'BLOCKED_HOST'
  >;

  constructor(
    code: Extract<ProviderErrorCode, 'EMPTY_URL' | 'INVALID_URL' | 'INSECURE_URL' | 'BLOCKED_HOST'>,
    message: string,
  ) {
    super(message);
    this.name = 'ProviderUrlError';
    this.code = code;
  }
}

export function isBlockedProviderHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase();
  if (
    !host ||
    host.length > 253 ||
    host.startsWith('.') ||
    host.endsWith('.') ||
    host.includes('..') ||
    host.includes(':') ||
    host.startsWith('[') ||
    host.endsWith(']') ||
    !DNS_HOST_PATTERN.test(host)
  ) {
    return true;
  }
  if (host === 'localhost' || BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return true;
  }
  const labels = host.split('.');
  if (labels.length < 2) {
    return true;
  }
  if (labels.some((label) => label.startsWith('xn--') || !DNS_LABEL_PATTERN.test(label))) {
    return true;
  }
  if (labels.every((label) => NUMERIC_OR_HEX_LABEL_PATTERN.test(label))) {
    return true;
  }
  const tld = labels[labels.length - 1] ?? '';
  if (!ALPHA_TLD_PATTERN.test(tld)) {
    return true;
  }
  return false;
}

/**
 * Strictly validates an external source URL against scheme, credential, port, and SSRF attacks.
 */
export function parseAndValidateHttpsUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ProviderUrlError('EMPTY_URL', 'Source URL cannot be empty.');
  }
  if (
    trimmed.length > MAX_PROVIDER_URL_LENGTH ||
    CONTROL_CHARS_PATTERN.test(trimmed) ||
    trimmed.includes('\\')
  ) {
    throw new ProviderUrlError('INVALID_URL', 'Source URL contains invalid characters or length.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ProviderUrlError('INVALID_URL', 'Malformed source URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new ProviderUrlError('INSECURE_URL', 'Only HTTPS source URLs are permitted.');
  }

  if (parsed.username || parsed.password) {
    throw new ProviderUrlError('INSECURE_URL', 'Embedded credentials in URLs are rejected.');
  }

  if (parsed.port !== '' && parsed.port !== '443') {
    throw new ProviderUrlError('INSECURE_URL', 'Only standard HTTPS port 443 is permitted.');
  }

  if (isBlockedProviderHostname(parsed.hostname)) {
    throw new ProviderUrlError(
      'BLOCKED_HOST',
      `Blocked private, local, or IP-literal host: ${parsed.hostname}`,
    );
  }

  return parsed;
}

/**
 * Masks sensitive query parameters, fragments, and credentials before displaying or logging URLs.
 */
export function redactSensitiveUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return '';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '[invalid-url]';
  }

  parsed.username = '';
  parsed.password = '';
  if (parsed.hash) {
    parsed.hash = '';
  }

  const keys = Array.from(parsed.searchParams.keys());
  for (const key of keys) {
    const lowerKey = key.toLowerCase();
    const isSensitive = SENSITIVE_QUERY_TOKENS.some((token) => lowerKey.includes(token));
    if (isSensitive) {
      parsed.searchParams.set(key, 'REDACTED');
    }
  }

  const output = parsed.toString();
  return output.length > 200 ? `${output.slice(0, 197)}...` : output;
}

export interface SafeJsonFetchResult {
  readonly ok: boolean;
  readonly httpStatus: number | null;
  readonly data: Record<string, unknown> | null;
  readonly errorCode: ProviderErrorCode | null;
}

function isHostInAllowlist(hostname: string, allowlist: readonly string[]): boolean {
  const normalized = hostname.trim().toLowerCase();
  return allowlist.some((candidate) => {
    const target = candidate.trim().toLowerCase();
    return target.length > 0 && (normalized === target || normalized.endsWith(`.${target}`));
  });
}

export interface SafeTextFetchResult {
  readonly ok: boolean;
  readonly httpStatus: number | null;
  readonly contentType: string;
  readonly finalUrl: string | null;
  readonly text: string | null;
  readonly errorCode: ProviderErrorCode | null;
}

export interface SafeTextFetchOptions {
  readonly fetchFn?: typeof fetch;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly accept?: string;
  readonly allowedResponseHosts?: readonly string[];
}

/**
 * Strips ASCII control characters and collapses excessive whitespace in untrusted remote metadata.
 */
export function sanitizeRemoteMetadataText(value: string, maxLength: number = 200): string {
  return value.replace(CONTROL_CHARS_GLOBAL, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/**
 * Safely decodes common HTML/XML entities from OpenGraph, oEmbed, or RSS text nodes.
 */
export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (_match, hex: string) => {
      const codePoint = Number.parseInt(hex, 16);
      return Number.isFinite(codePoint) && codePoint >= 32 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : '';
    })
    .replace(/&#(\d{1,7});/g, (_match, dec: string) => {
      const codePoint = Number.parseInt(dec, 10);
      return Number.isFinite(codePoint) && codePoint >= 32 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : '';
    });
}

/**
 * Fetches an HTML/XML/JSON text document over strictly validated HTTPS with SSRF redirect checks and size cap.
 */
export async function fetchSafeTextDocument(
  url: string,
  options: SafeTextFetchOptions = {},
): Promise<SafeTextFetchResult> {
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_PROVIDER_DOCUMENT_BYTES;
  const accept = options.accept ?? 'text/html, application/xml, application/rss+xml, text/xml';

  let validatedUrl: URL;
  try {
    validatedUrl = parseAndValidateHttpsUrl(url);
  } catch (error) {
    return {
      ok: false,
      httpStatus: null,
      contentType: '',
      finalUrl: null,
      text: null,
      errorCode: error instanceof ProviderUrlError ? error.code : 'INVALID_URL',
    };
  }

  if (
    options.allowedResponseHosts &&
    options.allowedResponseHosts.length > 0 &&
    !isHostInAllowlist(validatedUrl.hostname, options.allowedResponseHosts)
  ) {
    return {
      ok: false,
      httpStatus: null,
      contentType: '',
      finalUrl: null,
      text: null,
      errorCode: 'BLOCKED_HOST',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(validatedUrl.toString(), {
      method: 'GET',
      headers: {
        Accept: accept,
      },
      signal: controller.signal,
    });

    let resolvedFinalUrl = validatedUrl.toString();
    if (typeof response.url === 'string' && response.url.trim().length > 0) {
      const parsedFinal = parseAndValidateHttpsUrl(response.url);
      if (
        options.allowedResponseHosts &&
        options.allowedResponseHosts.length > 0 &&
        !isHostInAllowlist(parsedFinal.hostname, options.allowedResponseHosts)
      ) {
        return {
          ok: false,
          httpStatus: response.status,
          contentType: '',
          finalUrl: null,
          text: null,
          errorCode: 'BLOCKED_HOST',
        };
      }
      resolvedFinalUrl = parsedFinal.toString();
    }

    const contentType = response.headers?.get?.('content-type')?.toLowerCase() ?? '';
    if (!response.ok) {
      return {
        ok: false,
        httpStatus: response.status,
        contentType,
        finalUrl: resolvedFinalUrl,
        text: null,
        errorCode: 'METADATA_UNAVAILABLE',
      };
    }

    const bodyText = typeof response.text === 'function' ? await response.text() : '';
    const boundedText = bodyText.length > maxBytes ? bodyText.slice(0, maxBytes) : bodyText;

    return {
      ok: true,
      httpStatus: response.status,
      contentType,
      finalUrl: resolvedFinalUrl,
      text: boundedText,
      errorCode: null,
    };
  } catch (error) {
    if (error instanceof ProviderUrlError) {
      return {
        ok: false,
        httpStatus: null,
        contentType: '',
        finalUrl: null,
        text: null,
        errorCode: error.code,
      };
    }
    return {
      ok: false,
      httpStatus: null,
      contentType: '',
      finalUrl: null,
      text: null,
      errorCode: 'TIMEOUT_OR_OFFLINE',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches JSON metadata over validated HTTPS with timeout, redirect host pinning, and body cap.
 */
export async function fetchSafeMetadataJson(
  url: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = DEFAULT_PROVIDER_TIMEOUT_MS,
  allowedResponseHosts?: readonly string[],
): Promise<SafeJsonFetchResult> {
  const validatedUrl = parseAndValidateHttpsUrl(url);
  if (
    allowedResponseHosts &&
    allowedResponseHosts.length > 0 &&
    !isHostInAllowlist(validatedUrl.hostname, allowedResponseHosts)
  ) {
    return {
      ok: false,
      httpStatus: null,
      data: null,
      errorCode: 'BLOCKED_HOST',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(validatedUrl.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (typeof response.url === 'string' && response.url.trim().length > 0) {
      const finalUrl = parseAndValidateHttpsUrl(response.url);
      if (
        allowedResponseHosts &&
        allowedResponseHosts.length > 0 &&
        !isHostInAllowlist(finalUrl.hostname, allowedResponseHosts)
      ) {
        return {
          ok: false,
          httpStatus: response.status,
          data: null,
          errorCode: 'BLOCKED_HOST',
        };
      }
    }

    if (!response.ok) {
      return {
        ok: false,
        httpStatus: response.status,
        data: null,
        errorCode: 'METADATA_UNAVAILABLE',
      };
    }

    const contentType = response.headers?.get?.('content-type')?.toLowerCase() ?? '';
    if (contentType.includes('text/html')) {
      return {
        ok: false,
        httpStatus: response.status,
        data: null,
        errorCode: 'METADATA_UNAVAILABLE',
      };
    }

    let rawData: unknown;
    if (typeof response.text === 'function') {
      const bodyText = await response.text();
      if (bodyText.length > MAX_PROVIDER_METADATA_BYTES) {
        return {
          ok: false,
          httpStatus: response.status,
          data: null,
          errorCode: 'METADATA_UNAVAILABLE',
        };
      }
      rawData = JSON.parse(bodyText) as unknown;
    } else {
      rawData = await response.json();
    }

    if (typeof rawData !== 'object' || rawData === null || Array.isArray(rawData)) {
      return {
        ok: false,
        httpStatus: response.status,
        data: null,
        errorCode: 'METADATA_UNAVAILABLE',
      };
    }

    const record = rawData as Record<string, unknown>;
    if (Object.keys(record).some((key) => PROTOTYPE_POLLUTION_KEYS.has(key))) {
      return {
        ok: false,
        httpStatus: response.status,
        data: null,
        errorCode: 'METADATA_UNAVAILABLE',
      };
    }

    return {
      ok: true,
      httpStatus: response.status,
      data: record,
      errorCode: null,
    };
  } catch (error) {
    if (error instanceof ProviderUrlError) {
      return {
        ok: false,
        httpStatus: null,
        data: null,
        errorCode: error.code,
      };
    }
    return {
      ok: false,
      httpStatus: null,
      data: null,
      errorCode: error instanceof SyntaxError ? 'METADATA_UNAVAILABLE' : 'TIMEOUT_OR_OFFLINE',
    };
  } finally {
    clearTimeout(timer);
  }
}
