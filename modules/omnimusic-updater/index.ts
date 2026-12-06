import {
  type EventSubscription,
  type NativeModule,
  requireOptionalNativeModule,
} from 'expo-modules-core';

import type { UpdaterErrorCode } from '@/types/updater';

export interface NativeInstalledAppInfo {
  readonly packageName: string;
  readonly versionName: string;
  readonly versionCode: number;
  readonly androidSdkInt: number;
  readonly signingCertSha256List: readonly string[];
}

export interface NativeDownloadApkOptions {
  readonly url: string;
  readonly fileName: string;
  readonly expectedSizeBytes: number;
  readonly expectedSha256: string;
  readonly expectedPackageName: string;
  readonly expectedVersionCode: number;
  readonly expectedMinVersionCode: number;
  readonly expectedSigningCertSha256: string;
  readonly allowedHosts: readonly string[];
}

export interface NativeInstallApkOptions {
  readonly filePath: string;
  readonly expectedSizeBytes: number;
  readonly expectedSha256: string;
  readonly expectedPackageName: string;
  readonly expectedVersionCode: number;
  readonly expectedMinVersionCode: number;
  readonly expectedSigningCertSha256: string;
}

export type NativeDownloadResult =
  | {
      readonly status: 'verified';
      readonly filePath: string;
      readonly sha256: string;
      readonly sizeBytes: number;
      readonly versionCode: number;
    }
  | {
      readonly status: 'cancelled';
    }
  | {
      readonly status: 'failed';
      readonly code: UpdaterErrorCode;
      readonly message: string;
    };

export type NativeInstallResult =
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
      readonly message: string;
    };

export interface NativeDownloadProgressEvent {
  readonly bytesWritten: number;
  readonly totalBytes: number;
}

type UpdaterNativeEvents = {
  downloadProgress: (event: NativeDownloadProgressEvent) => void;
};

export interface OmniMusicUpdaterNativeModule extends NativeModule<UpdaterNativeEvents> {
  getInstalledAppInfo(): NativeInstalledAppInfo;
  canRequestPackageInstalls(): boolean;
  openUnknownSourcesSettings(): boolean;
  cancelDownload(): boolean;
  cleanupStagedUpdates(): Promise<boolean>;
  downloadAndVerifyApk(options: NativeDownloadApkOptions): Promise<NativeDownloadResult>;
  installVerifiedApk(options: NativeInstallApkOptions): Promise<NativeInstallResult>;
  addListener<EventName extends keyof UpdaterNativeEvents>(
    eventName: EventName,
    listener: UpdaterNativeEvents[EventName],
  ): EventSubscription;
}

export function getOmniMusicUpdaterModule(): OmniMusicUpdaterNativeModule | null {
  return requireOptionalNativeModule<OmniMusicUpdaterNativeModule>('OmniMusicUpdater');
}
