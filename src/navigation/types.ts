import type { NavigatorScreenParams } from '@react-navigation/native';

export type MainTabParamList = {
  Home: undefined;
  SearchAdd: undefined;
  Library: undefined;
  Playlists: undefined;
  Settings: undefined;
};

export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList>;
} & Record<string, undefined | NavigatorScreenParams<MainTabParamList>>;
