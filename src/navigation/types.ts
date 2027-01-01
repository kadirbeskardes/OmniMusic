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
  Player: undefined;
  Converter: { trackId?: string } | undefined;
} & Record<string, undefined | { trackId?: string } | NavigatorScreenParams<MainTabParamList>>;
