import type { UpdateChannelConfig } from '@/environments/types';
import { isBlockedUpdaterHostname } from '@/services/updater/manifestValidator';

const HEX64_PATTERN = /^[0-9a-f]{64}$/i;
const CONTROL_CHARS_PATTERN = /[\u0000-\u001f\u007f]/;

export const DEFAULT_ALLOWED_APK_HOSTS: readonly string[] = [
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
];

function isValidHttpsChannelUrl(raw: string): boolean {
  if (!raw || raw.length > 2048 || CONTROL_CHARS_PATTERN.test(raw) || raw.includes('\\')) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return false;
  }
  if (parsed.port !== '' && parsed.port !== '443') {
    return false;
  }
  return !isBlockedUpdaterHostname(parsed.hostname);
}

/**
 * Resolves build-time update channel config without inventing placeholder URLs or hashes.
 */
export function resolveUpdateChannelConfig(
  rawUrl: string | undefined,
  rawCertSha256: string | undefined,
): UpdateChannelConfig {
  const trimmedUrl = rawUrl?.trim() ?? '';
  const normalizedCert = rawCertSha256?.trim().replace(/:/g, '').toLowerCase() ?? '';
  const hasHttpsUrl = isValidHttpsChannelUrl(trimmedUrl);
  const hasValidCert = HEX64_PATTERN.test(normalizedCert);

  return {
    enabled: hasHttpsUrl && hasValidCert,
    manifestUrl: hasHttpsUrl ? trimmedUrl : null,
    pinnedCertSha256: hasValidCert ? normalizedCert : null,
    allowedApkHosts: DEFAULT_ALLOWED_APK_HOSTS,
  };
}
