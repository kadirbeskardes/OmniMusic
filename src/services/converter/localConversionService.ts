import {
  type ConverterRuntimeBridge,
  nativeConverterBridge,
} from '@/services/converter/nativeConverterBridge';
import type {
  BatteryWarningCode,
  ConversionBitrateKbps,
  ConversionChannelCount,
  ConversionEnvironmentCheck,
  ConversionErrorCode,
  ConversionOutputFormat,
  ConversionPresetOptions,
  ConversionProgress,
  ConversionSampleRateHz,
  ConversionSuccessDetails,
} from '@/types/converter';
import type { Track, UpsertTrackInput } from '@/types/music';

export const LARGE_FILE_THRESHOLD_BYTES = 50 * 1024 * 1024;
export const LARGE_FILE_THRESHOLD_DURATION_MS = 15 * 60 * 1000;
export const STORAGE_SAFETY_MARGIN_BYTES = 32 * 1024 * 1024;
export const LOW_BATTERY_WARNING_PERCENT = 15;
export const CRITICAL_BATTERY_BLOCK_PERCENT = 5;

export interface ConversionServiceDependencies {
  readonly bridge?: ConverterRuntimeBridge;
}

export type LocalConversionExecutionOutcome =
  | {
      readonly status: 'completed';
      readonly details: ConversionSuccessDetails;
      readonly convertedTrackInput: UpsertTrackInput;
    }
  | {
      readonly status: 'cancelled';
    }
  | {
      readonly status: 'failed';
      readonly code: ConversionErrorCode;
    };

export function validateLocalSourceUri(rawUri: string | null | undefined): string | null {
  if (!rawUri) {
    return null;
  }
  const trimmed = rawUri.trim();
  if (!trimmed || /[\0\r\n]/.test(trimmed)) {
    return null;
  }
  const lower = trimmed.toLowerCase();
  if (!lower.startsWith('file://') && !lower.startsWith('content://')) {
    return null;
  }
  if (lower.startsWith('file://')) {
    const pathPart = trimmed.slice('file://'.length);
    if (!pathPart || pathPart.includes('..') || pathPart.includes('\\')) {
      return null;
    }
    const lowerPath = pathPart.toLowerCase();
    if (
      lowerPath.endsWith('.apk') ||
      lowerPath.endsWith('.jks') ||
      lowerPath.endsWith('.keystore') ||
      lowerPath.endsWith('.db') ||
      lowerPath.endsWith('.sqlite') ||
      lowerPath.endsWith('.part')
    ) {
      return null;
    }
  }
  return trimmed;
}

export function getConversionEligibilityError(
  track: Track | null | undefined,
): ConversionErrorCode | null {
  if (!track) {
    return 'INVALID_SOURCE_URI';
  }
  if (track.playbackMode !== 'local_file') {
    return 'REMOTE_TRACK_NOT_ELIGIBLE';
  }
  if (track.providerId !== 'local_file' && track.providerId !== 'local_mediastore') {
    return 'REMOTE_TRACK_NOT_ELIGIBLE';
  }
  return validateLocalSourceUri(track.localUri) !== null ? null : 'INVALID_SOURCE_URI';
}

/**
 * Ensures only user-authorized local audio tracks can enter the Media3 conversion pipeline.
 */
export function isTrackEligibleForConversion(track: Track | null | undefined): boolean {
  return getConversionEligibilityError(track) === null;
}

export function estimateConvertedOutputBytes(
  sourceBytes: number,
  durationMs: number | null,
  outputFormat: ConversionOutputFormat,
  bitrateKbps: ConversionBitrateKbps,
  sampleRateHz: ConversionSampleRateHz | null = null,
  channelCount: ConversionChannelCount | null = null,
): number {
  if (durationMs && durationMs > 0) {
    const seconds = durationMs / 1000;
    if (outputFormat === 'wav_pcm') {
      const rate = sampleRateHz ?? 48_000;
      const channels = channelCount ?? 2;
      return Math.ceil(seconds * rate * channels * 2) + 44;
    }
    const bytesPerSecond = (bitrateKbps * 1000) / 8;
    return Math.ceil(seconds * bytesPerSecond * 1.05) + 8192;
  }

  if (sourceBytes > 0) {
    if (outputFormat === 'wav_pcm') {
      return Math.max(512 * 1024, Math.ceil(sourceBytes * 10));
    }
    return Math.max(64 * 1024, Math.ceil(sourceBytes * 1.15));
  }

  return 16 * 1024 * 1024;
}

export function evaluateBatteryWarning(
  batteryLevelPercent: number,
  isCharging: boolean,
  isPowerSaveMode: boolean,
): BatteryWarningCode {
  if (batteryLevelPercent < 0) {
    return isPowerSaveMode ? 'POWER_SAVE_ACTIVE' : 'NONE';
  }
  if (!isCharging && batteryLevelPercent <= CRITICAL_BATTERY_BLOCK_PERCENT) {
    return 'CRITICAL_BATTERY';
  }
  if (!isCharging && batteryLevelPercent <= LOW_BATTERY_WARNING_PERCENT) {
    return 'LOW_BATTERY';
  }
  if (isPowerSaveMode && !isCharging) {
    return 'POWER_SAVE_ACTIVE';
  }
  return 'NONE';
}

export function requiresConfirmationBeforeConvert(check: ConversionEnvironmentCheck): boolean {
  if (!check.ok || !check.hasSufficientStorage) {
    return false;
  }
  if (check.batteryWarningCode === 'CRITICAL_BATTERY') {
    return false;
  }
  if (
    check.batteryWarningCode === 'LOW_BATTERY' ||
    check.batteryWarningCode === 'POWER_SAVE_ACTIVE'
  ) {
    return true;
  }
  return check.isLargeFile;
}

export function buildConvertedTrackTitle(
  originalTitle: string,
  outputFormat: ConversionOutputFormat,
  bitrateKbps: ConversionBitrateKbps,
): string {
  const cleanTitle = originalTitle.trim().replace(/\s+\((?:M4A(?:\s+\d+\s+kbps)?|WAV)\)$/i, '');
  const tag = outputFormat === 'wav_pcm' ? 'WAV' : `M4A ${bitrateKbps} kbps`;
  return `${cleanTitle || 'Track'} (${tag})`;
}

export function buildConvertedUpsertTrackInput(
  sourceTrack: Track,
  details: ConversionSuccessDetails,
  options: ConversionPresetOptions,
): UpsertTrackInput {
  return {
    providerId: 'local_file',
    providerContentId: details.outputFileName,
    title: buildConvertedTrackTitle(sourceTrack.title, options.outputFormat, options.bitrateKbps),
    artist: sourceTrack.artist,
    album: sourceTrack.album,
    durationMs: details.durationMs ?? sourceTrack.durationMs,
    artworkUri: sourceTrack.artworkUri,
    localUri: details.outputUri,
    playbackMode: 'local_file',
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `${mb.toFixed(1)} MB`;
  }
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export async function inspectLocalTrackConversion(
  track: Track,
  options: ConversionPresetOptions,
  deps: ConversionServiceDependencies = {},
): Promise<ConversionEnvironmentCheck> {
  const eligibilityError = getConversionEligibilityError(track);
  if (eligibilityError !== null) {
    return {
      ok: false,
      sourceBytes: 0,
      estimatedOutputBytes: 0,
      availableStorageBytes: 0,
      hasSufficientStorage: false,
      isLargeFile: false,
      batteryLevelPercent: -1,
      isCharging: false,
      isPowerSaveMode: false,
      batteryWarningCode: 'NONE',
      errorCode: eligibilityError,
      errorMessage: null,
    };
  }

  const bridge = deps.bridge ?? nativeConverterBridge;
  if (!bridge.isSupported()) {
    return {
      ok: false,
      sourceBytes: 0,
      estimatedOutputBytes: 0,
      availableStorageBytes: 0,
      hasSufficientStorage: false,
      isLargeFile: (track.durationMs ?? 0) >= LARGE_FILE_THRESHOLD_DURATION_MS,
      batteryLevelPercent: -1,
      isCharging: false,
      isPowerSaveMode: false,
      batteryWarningCode: 'NONE',
      errorCode: 'CONVERTER_UNAVAILABLE',
      errorMessage: null,
    };
  }

  return bridge.inspectEnvironment({
    sourceUri: track.localUri ?? '',
    outputFormat: options.outputFormat,
    bitrateKbps: options.bitrateKbps,
    durationMs: track.durationMs ?? 0,
  });
}

export async function convertLocalTrack(
  track: Track,
  options: ConversionPresetOptions,
  allowLowBatteryOverride: boolean,
  onProgress?: (progress: ConversionProgress) => void,
  deps: ConversionServiceDependencies = {},
): Promise<LocalConversionExecutionOutcome> {
  const eligibilityError = getConversionEligibilityError(track);
  if (eligibilityError !== null || !track.localUri) {
    return {
      status: 'failed',
      code: eligibilityError ?? 'INVALID_SOURCE_URI',
    };
  }

  const bridge = deps.bridge ?? nativeConverterBridge;
  if (!bridge.isSupported()) {
    return {
      status: 'failed',
      code: 'CONVERTER_UNAVAILABLE',
    };
  }

  const nativeResult = await bridge.convertLocalAudio(
    {
      sourceUri: track.localUri,
      outputTitle: track.title,
      outputFormat: options.outputFormat,
      bitrateKbps: options.bitrateKbps,
      sampleRateHz: options.sampleRateHz ?? 0,
      channelCount: options.channelCount ?? 0,
      durationMs: track.durationMs ?? 0,
      allowLowBatteryOverride,
    },
    onProgress,
  );

  if (nativeResult.status === 'cancelled') {
    return { status: 'cancelled' };
  }

  if (
    nativeResult.status !== 'completed' ||
    !nativeResult.outputUri ||
    !nativeResult.outputFileName
  ) {
    return {
      status: 'failed',
      code: nativeResult.errorCode ?? 'TRANSCODE_FAILED',
    };
  }

  const validatedOutputUri = validateLocalSourceUri(nativeResult.outputUri);
  if (!validatedOutputUri || validatedOutputUri === track.localUri) {
    return {
      status: 'failed',
      code: 'TRANSCODE_FAILED',
    };
  }

  const details: ConversionSuccessDetails = {
    outputUri: validatedOutputUri,
    outputFileName: nativeResult.outputFileName,
    outputSizeBytes: nativeResult.outputSizeBytes ?? 0,
    sourceSizeBytes: nativeResult.sourceSizeBytes ?? 0,
    durationMs: nativeResult.durationMs ?? track.durationMs,
    elapsedMs: nativeResult.elapsedMs ?? 0,
    mimeType:
      nativeResult.mimeType ?? (options.outputFormat === 'wav_pcm' ? 'audio/wav' : 'audio/mp4'),
  };

  return {
    status: 'completed',
    details,
    convertedTrackInput: buildConvertedUpsertTrackInput(track, details, options),
  };
}

export function cancelActiveLocalConversion(deps: ConversionServiceDependencies = {}): boolean {
  const bridge = deps.bridge ?? nativeConverterBridge;
  return bridge.cancelConversion();
}

export async function cleanupStagedConversionsOnStartup(
  deps: ConversionServiceDependencies = {},
): Promise<boolean> {
  const bridge = deps.bridge ?? nativeConverterBridge;
  if (!bridge.isSupported()) {
    return false;
  }
  return bridge.cleanupStagedConversions();
}
