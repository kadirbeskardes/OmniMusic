import type { ConfigPlugin } from 'expo/config-plugins';

export declare const TARGET_GRADLE_VERSION: string;
export declare const TARGET_GRADLE_SHA256: string;

export interface GradleWrapperVersionOptions {
  readonly version?: string;
  readonly sha256?: string;
}

export declare function updateGradleWrapperProperties(
  contents: string,
  version?: string,
  sha256?: string,
): string;

export declare const withGradleWrapperVersion: ConfigPlugin<GradleWrapperVersionOptions | void>;
