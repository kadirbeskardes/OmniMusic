import {
  type EventSubscription,
  type NativeModule,
  requireOptionalNativeModule,
} from 'expo-modules-core';

import type {
  ConversionBitrateKbps,
  ConversionChannelCount,
  ConversionErrorCode,
  ConversionOutputFormat,
  ConversionSampleRateHz,
} from '@/types/converter';

export interface NativeInspectConversionOptions {
  readonly sourceUri: string;
  readonly outputFormat: ConversionOutputFormat;
  readonly bitrateKbps: ConversionBitrateKbps;
  readonly durationMs: number;
}

export interface NativeInspectConversionResult {
  readonly ok: boolean;
  readonly sourceBytes: number;
  readonly estimatedOutputBytes: number;
  readonly availableStorageBytes: number;
  readonly hasSufficientStorage: boolean;
  readonly isLargeFile: boolean;
  readonly batteryLevelPercent: number;
  readonly isCharging: boolean;
  readonly isPowerSaveMode: boolean;
  readonly batteryWarningCode: 'NONE' | 'LOW_BATTERY' | 'POWER_SAVE_ACTIVE' | 'CRITICAL_BATTERY';
  readonly errorCode: ConversionErrorCode | null;
  readonly errorMessage: string | null;
}

export interface NativeConvertAudioOptions {
  readonly sourceUri: string;
  readonly outputTitle: string;
  readonly outputFormat: ConversionOutputFormat;
  readonly bitrateKbps: ConversionBitrateKbps;
  readonly sampleRateHz: ConversionSampleRateHz | 0;
  readonly channelCount: ConversionChannelCount | 0;
  readonly durationMs: number;
  readonly allowLowBatteryOverride: boolean;
}

export interface NativeConvertAudioResult {
  readonly status: 'completed' | 'cancelled' | 'failed';
  readonly outputUri: string | null;
  readonly outputFileName: string | null;
  readonly outputSizeBytes: number | null;
  readonly sourceSizeBytes: number | null;
  readonly durationMs: number | null;
  readonly elapsedMs: number | null;
  readonly mimeType: string | null;
  readonly errorCode: ConversionErrorCode | null;
  readonly errorMessage: string | null;
}

export interface NativeConversionProgressEvent {
  readonly jobId: string;
  readonly progressPercent: number;
  readonly elapsedMs: number;
}

type ConverterNativeEvents = {
  conversionProgress: (event: NativeConversionProgressEvent) => void;
};

export interface OmniMusicConverterNativeModule extends NativeModule<ConverterNativeEvents> {
  isAvailable(): boolean;
  getSupportedOutputFormats(): readonly ConversionOutputFormat[];
  inspectConversionEnvironment(
    options: NativeInspectConversionOptions,
  ): Promise<NativeInspectConversionResult>;
  convertLocalAudio(options: NativeConvertAudioOptions): Promise<NativeConvertAudioResult>;
  cancelConversion(): boolean;
  cleanupStagedConversions(): Promise<boolean>;
  deleteConvertedFile(fileUri: string): Promise<boolean>;
  addListener<EventName extends keyof ConverterNativeEvents>(
    eventName: EventName,
    listener: ConverterNativeEvents[EventName],
  ): EventSubscription;
}

export function getOmniMusicConverterModule(): OmniMusicConverterNativeModule | null {
  return requireOptionalNativeModule<OmniMusicConverterNativeModule>('OmniMusicConverter');
}
