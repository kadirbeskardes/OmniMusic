import { STRINGS } from '@/constants/strings';
import { nativeUpdaterBridge } from '@/services/updater/nativeUpdaterBridge';
import {
  checkForUpdates as runUpdateCheck,
  downloadAndVerifyUpdateApk,
  installVerifiedUpdateApk,
  readLastUpdateCheckAt,
} from '@/services/updater/updateService';
import { useUpdaterStore } from '@/store/useUpdaterStore';
import type { UpdateManifest } from '@/types/updater';

jest.mock('@/services/updater/nativeUpdaterBridge', () => ({
  nativeUpdaterBridge: {
    isSupported: jest.fn(() => true),
    getInstalledAppInfo: jest.fn(() => ({
      packageName: 'com.omnimusic.app.dev',
      versionName: '0.1.0',
      versionCode: 1,
      androidSdkInt: 34,
      signingCertSha256List: [],
    })),
    canRequestPackageInstalls: jest.fn(() => true),
    openUnknownSourcesSettings: jest.fn(() => true),
    cancelDownload: jest.fn(() => true),
    cleanupStagedUpdates: jest.fn(async () => true),
    downloadAndVerifyApk: jest.fn(),
    installVerifiedApk: jest.fn(),
  },
}));

jest.mock('@/services/updater/updateService', () => ({
  readLastUpdateCheckAt: jest.fn(async () => null),
  checkForUpdates: jest.fn(),
  downloadAndVerifyUpdateApk: jest.fn(),
  installVerifiedUpdateApk: jest.fn(),
}));

const MANIFEST: UpdateManifest = {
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
    sizeBytes: 10_000_000,
    sha256: 'a'.repeat(64),
    signingCertificateSha256: 'b'.repeat(64),
  },
  releaseNotes: ['Güncelleme'],
  minimumAndroidSdk: 24,
};

describe('useUpdaterStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useUpdaterStore.setState({
      status: 'idle',
      lastCheckedAt: null,
      availableManifest: null,
      isMandatory: false,
      progress: null,
      stagedApk: null,
      requiresInstallPermission: false,
      errorCode: null,
      errorMessage: null,
      isModalVisible: false,
    });
  });

  it('keeps auto check failures non-blocking while surfacing manual check failures', async () => {
    (readLastUpdateCheckAt as jest.Mock).mockResolvedValueOnce('2026-11-28T10:00:00Z');
    await useUpdaterStore.getState().loadInitialState();
    expect(useUpdaterStore.getState().lastCheckedAt).toBe('2026-11-28T10:00:00Z');

    (runUpdateCheck as jest.Mock).mockResolvedValueOnce({
      status: 'failed',
      code: 'OFFLINE_OR_TIMEOUT',
      lastCheckedAt: '2026-11-28T10:00:00Z',
    });
    await useUpdaterStore.getState().checkForUpdates('auto');
    expect(useUpdaterStore.getState()).toMatchObject({
      status: 'idle',
      errorMessage: null,
      isModalVisible: false,
    });

    (runUpdateCheck as jest.Mock).mockResolvedValueOnce({
      status: 'failed',
      code: 'OFFLINE_OR_TIMEOUT',
      lastCheckedAt: '2026-11-28T10:00:00Z',
    });
    await useUpdaterStore.getState().checkForUpdates('manual');
    expect(useUpdaterStore.getState()).toMatchObject({
      status: 'failed',
      errorCode: 'OFFLINE_OR_TIMEOUT',
      errorMessage: STRINGS.updater.errors.OFFLINE_OR_TIMEOUT,
    });
  });

  it('handles download verification, install permission, and mandatory lock', async () => {
    (runUpdateCheck as jest.Mock).mockResolvedValueOnce({
      status: 'updateAvailable',
      manifest: { ...MANIFEST, mandatory: true },
      isMandatory: true,
      checkedAt: '2026-11-28T12:00:00Z',
    });

    await useUpdaterStore.getState().checkForUpdates('manual');
    expect(useUpdaterStore.getState()).toMatchObject({
      status: 'updateAvailable',
      isMandatory: true,
      isModalVisible: true,
    });

    useUpdaterStore.getState().dismissModal();
    expect(useUpdaterStore.getState().isModalVisible).toBe(true);

    (nativeUpdaterBridge.canRequestPackageInstalls as jest.Mock).mockReturnValueOnce(false);
    (downloadAndVerifyUpdateApk as jest.Mock).mockImplementationOnce(
      async (
        _m: UpdateManifest,
        onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void,
      ) => {
        onProgress?.({ bytesWritten: 5_000_000, totalBytes: 10_000_000 });
        expect(useUpdaterStore.getState().status).toBe('downloading');
        onProgress?.({ bytesWritten: 10_000_000, totalBytes: 10_000_000 });
        expect(useUpdaterStore.getState().status).toBe('verifying');
        return {
          status: 'verified',
          staged: {
            filePath: '/files/updates/OmniMusic-0.2.0.apk',
            sha256: 'a'.repeat(64),
            sizeBytes: 10_000_000,
            versionCode: 2,
          },
        };
      },
    );

    await useUpdaterStore.getState().startDownloadAndVerify();
    expect(useUpdaterStore.getState()).toMatchObject({
      status: 'installReady',
      requiresInstallPermission: true,
    });

    (nativeUpdaterBridge.canRequestPackageInstalls as jest.Mock).mockReturnValue(true);
    useUpdaterStore.getState().refreshInstallPermission();
    expect(useUpdaterStore.getState().requiresInstallPermission).toBe(false);

    (installVerifiedUpdateApk as jest.Mock).mockResolvedValueOnce({ status: 'cancelled' });
    await useUpdaterStore.getState().startInstall();
    expect(useUpdaterStore.getState()).toMatchObject({
      status: 'cancelled',
      errorMessage: null,
    });

    // Can re-launch install directly from cancelled state while stagedApk is intact
    (installVerifiedUpdateApk as jest.Mock).mockResolvedValueOnce({ status: 'installed' });
    await useUpdaterStore.getState().startInstall();
    expect(useUpdaterStore.getState()).toMatchObject({
      status: 'upToDate',
      isModalVisible: false,
    });
  });

  it('rejects installation and shows error on SHA256_MISMATCH', async () => {
    useUpdaterStore.setState({
      status: 'updateAvailable',
      availableManifest: MANIFEST,
      isModalVisible: true,
    });

    (downloadAndVerifyUpdateApk as jest.Mock).mockResolvedValueOnce({
      status: 'failed',
      code: 'SHA256_MISMATCH',
    });

    await useUpdaterStore.getState().startDownloadAndVerify();
    expect(useUpdaterStore.getState()).toMatchObject({
      status: 'failed',
      errorCode: 'SHA256_MISMATCH',
      stagedApk: null,
      errorMessage: STRINGS.updater.errors.SHA256_MISMATCH,
    });
    expect(installVerifiedUpdateApk).not.toHaveBeenCalled();
  });

  it('prevents a stale cancelled download attempt from overwriting a newer retry attempt', async () => {
    useUpdaterStore.setState({
      status: 'updateAvailable',
      availableManifest: MANIFEST,
      isModalVisible: true,
    });

    let resolveFirstAttempt!: (value: { status: 'cancelled' }) => void;
    const firstPromise = new Promise<{ status: 'cancelled' }>((resolve) => {
      resolveFirstAttempt = resolve;
    });

    (downloadAndVerifyUpdateApk as jest.Mock)
      .mockImplementationOnce(() => firstPromise)
      .mockResolvedValueOnce({
        status: 'verified',
        staged: {
          filePath: '/files/updates/OmniMusic-0.2.0.apk',
          sha256: 'a'.repeat(64),
          sizeBytes: 10_000_000,
          versionCode: 2,
        },
      });

    const firstRun = useUpdaterStore.getState().startDownloadAndVerify();
    useUpdaterStore.getState().cancelUpdate();
    expect(useUpdaterStore.getState().status).toBe('cancelled');

    const secondRun = useUpdaterStore.getState().startDownloadAndVerify();
    await secondRun;
    expect(useUpdaterStore.getState().status).toBe('installReady');

    resolveFirstAttempt({ status: 'cancelled' });
    await firstRun;
    expect(useUpdaterStore.getState().status).toBe('installReady');
  });
});
