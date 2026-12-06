import type { UpdateEvaluation, UpdateManifest, UpdaterErrorCode } from '@/types/updater';

export const SUPPORTED_MANIFEST_SCHEMA_VERSION = 1;
export const MAX_ALLOWED_APK_BYTES = 250 * 1024 * 1024;
export const MAX_MANIFEST_JSON_BYTES = 64 * 1024;
export const MAX_RELEASE_NOTES_ITEMS = 20;
export const MAX_RELEASE_NOTE_CHARS = 500;
const MAX_URL_LENGTH = 2048;
const MAX_APK_FILENAME_LENGTH = 128;

const HEX64_PATTERN = /^[0-9a-f]{64}$/;
const SAFE_APK_FILENAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.apk$/;
const CONTROL_CHARS_PATTERN = /[\u0000-\u001f\u007f]/;
const CONTROL_CHARS_GLOBAL = /[\u0000-\u001f\u007f]/g;
const DNS_HOST_PATTERN = /^[a-z0-9.-]+$/;
const DNS_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const ALPHA_TLD_PATTERN = /^[a-z]{2,24}$/;
const NUMERIC_OR_HEX_LABEL_PATTERN = /^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i;
const STRICT_ISO_8601_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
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

export class UpdateValidationError extends Error {
  readonly code: UpdaterErrorCode;

  constructor(code: UpdaterErrorCode, message: string) {
    super(message);
    this.name = 'UpdateValidationError';
    this.code = code;
  }
}

export function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}

function hasPrototypePollutionKey(obj: Record<string, unknown>): boolean {
  return Object.keys(obj).some((key) => PROTOTYPE_POLLUTION_KEYS.has(key));
}

function asPlainObject(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const obj = value as Record<string, unknown>;
  if (hasPrototypePollutionKey(obj)) {
    throw new UpdateValidationError('INVALID_MANIFEST', 'Disallowed prototype key in manifest.');
  }
  return obj;
}

function readNonEmptyString(obj: Record<string, unknown>, key: string): string {
  const value = obj[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new UpdateValidationError('INVALID_MANIFEST', `Missing or invalid field: ${key}`);
  }
  const trimmed = value.trim();
  if (CONTROL_CHARS_PATTERN.test(trimmed)) {
    throw new UpdateValidationError('INVALID_MANIFEST', `Control characters disallowed in ${key}`);
  }
  return trimmed;
}

function readPositiveSafeInteger(
  obj: Record<string, unknown>,
  key: string,
  errorCode: UpdaterErrorCode = 'INVALID_MANIFEST',
): number {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new UpdateValidationError(errorCode, `Invalid positive integer field: ${key}`);
  }
  return value;
}

export function normalizeHexSha256(value: string): string | null {
  const cleaned = value.trim().replace(/:/g, '').toLowerCase();
  return HEX64_PATTERN.test(cleaned) ? cleaned : null;
}

export function isBlockedUpdaterHostname(rawHost: string): boolean {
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

export function validateHttpsApkUrl(rawUrl: string, allowedHosts?: readonly string[]): string {
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_URL_LENGTH ||
    CONTROL_CHARS_PATTERN.test(trimmed) ||
    trimmed.includes('\\')
  ) {
    throw new UpdateValidationError('INSECURE_URL', 'Malformed or oversized URL.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new UpdateValidationError('INSECURE_URL', 'Malformed APK URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new UpdateValidationError('INSECURE_URL', 'Only HTTPS APK URLs are allowed.');
  }

  if (parsed.username || parsed.password) {
    throw new UpdateValidationError('INSECURE_URL', 'APK URL must not contain credentials.');
  }

  if (parsed.port !== '' && parsed.port !== '443') {
    throw new UpdateValidationError('INSECURE_URL', 'Only standard HTTPS port 443 is allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (isBlockedUpdaterHostname(hostname)) {
    throw new UpdateValidationError('DISALLOWED_HOST', `Blocked local or IP host: ${hostname}`);
  }

  if (allowedHosts && allowedHosts.length > 0) {
    const isAllowed = allowedHosts.some((host) => {
      const normalizedHost = host.trim().toLowerCase();
      return (
        normalizedHost.length > 0 &&
        !isBlockedUpdaterHostname(normalizedHost) &&
        (hostname === normalizedHost || hostname.endsWith(`.${normalizedHost}`))
      );
    });
    if (!isAllowed) {
      throw new UpdateValidationError('DISALLOWED_HOST', `Disallowed APK host: ${hostname}`);
    }
  }

  return parsed.toString();
}

export function validateManifestUrl(rawUrl: string): string {
  return validateHttpsApkUrl(rawUrl);
}

export function validateSafeApkFileName(rawName: string): string {
  const trimmed = rawName.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_APK_FILENAME_LENGTH ||
    trimmed.startsWith('.') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    CONTROL_CHARS_PATTERN.test(trimmed) ||
    !SAFE_APK_FILENAME_PATTERN.test(trimmed)
  ) {
    throw new UpdateValidationError('INVALID_FILENAME', `Unsafe APK filename: ${rawName}`);
  }
  return trimmed;
}

export interface ValidateManifestOptions {
  readonly expectedAppId: string;
  readonly currentAndroidSdk?: number;
  readonly allowedApkHosts?: readonly string[];
  readonly pinnedCertSha256?: string | null;
}

/**
 * Validates raw update manifest JSON strictly against the OmniMusic manifest contract.
 */
export function validateUpdateManifest(
  raw: unknown,
  options: ValidateManifestOptions,
): UpdateManifest {
  const root = asPlainObject(raw);
  if (!root) {
    throw new UpdateValidationError('INVALID_MANIFEST', 'Manifest must be a JSON object.');
  }

  const schemaVersion = root.schemaVersion;
  if (typeof schemaVersion !== 'number' || !Number.isSafeInteger(schemaVersion)) {
    throw new UpdateValidationError('INVALID_MANIFEST', 'Invalid manifest schemaVersion.');
  }
  if (schemaVersion !== SUPPORTED_MANIFEST_SCHEMA_VERSION) {
    throw new UpdateValidationError(
      'UNSUPPORTED_SCHEMA',
      `Unsupported manifest schemaVersion: ${schemaVersion}`,
    );
  }

  const appId = readNonEmptyString(root, 'appId');
  if (appId !== options.expectedAppId) {
    throw new UpdateValidationError(
      'APP_ID_MISMATCH',
      `Manifest appId ${appId} does not match ${options.expectedAppId}.`,
    );
  }

  const versionName = readNonEmptyString(root, 'versionName');
  const versionCode = readPositiveSafeInteger(root, 'versionCode');
  const minimumSupportedVersionCode = readPositiveSafeInteger(root, 'minimumSupportedVersionCode');
  if (minimumSupportedVersionCode > versionCode) {
    throw new UpdateValidationError(
      'INVALID_MANIFEST',
      'minimumSupportedVersionCode cannot exceed versionCode.',
    );
  }

  if (typeof root.mandatory !== 'boolean') {
    throw new UpdateValidationError('INVALID_MANIFEST', 'Missing boolean field: mandatory');
  }
  const mandatory = root.mandatory;

  const publishedAt = readNonEmptyString(root, 'publishedAt');
  if (!STRICT_ISO_8601_PATTERN.test(publishedAt) || Number.isNaN(Date.parse(publishedAt))) {
    throw new UpdateValidationError('INVALID_MANIFEST', 'Invalid publishedAt ISO-8601 timestamp.');
  }

  const minimumAndroidSdk = readPositiveSafeInteger(root, 'minimumAndroidSdk');
  if (minimumAndroidSdk < 24) {
    throw new UpdateValidationError('INVALID_MANIFEST', 'minimumAndroidSdk cannot be below 24.');
  }
  if (options.currentAndroidSdk !== undefined && options.currentAndroidSdk < minimumAndroidSdk) {
    throw new UpdateValidationError(
      'UNSUPPORTED_ANDROID_SDK',
      `Device SDK ${options.currentAndroidSdk} is below required ${minimumAndroidSdk}.`,
    );
  }

  const apkObj = asPlainObject(root.apk);
  if (!apkObj) {
    throw new UpdateValidationError('INVALID_MANIFEST', 'Missing apk object.');
  }

  const url = validateHttpsApkUrl(readNonEmptyString(apkObj, 'url'), options.allowedApkHosts);
  const fileName = validateSafeApkFileName(readNonEmptyString(apkObj, 'fileName'));
  const sizeBytes = readPositiveSafeInteger(apkObj, 'sizeBytes', 'SIZE_OUT_OF_RANGE');
  if (sizeBytes > MAX_ALLOWED_APK_BYTES) {
    throw new UpdateValidationError(
      'SIZE_OUT_OF_RANGE',
      `APK sizeBytes ${sizeBytes} exceeds maximum allowed ${MAX_ALLOWED_APK_BYTES}.`,
    );
  }

  const sha256 = normalizeHexSha256(readNonEmptyString(apkObj, 'sha256'));
  if (!sha256) {
    throw new UpdateValidationError('INVALID_MANIFEST', 'Invalid apk.sha256 digest.');
  }

  const signingCertificateSha256 = normalizeHexSha256(
    readNonEmptyString(apkObj, 'signingCertificateSha256'),
  );
  if (!signingCertificateSha256) {
    throw new UpdateValidationError(
      'INVALID_MANIFEST',
      'Invalid apk.signingCertificateSha256 fingerprint.',
    );
  }

  if (options.pinnedCertSha256) {
    const expectedPinned = normalizeHexSha256(options.pinnedCertSha256);
    if (!expectedPinned || !constantTimeEqual(signingCertificateSha256, expectedPinned)) {
      throw new UpdateValidationError(
        'CERTIFICATE_MISMATCH',
        'Manifest signingCertificateSha256 does not match pinned release certificate.',
      );
    }
  }

  if (!Array.isArray(root.releaseNotes)) {
    throw new UpdateValidationError('INVALID_MANIFEST', 'Missing array field: releaseNotes');
  }
  const releaseNotes: string[] = [];
  for (const item of root.releaseNotes) {
    if (typeof item !== 'string') {
      throw new UpdateValidationError('INVALID_MANIFEST', 'releaseNotes must contain strings.');
    }
    const sanitized = item.replace(CONTROL_CHARS_GLOBAL, ' ').trim();
    if (sanitized.length > 0) {
      releaseNotes.push(sanitized.slice(0, MAX_RELEASE_NOTE_CHARS));
    }
    if (releaseNotes.length >= MAX_RELEASE_NOTES_ITEMS) {
      break;
    }
  }

  return {
    schemaVersion,
    appId,
    versionName,
    versionCode,
    minimumSupportedVersionCode,
    mandatory,
    publishedAt,
    apk: {
      url,
      fileName,
      sizeBytes,
      sha256,
      signingCertificateSha256,
    },
    releaseNotes,
    minimumAndroidSdk,
  };
}

export function evaluateUpdateManifest(
  manifest: UpdateManifest,
  localVersionCode: number,
): UpdateEvaluation {
  if (manifest.versionCode < localVersionCode) {
    return {
      kind: 'downgradeRejected',
      manifest,
    };
  }
  if (manifest.versionCode === localVersionCode) {
    return {
      kind: 'upToDate',
      manifest,
    };
  }
  return {
    kind: 'updateAvailable',
    manifest,
    isMandatory: manifest.mandatory || localVersionCode < manifest.minimumSupportedVersionCode,
  };
}
