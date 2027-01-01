import { Ionicons } from '@expo/vector-icons';
import {
  BottomTabBar,
  type BottomTabBarProps,
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';
import type { ComponentProps } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MiniPlayerBar } from '@/components/MiniPlayerBar';
import { STRINGS } from '@/constants/strings';
import { HomeScreen } from '@/features/home/HomeScreen';
import { LibraryScreen } from '@/features/library/LibraryScreen';
import { PlaylistsScreen } from '@/features/playlists/PlaylistsScreen';
import { SearchAddScreen } from '@/features/search/SearchAddScreen';
import { SettingsScreen } from '@/features/settings/SettingsScreen';
import type { MainTabParamList } from '@/navigation/types';
import { COLORS } from '@/theme';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

const Tab = createBottomTabNavigator<MainTabParamList>();

const TAB_ICONS: Record<keyof MainTabParamList, { active: IoniconName; inactive: IoniconName }> = {
  Home: { active: 'home', inactive: 'home-outline' },
  SearchAdd: { active: 'search', inactive: 'search-outline' },
  Library: { active: 'musical-notes', inactive: 'musical-notes-outline' },
  Playlists: { active: 'list', inactive: 'list-outline' },
  Settings: { active: 'settings', inactive: 'settings-outline' },
};

function TabBarWithMiniPlayer(props: BottomTabBarProps) {
  return (
    <View>
      <MiniPlayerBar />
      <BottomTabBar {...props} />
    </View>
  );
}

export function MainTabNavigator() {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(8, insets.bottom);

  return (
    <Tab.Navigator
      tabBar={(props) => <TabBarWithMiniPlayer {...props} />}
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: COLORS.accent,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarStyle: {
          backgroundColor: COLORS.surface,
          borderTopColor: COLORS.border,
          height: 58 + bottomInset,
          paddingBottom: bottomInset,
          paddingTop: 6,
        },
        tabBarIcon: ({ focused, color, size }) => {
          const icons = TAB_ICONS[route.name];
          return (
            <Ionicons name={focused ? icons.active : icons.inactive} size={size} color={color} />
          );
        },
      })}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          title: STRINGS.tabs.home,
          tabBarAccessibilityLabel: STRINGS.accessibility.homeTab,
        }}
      />
      <Tab.Screen
        name="SearchAdd"
        component={SearchAddScreen}
        options={{
          title: STRINGS.tabs.searchAdd,
          tabBarAccessibilityLabel: STRINGS.accessibility.searchAddTab,
        }}
      />
      <Tab.Screen
        name="Library"
        component={LibraryScreen}
        options={{
          title: STRINGS.tabs.library,
          tabBarAccessibilityLabel: STRINGS.accessibility.libraryTab,
        }}
      />
      <Tab.Screen
        name="Playlists"
        component={PlaylistsScreen}
        options={{
          title: STRINGS.tabs.playlists,
          tabBarAccessibilityLabel: STRINGS.accessibility.playlistsTab,
        }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{
          title: STRINGS.tabs.settings,
          tabBarAccessibilityLabel: STRINGS.accessibility.settingsTab,
        }}
      />
    </Tab.Navigator>
  );
}
