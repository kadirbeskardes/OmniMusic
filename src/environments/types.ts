import type { ComponentType } from 'react';

export type AppVariant = 'test' | 'production';

export type LogLevel = 'debug' | 'warn';

export interface UpdateChannelConfig {
  readonly enabled: boolean;
  readonly manifestUrl: string | null;
  readonly pinnedCertSha256: string | null;
  readonly allowedApkHosts: readonly string[];
}

export interface AppEnvironmentConfig {
  readonly variant: AppVariant;
  readonly appLabel: string;
  readonly applicationId: string;
  readonly databaseName: string;
  readonly logLevel: LogLevel;
  readonly debugToolsEnabled: boolean;
  readonly allowMockServices: boolean;
  readonly updateChannel: UpdateChannelConfig;
}

export interface EnvironmentRouteDefinition {
  readonly name: string;
  readonly component: ComponentType;
  readonly title: string;
}

export interface VersionPressAction {
  readonly enabled: boolean;
  readonly onPress?: () => void;
  readonly hintText: string | null;
}

export interface DebugEntryModule {
  readonly extraRoutes: readonly EnvironmentRouteDefinition[];
  readonly useVersionPressAction: () => VersionPressAction;
}
