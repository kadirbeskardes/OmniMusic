import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { STRINGS } from '@/constants/strings';
import { UpdateModal } from '@/features/updater/UpdateModal';
import { useUpdaterStore } from '@/store/useUpdaterStore';
import type { UpdateManifest } from '@/types/updater';

const SAMPLE_MANIFEST: UpdateManifest = {
  schemaVersion: 1,
  appId: 'com.omnimusic.app.dev',
  versionName: '0.3.0',
  versionCode: 3,
  minimumSupportedVersionCode: 1,
  mandatory: false,
  publishedAt: '2026-12-06T08:00:00Z',
  apk: {
    url: 'https://github.com/kadirbeskardes/OmniMusic/releases/download/v0.3.0/OmniMusic-0.3.0.apk',
    fileName: 'OmniMusic-0.3.0.apk',
    sizeBytes: 15 * 1024 * 1024,
    sha256: 'a'.repeat(64),
    signingCertificateSha256: 'b'.repeat(64),
  },
  releaseNotes: ['Güvenlik yaması eklendi.', 'Oynatıcı iyileştirildi.'],
  minimumAndroidSdk: 24,
};

describe('UpdateModal', () => {
  const startDownloadMock = jest.fn(async () => {});
  const startInstallMock = jest.fn(async () => {});
  const cancelUpdateMock = jest.fn();
  const openSettingsMock = jest.fn();
  const dismissModalMock = jest.fn();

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
      startDownloadAndVerify: startDownloadMock,
      startInstall: startInstallMock,
      cancelUpdate: cancelUpdateMock,
      openInstallPermissionSettings: openSettingsMock,
      dismissModal: dismissModalMock,
    });
  });

  it('renders optional update details and invokes download or dismiss actions', async () => {
    useUpdaterStore.setState({
      status: 'updateAvailable',
      availableManifest: SAMPLE_MANIFEST,
      isMandatory: false,
      isModalVisible: true,
    });

    await render(<UpdateModal />);

    expect(screen.getByText('0.3.0 (3)')).toBeTruthy();
    expect(screen.getByText('15.0 MB')).toBeTruthy();
    expect(screen.getByText('• Güvenlik yaması eklendi.')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.updateDownloadButton));
    expect(startDownloadMock).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.updateCloseButton));
    expect(dismissModalMock).toHaveBeenCalledTimes(1);
  });

  it('locks mandatory updates without close button even after cancellation', async () => {
    useUpdaterStore.setState({
      status: 'cancelled',
      availableManifest: { ...SAMPLE_MANIFEST, mandatory: true },
      isMandatory: true,
      isModalVisible: true,
    });

    await render(<UpdateModal />);

    expect(screen.getByText(STRINGS.updater.mandatoryBadge)).toBeTruthy();
    expect(screen.queryByLabelText(STRINGS.accessibility.updateCloseButton)).toBeNull();
    expect(screen.getByLabelText(STRINGS.accessibility.updateDownloadButton)).toBeTruthy();
  });

  it('shows download progress, verifying state, permission prompt, and install button', async () => {
    useUpdaterStore.setState({
      status: 'downloading',
      availableManifest: SAMPLE_MANIFEST,
      progress: { bytesWritten: 7_500_000, totalBytes: 15_000_000 },
      isModalVisible: true,
    });

    const { rerender } = await render(<UpdateModal />);
    expect(screen.getByText(STRINGS.updater.downloadingPercent(50))).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.updateCancelButton));
    expect(cancelUpdateMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      useUpdaterStore.setState({ status: 'verifying' });
    });
    await rerender(<UpdateModal />);
    expect(screen.getByText(STRINGS.updater.verifyingMessage)).toBeTruthy();
    expect(screen.queryByLabelText(STRINGS.accessibility.updateInstallButton)).toBeNull();

    await act(async () => {
      useUpdaterStore.setState({
        status: 'installReady',
        stagedApk: {
          filePath: '/data/user/0/com.omnimusic.app.dev/files/updates/OmniMusic-0.3.0.apk',
          sha256: 'a'.repeat(64),
          sizeBytes: 15 * 1024 * 1024,
          versionCode: 3,
        },
        requiresInstallPermission: true,
      });
    });
    await rerender(<UpdateModal />);
    expect(screen.getByText(STRINGS.updater.permissionRequiredDescription)).toBeTruthy();
    await fireEvent.press(screen.getByText(STRINGS.updater.openInstallSettingsButton));
    expect(openSettingsMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      useUpdaterStore.setState({ requiresInstallPermission: false });
    });
    await rerender(<UpdateModal />);
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.updateInstallButton));
    expect(startInstallMock).toHaveBeenCalledTimes(1);
  });

  it('allows restarting system installer without re-downloading when staged APK exists after install cancel', async () => {
    useUpdaterStore.setState({
      status: 'cancelled',
      availableManifest: SAMPLE_MANIFEST,
      stagedApk: {
        filePath: '/data/user/0/com.omnimusic.app.dev/files/updates/OmniMusic-0.3.0.apk',
        sha256: 'a'.repeat(64),
        sizeBytes: 15 * 1024 * 1024,
        versionCode: 3,
      },
      isModalVisible: true,
    });

    await render(<UpdateModal />);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.updateInstallButton));
    expect(startInstallMock).toHaveBeenCalledTimes(1);
    expect(startDownloadMock).not.toHaveBeenCalled();
  });

  it('never exposes install action when SHA-256 or certificate verification fails', async () => {
    useUpdaterStore.setState({
      status: 'failed',
      availableManifest: SAMPLE_MANIFEST,
      stagedApk: null,
      errorCode: 'CERTIFICATE_MISMATCH',
      errorMessage: STRINGS.updater.errors.CERTIFICATE_MISMATCH,
      isModalVisible: true,
    });

    await render(<UpdateModal />);

    expect(screen.getByText(STRINGS.updater.errors.CERTIFICATE_MISMATCH)).toBeTruthy();
    expect(screen.queryByLabelText(STRINGS.accessibility.updateInstallButton)).toBeNull();
    expect(screen.getByText(STRINGS.updater.retryButton)).toBeTruthy();
  });
});
