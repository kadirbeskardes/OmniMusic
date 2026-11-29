import fs from 'fs';
import path from 'path';

import { appEnvironmentConfig as productionConfig } from '@/environments/production/app-config';
import { debugEntry as productionDebugEntry } from '@/environments/production/debug-entry';
import { appEnvironmentConfig as testConfig } from '@/environments/test/app-config';
import { debugEntry as testDebugEntry } from '@/environments/test/debug-entry';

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
});
