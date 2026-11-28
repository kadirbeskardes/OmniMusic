import type { UpdateChannelConfig } from '@/environments/types';

const HEX64_PATTERN = /^[0-9a-f]{64}$/i;

export const DEFAULT_ALLOWED_APK_HOSTS: readonly string[] = [
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
];

/**
 * Resolves build-time update channel config without inventing placeholder URLs or hashes.
 */
export function resolveUpdateChannelConfig(
  rawUrl: string | undefined,
  rawCertSha256: string | undefined,
): UpdateChannelConfig {
  const trimmedUrl = rawUrl?.trim() ?? '';
  const normalizedCert = rawCertSha256?.trim().replace(/:/g, '').toLowerCase() ?? '';
  const hasHttpsUrl = trimmedUrl.startsWith('https://');
  const hasValidCert = HEX64_PATTERN.test(normalizedCert);

  return {
    enabled: hasHttpsUrl && hasValidCert,
    manifestUrl: hasHttpsUrl ? trimmedUrl : null,
    pinnedCertSha256: hasValidCert ? normalizedCert : null,
    allowedApkHosts: DEFAULT_ALLOWED_APK_HOSTS,
  };
}
