import type { ConfigContext, ExpoConfig } from 'expo/config';

import { withExtractorAndroidConfig } from './plugins/withExtractorAndroidConfig';
import { withGradleWrapperVersion } from './plugins/withGradleWrapperVersion';

type AppVariant = 'test' | 'production';

const BASE_APP_VERSION = '0.1.0';
const BASE_ANDROID_VERSION_CODE = 1;

function resolveVariant(): AppVariant {
  return process.env.APP_VARIANT === 'production' ? 'production' : 'test';
}

function resolveVersionName(isProduction: boolean): string {
  if (isProduction) {
    return BASE_APP_VERSION;
  }
  const raw = process.env.TEST_VERSION_NAME?.trim();
  return raw && raw.length > 0 ? raw : BASE_APP_VERSION;
}

function resolveAndroidVersionCode(isProduction: boolean): number {
  if (isProduction) {
    return BASE_ANDROID_VERSION_CODE;
  }
  const raw = process.env.TEST_ANDROID_VERSION_CODE?.trim();
  if (!raw) {
    return BASE_ANDROID_VERSION_CODE;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : BASE_ANDROID_VERSION_CODE;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = resolveVariant();
  const isProduction = variant === 'production';

  return withExtractorAndroidConfig(
    withGradleWrapperVersion({
      ...config,
      name: isProduction ? 'OmniMusic' : 'OmniMusic Test',
      slug: 'omnimusic',
      version: resolveVersionName(isProduction),
      orientation: 'portrait',
      icon: './assets/icon.png',
      userInterfaceStyle: 'dark',
      backgroundColor: '#0B0D12',
      scheme: isProduction ? 'omnimusic' : 'omnimusic-test',
      android: {
        package: isProduction ? 'com.omnimusic.app' : 'com.omnimusic.app.dev',
        versionCode: resolveAndroidVersionCode(isProduction),
        adaptiveIcon: {
          backgroundColor: '#0B0D12',
          foregroundImage: './assets/android-icon-foreground.png',
          backgroundImage: './assets/android-icon-background.png',
          monochromeImage: './assets/android-icon-monochrome.png',
        },
        blockedPermissions: [
          'android.permission.RECORD_AUDIO',
          'android.permission.SYSTEM_ALERT_WINDOW',
        ],
        predictiveBackGestureEnabled: false,
      },
      web: {
        favicon: './assets/favicon.png',
      },
      plugins: [
        ...(isProduction ? [] : ['expo-dev-client']),
        'expo-sqlite',
        [
          'expo-media-library',
          {
            granularPermissions: ['audio'],
            isAccessMediaLocationEnabled: false,
          },
        ],
        [
          'expo-audio',
          {
            microphonePermission: false,
            recordAudioAndroid: false,
            enableBackgroundPlayback: true,
            enableBackgroundRecording: false,
          },
        ],
        [
          'expo-splash-screen',
          {
            image: './assets/splash-icon.png',
            imageWidth: 200,
            resizeMode: 'contain',
            backgroundColor: '#0B0D12',
          },
        ],
        [
          'expo-build-properties',
          {
            android: {
              minSdkVersion: 24,
            },
          },
        ],
      ],
      extra: {
        appVariant: variant,
      },
    }),
  );
};
