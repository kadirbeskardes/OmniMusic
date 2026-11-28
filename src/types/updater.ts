export interface UpdateManifestApk {
  readonly url: string;
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly signingCertificateSha256: string;
}

export interface UpdateManifest {
  readonly schemaVersion: number;
  readonly appId: string;
  readonly versionName: string;
  readonly versionCode: number;
  readonly minimumSupportedVersionCode: number;
  readonly mandatory: boolean;
  readonly publishedAt: string;
  readonly apk: UpdateManifestApk;
  readonly releaseNotes: readonly string[];
  readonly minimumAndroidSdk: number;
}

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'upToDate'
  | 'updateAvailable'
  | 'downloading'
  | 'verifying'
  | 'installReady'
  | 'installing'
  | 'failed'
  | 'cancelled';

export type UpdaterErrorCode =
  | 'UNCONFIGURED_CHANNEL'
  | 'OFFLINE_OR_TIMEOUT'
  | 'INVALID_MANIFEST'
  | 'UNSUPPORTED_SCHEMA'
  | 'APP_ID_MISMATCH'
  | 'INSECURE_URL'
  | 'DISALLOWED_HOST'
  | 'INVALID_FILENAME'
  | 'SIZE_OUT_OF_RANGE'
  | 'UNSUPPORTED_ANDROID_SDK'
  | 'DOWNGRADE_REJECTED'
  | 'INSUFFICIENT_STORAGE'
  | 'DOWNLOAD_FAILED'
  | 'SIZE_MISMATCH'
  | 'SHA256_MISMATCH'
  | 'CERTIFICATE_MISMATCH'
  | 'PACKAGE_MISMATCH'
  | 'INVALID_APK_ARCHIVE'
  | 'NATIVE_UPDATER_UNAVAILABLE'
  | 'INSTALLER_LAUNCH_FAILED';

export interface UpdateProgress {
  readonly bytesWritten: number;
  readonly totalBytes: number;
}

export interface StagedApkInfo {
  readonly filePath: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly versionCode: number;
}

export type UpdateCheckTrigger = 'auto' | 'manual';

export type UpdateEvaluation =
  | {
      readonly kind: 'upToDate';
      readonly manifest: UpdateManifest;
    }
  | {
      readonly kind: 'updateAvailable';
      readonly manifest: UpdateManifest;
      readonly isMandatory: boolean;
    }
  | {
      readonly kind: 'downgradeRejected';
      readonly manifest: UpdateManifest;
    };
