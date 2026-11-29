import * as Application from 'expo-application';
import Constants from 'expo-constants';

import { appEnvironmentConfig } from '@env/app-config';
import type { AppVariant } from '@/environments/types';

export interface AppRuntimeInfo {
  readonly appLabel: string;
  readonly applicationId: string;
  readonly versionName: string;
  readonly versionCode: string;
  readonly variant: AppVariant;
  readonly databaseName: string;
  readonly logLevel: string;
}

/**
 * Resolves application metadata from native APIs with safe build-time fallbacks.
 */
export function getAppRuntimeInfo(): AppRuntimeInfo {
  const configVersion = Constants.expoConfig?.version ?? '0.1.0';
  const nativeVersion = Application.nativeApplicationVersion ?? configVersion;
  const nativeBuild = Application.nativeBuildVersion ?? '1';
  const applicationId = Application.applicationId ?? appEnvironmentConfig.applicationId;

  return {
    appLabel: appEnvironmentConfig.appLabel,
    applicationId,
    versionName: nativeVersion,
    versionCode: nativeBuild,
    variant: appEnvironmentConfig.variant,
    databaseName: appEnvironmentConfig.databaseName,
    logLevel: appEnvironmentConfig.logLevel,
  };
}
