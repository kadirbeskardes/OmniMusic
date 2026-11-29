import type { ConfigContext, ExpoConfig } from 'expo/config';

type AppVariant = 'test' | 'production';

function resolveVariant(): AppVariant {
  return process.env.APP_VARIANT === 'production' ? 'production' : 'test';
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = resolveVariant();
  const isProduction = variant === 'production';

  return {
    ...config,
    name: isProduction ? 'OmniMusic' : 'OmniMusic Test',
    slug: 'omnimusic',
    version: '0.1.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'dark',
    backgroundColor: '#0B0D12',
    scheme: isProduction ? 'omnimusic' : 'omnimusic-test',
    android: {
      package: isProduction ? 'com.omnimusic.app' : 'com.omnimusic.app.dev',
      versionCode: 1,
      adaptiveIcon: {
        backgroundColor: '#0B0D12',
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      blockedPermissions: ['android.permission.RECORD_AUDIO'],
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
          enableBackgroundPlayback: false,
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
  };
};
