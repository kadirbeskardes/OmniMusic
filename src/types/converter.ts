export type ConversionOutputFormat = 'm4a_aac' | 'wav_pcm';

export type ConversionBitrateKbps = 128 | 192 | 256 | 320;

export type ConversionSampleRateHz = 44100 | 48000;

export type ConversionChannelCount = 1 | 2;

export type BatteryWarningCode = 'NONE' | 'LOW_BATTERY' | 'POWER_SAVE_ACTIVE' | 'CRITICAL_BATTERY';

export type ConversionErrorCode =
  | 'CONVERTER_UNAVAILABLE'
  | 'REMOTE_TRACK_NOT_ELIGIBLE'
  | 'INVALID_SOURCE_URI'
  | 'SOURCE_NOT_FOUND'
  | 'UNSUPPORTED_FORMAT'
  | 'INSUFFICIENT_STORAGE'
  | 'CRITICAL_BATTERY'
  | 'LOW_BATTERY_CONFIRMATION_REQUIRED'
  | 'CONVERSION_IN_PROGRESS'
  | 'TRANSCODE_FAILED';

export interface ConversionPresetOptions {
  readonly outputFormat: ConversionOutputFormat;
  readonly bitrateKbps: ConversionBitrateKbps;
  readonly sampleRateHz: ConversionSampleRateHz | null;
  readonly channelCount: ConversionChannelCount | null;
}

export interface ConversionEnvironmentCheck {
  readonly ok: boolean;
  readonly sourceBytes: number;
  readonly estimatedOutputBytes: number;
  readonly availableStorageBytes: number;
  readonly hasSufficientStorage: boolean;
  readonly isLargeFile: boolean;
  readonly batteryLevelPercent: number;
  readonly isCharging: boolean;
  readonly isPowerSaveMode: boolean;
  readonly batteryWarningCode: BatteryWarningCode;
  readonly errorCode: ConversionErrorCode | null;
  readonly errorMessage: string | null;
}

export interface ConversionProgress {
  readonly jobId: string;
  readonly progressPercent: number;
  readonly elapsedMs: number;
}

export interface ConversionSuccessDetails {
  readonly outputUri: string;
  readonly outputFileName: string;
  readonly outputSizeBytes: number;
  readonly sourceSizeBytes: number;
  readonly durationMs: number | null;
  readonly elapsedMs: number;
  readonly mimeType: string;
}

export type ConversionStatus =
  | 'idle'
  | 'inspecting'
  | 'awaitingConfirmation'
  | 'converting'
  | 'cancelling'
  | 'completed'
  | 'cancelled'
  | 'failed';
