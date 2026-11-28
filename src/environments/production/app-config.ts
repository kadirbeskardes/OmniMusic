import type { AppEnvironmentConfig } from '@/environments/types';
import { resolveUpdateChannelConfig } from '@/environments/updateConfig';

/**
 * Build-time configuration for the `release` (production) environment.
 */
export const appEnvironmentConfig: AppEnvironmentConfig = {
  variant: 'production',
  appLabel: 'OmniMusic',
  applicationId: 'com.omnimusic.app',
  databaseName: 'omnimusic.db',
  logLevel: 'warn',
  debugToolsEnabled: false,
  allowMockServices: false,
  updateChannel: resolveUpdateChannelConfig(
    process.env.EXPO_PUBLIC_UPDATE_MANIFEST_URL,
    process.env.EXPO_PUBLIC_UPDATE_CERT_SHA256,
  ),
};
