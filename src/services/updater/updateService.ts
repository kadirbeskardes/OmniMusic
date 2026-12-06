import { appEnvironmentConfig } from '@env/app-config';
import { runWithDatabase } from '@/database/client';
import { getSetting, setSetting } from '@/database/settingsRepository';
import {
  constantTimeEqual,
  evaluateUpdateManifest,
  MAX_MANIFEST_JSON_BYTES,
  normalizeHexSha256,
  UpdateValidationError,
  validateManifestUrl,
  validateUpdateManifest,
} from '@/services/updater/manifestValidator';
import {
  nativeUpdaterBridge,
  type UpdaterRuntimeBridge,
} from '@/services/updater/nativeUpdaterBridge';
import type {
  StagedApkInfo,
  UpdateCheckTrigger,
  UpdateEvaluation,
  UpdateManifest,
  UpdateProgress,
  UpdaterErrorCode,
} from '@/types/updater';

export const LAST_UPDATE_CHECK_SETTING_KEY = 'updater.lastCheckAt';
export const AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MANIFEST_FETCH_TIMEOUT_MS = 10_000;

export type CheckUpdatesOutcome =
  | {
      readonly status: 'skipped';
      readonly lastCheckedAt: string | null;
    }
  | {
      readonly status: 'upToDate';
      readonly manifest: UpdateManifest;
      readonly checkedAt: string;
    }
  | {
      readonly status: 'updateAvailable';
      readonly manifest: UpdateManifest;
      readonly isMandatory: boolean;
      readonly checkedAt: string;
    }
  | {
      readonly status: 'failed';
      readonly code: UpdaterErrorCode;
      readonly lastCheckedAt: string | null;
    };

export type DownloadOutcome =
  | {
      readonly status: 'verified';
      readonly staged: StagedApkInfo;
    }
  | {
      readonly status: 'cancelled';
    }
  | {
      readonly status: 'failed';
      readonly code: UpdaterErrorCode;
    };

export type InstallOutcome =
  | {
      readonly status: 'installed';
    }
  | {
      readonly status: 'cancelled';
    }
  | {
      readonly status: 'permissionRequired';
    }
  | {
      readonly status: 'failed';
      readonly code: UpdaterErrorCode;
    };

export interface UpdateServiceDependencies {
  readonly bridge?: UpdaterRuntimeBridge;
  readonly fetchFn?: typeof fetch;
  readonly nowMs?: () => number;
}

export async function readLastUpdateCheckAt(): Promise<string | null> {
  try {
    return await runWithDatabase((db) => getSetting(db, LAST_UPDATE_CHECK_SETTING_KEY));
  } catch {
    return null;
  }
}

async function persistLastUpdateCheckAt(timestampIso: string): Promise<void> {
  try {
    await runWithDatabase((db) => setSetting(db, LAST_UPDATE_CHECK_SETTING_KEY, timestampIso));
  } catch {
    // Settings write failures must never crash app startup or update flow.
  }
}

export function shouldRunAutoUpdateCheck(
  lastCheckedAt: string | null,
  currentMs: number = Date.now(),
): boolean {
  if (!lastCheckedAt) {
    return true;
  }
  const parsed = Date.parse(lastCheckedAt);
  if (Number.isNaN(parsed)) {
    return true;
  }
  return currentMs - parsed >= AUTO_CHECK_INTERVAL_MS;
}

export async function checkForUpdates(
  trigger: UpdateCheckTrigger,
  deps: UpdateServiceDependencies = {},
): Promise<CheckUpdatesOutcome> {
  const bridge = deps.bridge ?? nativeUpdaterBridge;
  const fetchImpl = deps.fetchFn ?? fetch;
  const nowMs = deps.nowMs ? deps.nowMs() : Date.now();
  const lastCheckedAt = await readLastUpdateCheckAt();

  const { updateChannel } = appEnvironmentConfig;
  if (!updateChannel.enabled || !updateChannel.manifestUrl || !updateChannel.pinnedCertSha256) {
    if (trigger === 'auto') {
      return { status: 'skipped', lastCheckedAt };
    }
    return {
      status: 'failed',
      code: 'UNCONFIGURED_CHANNEL',
      lastCheckedAt,
    };
  }

  if (trigger === 'auto' && !shouldRunAutoUpdateCheck(lastCheckedAt, nowMs)) {
    return { status: 'skipped', lastCheckedAt };
  }

  let validatedManifestUrl: string;
  try {
    validatedManifestUrl = validateManifestUrl(updateChannel.manifestUrl);
  } catch (error) {
    const code = error instanceof UpdateValidationError ? error.code : 'INSECURE_URL';
    return { status: 'failed', code, lastCheckedAt };
  }

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), MANIFEST_FETCH_TIMEOUT_MS);

  let rawJson: unknown;
  try {
    const response = await fetchImpl(validatedManifestUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
      },
      signal: controller.signal,
    });
    if (typeof response.url === 'string' && response.url.trim().length > 0) {
      validateManifestUrl(response.url);
    }
    if (!response.ok) {
      return {
        status: 'failed',
        code: 'INVALID_MANIFEST',
        lastCheckedAt,
      };
    }
    const contentType = response.headers?.get?.('content-type')?.toLowerCase() ?? '';
    if (contentType.includes('text/html')) {
      return {
        status: 'failed',
        code: 'INVALID_MANIFEST',
        lastCheckedAt,
      };
    }
    if (typeof response.text === 'function') {
      const bodyText = await response.text();
      if (bodyText.length > MAX_MANIFEST_JSON_BYTES) {
        return {
          status: 'failed',
          code: 'INVALID_MANIFEST',
          lastCheckedAt,
        };
      }
      rawJson = JSON.parse(bodyText) as unknown;
    } else {
      rawJson = await response.json();
    }
  } catch (error) {
    if (error instanceof UpdateValidationError) {
      return {
        status: 'failed',
        code: error.code,
        lastCheckedAt,
      };
    }
    const isSyntax = error instanceof SyntaxError;
    return {
      status: 'failed',
      code: isSyntax ? 'INVALID_MANIFEST' : 'OFFLINE_OR_TIMEOUT',
      lastCheckedAt,
    };
  } finally {
    clearTimeout(timeoutHandle);
  }

  const installedInfo = bridge.getInstalledAppInfo();
  let evaluation: UpdateEvaluation;
  try {
    const manifest = validateUpdateManifest(rawJson, {
      expectedAppId: installedInfo.packageName,
      currentAndroidSdk: installedInfo.androidSdkInt,
      allowedApkHosts: updateChannel.allowedApkHosts,
      pinnedCertSha256: updateChannel.pinnedCertSha256,
    });
    evaluation = evaluateUpdateManifest(manifest, installedInfo.versionCode);
  } catch (error) {
    const code = error instanceof UpdateValidationError ? error.code : 'INVALID_MANIFEST';
    return { status: 'failed', code, lastCheckedAt };
  }

  if (evaluation.kind === 'downgradeRejected') {
    return {
      status: 'failed',
      code: 'DOWNGRADE_REJECTED',
      lastCheckedAt,
    };
  }

  const checkedAt = new Date(nowMs).toISOString();
  await persistLastUpdateCheckAt(checkedAt);

  if (evaluation.kind === 'upToDate') {
    return {
      status: 'upToDate',
      manifest: evaluation.manifest,
      checkedAt,
    };
  }

  return {
    status: 'updateAvailable',
    manifest: evaluation.manifest,
    isMandatory: evaluation.isMandatory,
    checkedAt,
  };
}

export async function downloadAndVerifyUpdateApk(
  manifest: UpdateManifest,
  onProgress?: (progress: UpdateProgress) => void,
  deps: UpdateServiceDependencies = {},
): Promise<DownloadOutcome> {
  const bridge = deps.bridge ?? nativeUpdaterBridge;
  if (!bridge.isSupported()) {
    return {
      status: 'failed',
      code: 'NATIVE_UPDATER_UNAVAILABLE',
    };
  }

  const installedInfo = bridge.getInstalledAppInfo();
  const trustedPinRaw =
    appEnvironmentConfig.updateChannel.pinnedCertSha256 ??
    installedInfo.signingCertSha256List[0] ??
    null;
  const pinnedCert = trustedPinRaw ? normalizeHexSha256(trustedPinRaw) : null;
  if (!pinnedCert) {
    return {
      status: 'failed',
      code: 'UNCONFIGURED_CHANNEL',
    };
  }
  const manifestCert = normalizeHexSha256(manifest.apk.signingCertificateSha256);
  if (!manifestCert || !constantTimeEqual(manifestCert, pinnedCert)) {
    return {
      status: 'failed',
      code: 'CERTIFICATE_MISMATCH',
    };
  }

  const result = await bridge.downloadAndVerifyApk(
    {
      url: manifest.apk.url,
      fileName: manifest.apk.fileName,
      expectedSizeBytes: manifest.apk.sizeBytes,
      expectedSha256: manifest.apk.sha256,
      expectedPackageName: installedInfo.packageName,
      expectedVersionCode: manifest.versionCode,
      expectedMinVersionCode: manifest.minimumSupportedVersionCode,
      expectedSigningCertSha256: pinnedCert,
      allowedHosts: appEnvironmentConfig.updateChannel.allowedApkHosts,
    },
    onProgress,
  );

  if (result.status === 'verified') {
    return {
      status: 'verified',
      staged: {
        filePath: result.filePath,
        sha256: result.sha256,
        sizeBytes: result.sizeBytes,
        versionCode: result.versionCode,
      },
    };
  }
  if (result.status === 'cancelled') {
    return { status: 'cancelled' };
  }
  return {
    status: 'failed',
    code: result.code,
  };
}

export async function installVerifiedUpdateApk(
  manifest: UpdateManifest,
  staged: StagedApkInfo,
  deps: UpdateServiceDependencies = {},
): Promise<InstallOutcome> {
  const bridge = deps.bridge ?? nativeUpdaterBridge;
  if (!bridge.isSupported()) {
    return {
      status: 'failed',
      code: 'NATIVE_UPDATER_UNAVAILABLE',
    };
  }

  const installedInfo = bridge.getInstalledAppInfo();
  const trustedPinRaw =
    appEnvironmentConfig.updateChannel.pinnedCertSha256 ??
    installedInfo.signingCertSha256List[0] ??
    null;
  const pinnedCert = trustedPinRaw ? normalizeHexSha256(trustedPinRaw) : null;
  if (!pinnedCert) {
    return {
      status: 'failed',
      code: 'UNCONFIGURED_CHANNEL',
    };
  }
  const manifestCert = normalizeHexSha256(manifest.apk.signingCertificateSha256);
  if (!manifestCert || !constantTimeEqual(manifestCert, pinnedCert)) {
    return {
      status: 'failed',
      code: 'CERTIFICATE_MISMATCH',
    };
  }

  const result = await bridge.installVerifiedApk({
    filePath: staged.filePath,
    expectedSizeBytes: manifest.apk.sizeBytes,
    expectedSha256: manifest.apk.sha256,
    expectedPackageName: installedInfo.packageName,
    expectedVersionCode: manifest.versionCode,
    expectedMinVersionCode: manifest.minimumSupportedVersionCode,
    expectedSigningCertSha256: pinnedCert,
  });

  if (result.status === 'failed') {
    return {
      status: 'failed',
      code: result.code,
    };
  }
  return result;
}

/**
 * Best-effort cleanup of stale or interrupted staged APK files on startup.
 */
export async function cleanupStagedUpdatesOnStartup(
  deps: UpdateServiceDependencies = {},
): Promise<boolean> {
  const bridge = deps.bridge ?? nativeUpdaterBridge;
  if (!bridge.isSupported()) {
    return false;
  }
  try {
    return await bridge.cleanupStagedUpdates();
  } catch {
    return false;
  }
}
