import * as Application from 'expo-application';
import { Platform } from 'react-native';

import { appEnvironmentConfig } from '@env/app-config';
import {
  getOmniMusicUpdaterModule,
  type NativeDownloadApkOptions,
  type NativeDownloadProgressEvent,
  type NativeDownloadResult,
  type NativeInstallApkOptions,
  type NativeInstalledAppInfo,
  type NativeInstallResult,
} from '../../../modules/omnimusic-updater';

export interface UpdaterRuntimeBridge {
  isSupported(): boolean;
  getInstalledAppInfo(): NativeInstalledAppInfo;
  canRequestPackageInstalls(): boolean;
  openUnknownSourcesSettings(): boolean;
  cancelDownload(): boolean;
  cleanupStagedUpdates(): Promise<boolean>;
  downloadAndVerifyApk(
    options: NativeDownloadApkOptions,
    onProgress?: (event: NativeDownloadProgressEvent) => void,
  ): Promise<NativeDownloadResult>;
  installVerifiedApk(options: NativeInstallApkOptions): Promise<NativeInstallResult>;
}

function resolveFallbackInstalledInfo(): NativeInstalledAppInfo {
  const parsedBuild = Number.parseInt(Application.nativeBuildVersion ?? '1', 10);
  const versionCode = Number.isSafeInteger(parsedBuild) && parsedBuild > 0 ? parsedBuild : 1;
  const androidSdkInt = typeof Platform.Version === 'number' ? Platform.Version : 24;

  return {
    packageName: Application.applicationId ?? appEnvironmentConfig.applicationId,
    versionName: Application.nativeApplicationVersion ?? '0.1.0',
    versionCode,
    androidSdkInt,
    signingCertSha256List: [],
  };
}

export const nativeUpdaterBridge: UpdaterRuntimeBridge = {
  isSupported: () => Platform.OS === 'android' && getOmniMusicUpdaterModule() !== null,

  getInstalledAppInfo: () => {
    const mod = getOmniMusicUpdaterModule();
    if (!mod) {
      return resolveFallbackInstalledInfo();
    }
    return mod.getInstalledAppInfo();
  },

  canRequestPackageInstalls: () => {
    const mod = getOmniMusicUpdaterModule();
    return mod ? mod.canRequestPackageInstalls() : false;
  },

  openUnknownSourcesSettings: () => {
    const mod = getOmniMusicUpdaterModule();
    return mod ? mod.openUnknownSourcesSettings() : false;
  },

  cancelDownload: () => {
    const mod = getOmniMusicUpdaterModule();
    return mod ? mod.cancelDownload() : false;
  },

  cleanupStagedUpdates: async () => {
    const mod = getOmniMusicUpdaterModule();
    return mod ? mod.cleanupStagedUpdates() : false;
  },

  downloadAndVerifyApk: async (options, onProgress) => {
    const mod = getOmniMusicUpdaterModule();
    if (!mod) {
      return {
        status: 'failed',
        code: 'NATIVE_UPDATER_UNAVAILABLE',
        message: 'Native Android updater module is unavailable in this build.',
      };
    }

    const subscription = onProgress ? mod.addListener('downloadProgress', onProgress) : null;
    try {
      return await mod.downloadAndVerifyApk(options);
    } finally {
      subscription?.remove();
    }
  },

  installVerifiedApk: async (options) => {
    const mod = getOmniMusicUpdaterModule();
    if (!mod) {
      return {
        status: 'failed',
        code: 'NATIVE_UPDATER_UNAVAILABLE',
        message: 'Native Android updater module is unavailable in this build.',
      };
    }
    return mod.installVerifiedApk(options);
  },
};
