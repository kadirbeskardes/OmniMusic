import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { debugEntry } from '@env/debug-entry';
import { STRINGS } from '@/constants/strings';
import { ConverterScreen } from '@/features/converter/ConverterScreen';
import { PlayerScreen } from '@/features/player/PlayerScreen';
import { MainTabNavigator } from '@/navigation/MainTabNavigator';
import type { RootStackParamList } from '@/navigation/types';
import { COLORS } from '@/theme';

const Stack = createNativeStackNavigator<RootStackParamList>();

export function RootNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: COLORS.surface },
        headerTintColor: COLORS.textPrimary,
        contentStyle: { backgroundColor: COLORS.background },
      }}
    >
      <Stack.Screen name="MainTabs" component={MainTabNavigator} options={{ headerShown: false }} />
      <Stack.Screen
        name="Player"
        component={PlayerScreen}
        options={{ headerShown: false, presentation: 'modal' }}
      />
      <Stack.Screen
        name="Converter"
        component={ConverterScreen}
        options={{ title: STRINGS.converter.title }}
      />
      {debugEntry.extraRoutes.map((route) => (
        <Stack.Screen
          key={route.name}
          name={route.name}
          component={route.component}
          options={{ title: route.title }}
        />
      ))}
    </Stack.Navigator>
  );
}
