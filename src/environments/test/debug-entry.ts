import { useNavigation } from '@react-navigation/native';
import { useState } from 'react';

import { DebugMenuScreen } from '@/debug/DebugMenuScreen';
import { DEBUG_STRINGS } from '@/debug/strings';
import type { DebugEntryModule } from '@/environments/types';

const DEBUG_TAP_THRESHOLD = 5;
const DEBUG_ROUTE_NAME = 'TestDiagnostics';

function useTestVersionPressAction() {
  const navigation = useNavigation();
  const [tapCount, setTapCount] = useState(0);

  const onPress = () => {
    const nextCount = tapCount + 1;
    if (nextCount >= DEBUG_TAP_THRESHOLD) {
      setTapCount(0);
      navigation.navigate(DEBUG_ROUTE_NAME as never);
      return;
    }
    setTapCount(nextCount);
  };

  const remaining = DEBUG_TAP_THRESHOLD - tapCount;
  const hintText = tapCount > 0 && remaining > 0 ? DEBUG_STRINGS.unlockHint(remaining) : null;

  return {
    enabled: true,
    onPress,
    hintText,
  };
}

/**
 * Test builds expose the developer menu from `src/debug/`.
 */
export const debugEntry: DebugEntryModule = {
  extraRoutes: [
    {
      name: DEBUG_ROUTE_NAME,
      component: DebugMenuScreen,
      title: DEBUG_STRINGS.screenTitle,
    },
  ],
  useVersionPressAction: useTestVersionPressAction,
};
