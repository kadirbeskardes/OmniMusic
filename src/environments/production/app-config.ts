import type { AppEnvironmentConfig } from '@/environments/types';

/**
 * Build-time configuration for the `release` (production) environment.
 * Update manifest URL will be set in Phase 4 once the release host is configured.
 */
export const appEnvironmentConfig: AppEnvironmentConfig = {
  variant: 'production',
  appLabel: 'OmniMusic',
  applicationId: 'com.omnimusic.app',
  databaseName: 'omnimusic.db',
  logLevel: 'warn',
  debugToolsEnabled: false,
  allowMockServices: false,
  updateChannel: {
    enabled: false,
    manifestUrl: null,
  },
};
