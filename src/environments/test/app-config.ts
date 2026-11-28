import type { AppEnvironmentConfig } from '@/environments/types';
import { resolveUpdateChannelConfig } from '@/environments/updateConfig';

/**
 * Build-time configuration for the `main` (test) environment.
 */
export const appEnvironmentConfig: AppEnvironmentConfig = {
  variant: 'test',
  appLabel: 'OmniMusic Test',
  applicationId: 'com.omnimusic.app.dev',
  databaseName: 'omnimusic-test.db',
  logLevel: 'debug',
  debugToolsEnabled: true,
  allowMockServices: true,
  updateChannel: resolveUpdateChannelConfig(
    process.env.EXPO_PUBLIC_TEST_UPDATE_MANIFEST_URL,
    process.env.EXPO_PUBLIC_TEST_UPDATE_CERT_SHA256,
  ),
};
