import { NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';

import { UpdateModal } from '@/features/updater/UpdateModal';
import { RootNavigator } from '@/navigation/RootNavigator';
import { cleanupStagedConversionsOnStartup } from '@/services/converter/localConversionService';
import { cleanupStagedUpdatesOnStartup } from '@/services/updater/updateService';
import { useAppShellStore } from '@/store/useAppShellStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { useUpdaterStore } from '@/store/useUpdaterStore';
import { omniMusicNavigationTheme } from '@/theme';

export function App() {
  useEffect(() => {
    void useLibraryStore.getState().initializeLibrary();
    void useAppShellStore.getState().loadLibrarySettings();
    void usePlaybackStore.getState().loadPlaybackSettings();
    void cleanupStagedUpdatesOnStartup();
    void cleanupStagedConversionsOnStartup();
    void useUpdaterStore
      .getState()
      .loadInitialState()
      .then(() => useUpdaterStore.getState().checkForUpdates('auto'));

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void useLibraryStore.getState().refreshPermissionState();
        useUpdaterStore.getState().refreshInstallPermission();
      }
    });

    return () => {
      subscription?.remove();
      usePlaybackStore.getState().disposePlayback();
    };
  }, []);

  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <NavigationContainer theme={omniMusicNavigationTheme}>
        <StatusBar style="light" />
        <RootNavigator />
        <UpdateModal />
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
