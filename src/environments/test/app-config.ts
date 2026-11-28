import type { AppEnvironmentConfig } from '@/environments/types';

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
  updateChannel: {
    enabled: false,
    manifestUrl: null,
  },
};
