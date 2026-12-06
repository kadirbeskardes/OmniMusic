import { appEnvironmentConfig } from '@env/app-config';
import { getSetting, setSetting } from '@/database/settingsRepository';
import type { UpdaterRuntimeBridge } from '@/services/updater/nativeUpdaterBridge';
import {
  AUTO_CHECK_INTERVAL_MS,
  checkForUpdates,
  cleanupStagedUpdatesOnStartup,
  downloadAndVerifyUpdateApk,
  installVerifiedUpdateApk,
  shouldRunAutoUpdateCheck,
} from '@/services/updater/updateService';
import type { UpdateManifest } from '@/types/updater';

jest.mock('@/database/client', () => ({
  runWithDatabase: jest.fn(async (task: (db: unknown) => Promise<unknown>) => task({})),
}));

jest.mock('@/database/settingsRepository', () => ({
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
}));

const VALID_SHA = 'a'.repeat(64);
const VALID_CERT = 'b'.repeat(64);

const SAMPLE_MANIFEST: UpdateManifest = {
  schemaVersion: 1,
  appId: 'com.omnimusic.app.dev',
  versionName: '0.2.0',
  versionCode: 2,
  minimumSupportedVersionCode: 1,
  mandatory: false,
  publishedAt: '2026-11-28T12:00:00Z',
  apk: {
    url: 'https://github.com/omnimusic-org/OmniMusic/releases/download/v0.2.0/OmniMusic-0.2.0.apk',
    fileName: 'OmniMusic-0.2.0.apk',
    sizeBytes: 12_000_000,
    sha256: VALID_SHA,
    signingCertificateSha256: VALID_CERT,
  },
  releaseNotes: ['Güncelleme notu'],
  minimumAndroidSdk: 24,
};

function makeBridge(overrides: Partial<UpdaterRuntimeBridge> = {}): UpdaterRuntimeBridge {
  return {
    isSupported: jest.fn(() => true),
    getInstalledAppInfo: jest.fn(() => ({
      packageName: 'com.omnimusic.app.dev',
      versionName: '0.1.0',
      versionCode: 1,
      androidSdkInt: 34,
      signingCertSha256List: [VALID_CERT],
    })),
    canRequestPackageInstalls: jest.fn(() => true),
    openUnknownSourcesSettings: jest.fn(() => true),
    cancelDownload: jest.fn(() => true),
    cleanupStagedUpdates: jest.fn(async () => true),
    downloadAndVerifyApk: jest.fn(async () => ({
      status: 'verified' as const,
      filePath: '/data/user/0/com.omnimusic.app.dev/files/updates/OmniMusic-0.2.0.apk',
      sha256: VALID_SHA,
      sizeBytes: 12_000_000,
      versionCode: 2,
    })),
    installVerifiedApk: jest.fn(async () => ({ status: 'installed' as const })),
    ...overrides,
  };
}

describe('updateService', () => {
  const originalChannel = { ...appEnvironmentConfig.updateChannel };

  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(appEnvironmentConfig.updateChannel, originalChannel);
  });

  afterAll(() => {
    Object.assign(appEnvironmentConfig.updateChannel, originalChannel);
  });

  it('evaluates 24-hour auto-check eligibility', () => {
    const now = Date.parse('2026-11-28T12:00:00Z');
    expect(shouldRunAutoUpdateCheck(null, now)).toBe(true);
    expect(shouldRunAutoUpdateCheck('invalid-date', now)).toBe(true);
    expect(shouldRunAutoUpdateCheck('2026-11-28T06:00:00Z', now)).toBe(false);
    expect(
      shouldRunAutoUpdateCheck(new Date(now - AUTO_CHECK_INTERVAL_MS).toISOString(), now),
    ).toBe(true);
  });

  it('skips auto checks and reports UNCONFIGURED_CHANNEL on manual checks', async () => {
    Object.assign(appEnvironmentConfig.updateChannel, {
      enabled: false,
      manifestUrl: null,
      pinnedCertSha256: null,
    });

    await expect(checkForUpdates('auto')).resolves.toMatchObject({ status: 'skipped' });
    await expect(checkForUpdates('manual')).resolves.toMatchObject({
      status: 'failed',
      code: 'UNCONFIGURED_CHANNEL',
    });
  });

  it('handles offline errors, malformed JSON, downgrade rejection, and valid updates', async () => {
    Object.assign(appEnvironmentConfig.updateChannel, {
      enabled: true,
      manifestUrl: 'https://omnimusic.github.io/updates/latest.json',
      pinnedCertSha256: VALID_CERT,
      allowedApkHosts: ['github.com'],
    });
    const bridge = makeBridge();

    const offlineFetch = jest.fn(async () => {
      throw new Error('Network unreachable');
    }) as unknown as typeof fetch;
    const offlineOutcome = await checkForUpdates('manual', { bridge, fetchFn: offlineFetch });
    expect(offlineOutcome).toMatchObject({ status: 'failed', code: 'OFFLINE_OR_TIMEOUT' });

    const badJsonFetch = jest.fn(async () => ({
      ok: true,
      json: async () => {
        throw new SyntaxError('Unexpected token');
      },
    })) as unknown as typeof fetch;
    const badJsonOutcome = await checkForUpdates('manual', { bridge, fetchFn: badJsonFetch });
    expect(badJsonOutcome).toMatchObject({ status: 'failed', code: 'INVALID_MANIFEST' });

    const downgradeFetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ ...SAMPLE_MANIFEST, versionCode: 1 }),
    })) as unknown as typeof fetch;
    (bridge.getInstalledAppInfo as jest.Mock).mockReturnValueOnce({
      packageName: 'com.omnimusic.app.dev',
      versionName: '0.2.0',
      versionCode: 2,
      androidSdkInt: 34,
      signingCertSha256List: [VALID_CERT],
    });
    await expect(
      checkForUpdates('manual', { bridge, fetchFn: downgradeFetch }),
    ).resolves.toMatchObject({ status: 'failed', code: 'DOWNGRADE_REJECTED' });

    const validFetch = jest.fn(async () => ({
      ok: true,
      json: async () => SAMPLE_MANIFEST,
    })) as unknown as typeof fetch;
    const now = Date.parse('2026-11-28T15:00:00Z');
    const available = await checkForUpdates('manual', {
      bridge,
      fetchFn: validFetch,
      nowMs: () => now,
    });

    expect(available).toMatchObject({
      status: 'updateAvailable',
      isMandatory: false,
      manifest: SAMPLE_MANIFEST,
    });
    expect(setSetting).toHaveBeenCalledWith(
      expect.anything(),
      'updater.lastCheckAt',
      '2026-11-28T15:00:00.000Z',
    );

    (getSetting as jest.Mock).mockResolvedValueOnce('2026-11-28T14:00:00.000Z');
    await expect(
      checkForUpdates('auto', { bridge, fetchFn: validFetch, nowMs: () => now }),
    ).resolves.toMatchObject({ status: 'skipped' });
  });

  it('delegates download verification, exact versionCode, startup cleanup, and native installation cleanly', async () => {
    const bridge = makeBridge();
    const downloadOutcome = await downloadAndVerifyUpdateApk(SAMPLE_MANIFEST, undefined, {
      bridge,
    });
    expect(downloadOutcome.status).toBe('verified');
    expect(bridge.downloadAndVerifyApk).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedVersionCode: SAMPLE_MANIFEST.versionCode,
        expectedMinVersionCode: SAMPLE_MANIFEST.minimumSupportedVersionCode,
      }),
      undefined,
    );

    if (downloadOutcome.status === 'verified') {
      const installOutcome = await installVerifiedUpdateApk(
        SAMPLE_MANIFEST,
        downloadOutcome.staged,
        { bridge },
      );
      expect(installOutcome).toEqual({ status: 'installed' });
      expect(bridge.installVerifiedApk).toHaveBeenCalledWith(
        expect.objectContaining({
          expectedVersionCode: SAMPLE_MANIFEST.versionCode,
          expectedMinVersionCode: SAMPLE_MANIFEST.minimumSupportedVersionCode,
        }),
      );
    }

    await expect(cleanupStagedUpdatesOnStartup({ bridge })).resolves.toBe(true);
    expect(bridge.cleanupStagedUpdates).toHaveBeenCalledTimes(1);

    const unsupportedBridge = makeBridge({ isSupported: jest.fn(() => false) });
    await expect(
      downloadAndVerifyUpdateApk(SAMPLE_MANIFEST, undefined, { bridge: unsupportedBridge }),
    ).resolves.toEqual({ status: 'failed', code: 'NATIVE_UPDATER_UNAVAILABLE' });
    await expect(cleanupStagedUpdatesOnStartup({ bridge: unsupportedBridge })).resolves.toBe(false);
  });
});
