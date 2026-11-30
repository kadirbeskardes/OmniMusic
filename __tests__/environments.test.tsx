import type { ConfigContext } from 'expo/config';
import fs from 'fs';
import path from 'path';

import appConfigFactory from '../app.config';
import { appEnvironmentConfig as productionConfig } from '@/environments/production/app-config';
import { debugEntry as productionDebugEntry } from '@/environments/production/debug-entry';
import { appEnvironmentConfig as testConfig } from '@/environments/test/app-config';
import { debugEntry as testDebugEntry } from '@/environments/test/debug-entry';
import { resolveUpdateChannelConfig } from '@/environments/updateConfig';

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(async () => {}),
  createAudioPlaylist: jest.fn(() => ({
    loop: 'none',
    play: jest.fn(),
    pause: jest.fn(),
    skipTo: jest.fn(),
    seekTo: jest.fn(async () => {}),
    add: jest.fn(),
    insert: jest.fn(),
    remove: jest.fn(),
    clear: jest.fn(),
    destroy: jest.fn(),
    setActiveForLockScreen: jest.fn(),
    updateLockScreenMetadata: jest.fn(),
    clearLockScreenControls: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  })),
}));

describe('Environment isolation', () => {
  it('separates test and production application IDs, labels, and database names', () => {
    expect(testConfig.variant).toBe('test');
    expect(testConfig.appLabel).toBe('OmniMusic Test');
    expect(testConfig.applicationId).toBe('com.omnimusic.app.dev');
    expect(testConfig.databaseName).toBe('omnimusic-test.db');
    expect(testConfig.debugToolsEnabled).toBe(true);

    expect(productionConfig.variant).toBe('production');
    expect(productionConfig.appLabel).toBe('OmniMusic');
    expect(productionConfig.applicationId).toBe('com.omnimusic.app');
    expect(productionConfig.databaseName).toBe('omnimusic.db');
    expect(productionConfig.debugToolsEnabled).toBe(false);
    expect(productionConfig.allowMockServices).toBe(false);
  });

  it('exposes the debug menu only in the test entry', () => {
    expect(testDebugEntry.extraRoutes.length).toBeGreaterThan(0);
    expect(testDebugEntry.extraRoutes[0]?.title).toBeTruthy();

    expect(productionDebugEntry.extraRoutes).toEqual([]);
    expect(productionDebugEntry.useVersionPressAction()).toEqual({
      enabled: false,
      hintText: null,
    });
  });

  it('keeps production environment files free of debug/test imports', () => {
    const prodDir = path.resolve(__dirname, '..', 'src', 'environments', 'production');
    const files = fs.readdirSync(prodDir);

    for (const file of files) {
      const content = fs.readFileSync(path.join(prodDir, file), 'utf8');
      expect(content).not.toMatch(/@\/debug|environments\/test|\.\.\/debug/);
    }
  });

  it('resolves test update channel config and normalizes certificate fingerprints', () => {
    const debugCertColon =
      'FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C';
    const enabled = resolveUpdateChannelConfig(
      'https://kadirbeskardes.github.io/OmniMusic/updates/test/update-manifest.json',
      debugCertColon,
    );
    expect(enabled.enabled).toBe(true);
    expect(enabled.manifestUrl).toBe(
      'https://kadirbeskardes.github.io/OmniMusic/updates/test/update-manifest.json',
    );
    expect(enabled.pinnedCertSha256).toBe(
      'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c',
    );

    const missingCert = resolveUpdateChannelConfig(
      'https://kadirbeskardes.github.io/OmniMusic/updates/test/update-manifest.json',
      '',
    );
    expect(missingCert.enabled).toBe(false);
    expect(missingCert.pinnedCertSha256).toBeNull();

    const insecureUrl = resolveUpdateChannelConfig(
      'http://kadirbeskardes.github.io/OmniMusic/updates/test/update-manifest.json',
      debugCertColon,
    );
    expect(insecureUrl.enabled).toBe(false);
    expect(insecureUrl.manifestUrl).toBeNull();
  });

  it('applies TEST_ANDROID_VERSION_CODE and TEST_VERSION_NAME only to test builds', () => {
    const prevVariant = process.env.APP_VARIANT;
    const prevCode = process.env.TEST_ANDROID_VERSION_CODE;
    const prevName = process.env.TEST_VERSION_NAME;

    const context: ConfigContext = {
      projectRoot: path.resolve(__dirname, '..'),
      staticConfigPath: null,
      packageJsonPath: path.resolve(__dirname, '..', 'package.json'),
      config: {},
    };

    try {
      process.env.TEST_ANDROID_VERSION_CODE = '12';
      process.env.TEST_VERSION_NAME = '0.1.0-test.11';

      process.env.APP_VARIANT = 'test';
      const testExpoConfig = appConfigFactory(context);
      expect(testExpoConfig.android?.package).toBe('com.omnimusic.app.dev');
      expect(testExpoConfig.android?.versionCode).toBe(12);
      expect(testExpoConfig.version).toBe('0.1.0-test.11');

      process.env.APP_VARIANT = 'production';
      const prodExpoConfig = appConfigFactory(context);
      expect(prodExpoConfig.android?.package).toBe('com.omnimusic.app');
      expect(prodExpoConfig.android?.versionCode).toBe(1);
      expect(prodExpoConfig.version).toBe('0.1.0');
    } finally {
      process.env.APP_VARIANT = prevVariant;
      process.env.TEST_ANDROID_VERSION_CODE = prevCode;
      process.env.TEST_VERSION_NAME = prevName;
    }
  });
});
