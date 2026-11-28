import { appEnvironmentConfig } from '@env/app-config';
import { STRINGS } from '@/constants/strings';
import { useUpdaterStore } from '@/store/useUpdaterStore';
import type { UpdateManifest, UpdaterErrorCode } from '@/types/updater';

const SIMULATED_SHA256 = 'a'.repeat(64);
const SIMULATED_CERT_SHA256 = 'b'.repeat(64);

function buildSimulatedManifest(mandatory: boolean): UpdateManifest {
  return {
    schemaVersion: 1,
    appId: appEnvironmentConfig.applicationId,
    versionName: mandatory ? '0.2.0-hotfix' : '0.2.0',
    versionCode: 2,
    minimumSupportedVersionCode: mandatory ? 2 : 1,
    mandatory,
    publishedAt: new Date().toISOString(),
    apk: {
      url: 'https://github.com/example-qa/OmniMusic/releases/download/v0.2.0/OmniMusic-0.2.0.apk',
      fileName: 'OmniMusic-0.2.0.apk',
      sizeBytes: 18_432_000,
      sha256: SIMULATED_SHA256,
      signingCertificateSha256: SIMULATED_CERT_SHA256,
    },
    releaseNotes: [
      'Test ortamı simüle edilmiş sürüm notu.',
      'Gerçek dosya indirilmez veya kurulmaz.',
    ],
    minimumAndroidSdk: 24,
  };
}

export function simulateTestUpdatePrompt(mandatory: boolean): void {
  const manifest = buildSimulatedManifest(mandatory);
  useUpdaterStore.setState({
    status: 'updateAvailable',
    availableManifest: manifest,
    isMandatory: mandatory,
    progress: null,
    stagedApk: null,
    requiresInstallPermission: false,
    errorCode: null,
    errorMessage: null,
    isModalVisible: true,
  });
}

export function simulateTestUpdateError(code: UpdaterErrorCode): void {
  useUpdaterStore.setState({
    status: 'failed',
    availableManifest: buildSimulatedManifest(false),
    isMandatory: false,
    progress: null,
    stagedApk: null,
    requiresInstallPermission: false,
    errorCode: code,
    errorMessage: STRINGS.updater.errors[code],
    isModalVisible: true,
  });
}

export function resetTestUpdaterState(): void {
  useUpdaterStore.setState({
    status: 'idle',
    availableManifest: null,
    isMandatory: false,
    progress: null,
    stagedApk: null,
    requiresInstallPermission: false,
    errorCode: null,
    errorMessage: null,
    isModalVisible: false,
  });
}
