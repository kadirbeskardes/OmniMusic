import type { ConfigPlugin } from 'expo/config-plugins';

export declare const DESUGAR_JDK_LIBS_VERSION: string;
export declare const EXTRACTOR_PROGUARD_MARKER: string;

export declare function applyExtractorBuildGradle(contents: string): string;
export declare function applyExtractorProguardRules(contents: string): string;

export declare const withExtractorAndroidConfig: ConfigPlugin<void>;
