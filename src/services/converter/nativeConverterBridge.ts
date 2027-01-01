import {
  getOmniMusicConverterModule,
  type NativeConversionProgressEvent,
  type NativeConvertAudioOptions,
  type NativeConvertAudioResult,
  type NativeInspectConversionOptions,
  type NativeInspectConversionResult,
} from '../../../modules/omnimusic-converter';

import type { ConversionOutputFormat, ConversionProgress } from '@/types/converter';

export interface ConverterRuntimeBridge {
  isSupported(): boolean;
  getSupportedOutputFormats(): readonly ConversionOutputFormat[];
  inspectEnvironment(
    options: NativeInspectConversionOptions,
  ): Promise<NativeInspectConversionResult>;
  convertLocalAudio(
    options: NativeConvertAudioOptions,
    onProgress?: (progress: ConversionProgress) => void,
  ): Promise<NativeConvertAudioResult>;
  cancelConversion(): boolean;
  cleanupStagedConversions(): Promise<boolean>;
  deleteConvertedFile(fileUri: string): Promise<boolean>;
}

const DEFAULT_SUPPORTED_FORMATS: readonly ConversionOutputFormat[] = ['m4a_aac', 'wav_pcm'];

export const nativeConverterBridge: ConverterRuntimeBridge = {
  isSupported(): boolean {
    try {
      const mod = getOmniMusicConverterModule();
      return mod !== null && mod.isAvailable();
    } catch {
      return false;
    }
  },

  getSupportedOutputFormats(): readonly ConversionOutputFormat[] {
    try {
      const mod = getOmniMusicConverterModule();
      return mod ? mod.getSupportedOutputFormats() : DEFAULT_SUPPORTED_FORMATS;
    } catch {
      return DEFAULT_SUPPORTED_FORMATS;
    }
  },

  async inspectEnvironment(
    options: NativeInspectConversionOptions,
  ): Promise<NativeInspectConversionResult> {
    const mod = getOmniMusicConverterModule();
    if (!mod) {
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
        errorCode: 'CONVERTER_UNAVAILABLE',
        errorMessage: 'Native Media3 audio converter module is not available in this build.',
      };
    }
    return mod.inspectConversionEnvironment(options);
  },

  async convertLocalAudio(
    options: NativeConvertAudioOptions,
    onProgress?: (progress: ConversionProgress) => void,
  ): Promise<NativeConvertAudioResult> {
    const mod = getOmniMusicConverterModule();
    if (!mod) {
      return {
        status: 'failed',
        outputUri: null,
        outputFileName: null,
        outputSizeBytes: null,
        sourceSizeBytes: null,
        durationMs: null,
        elapsedMs: null,
        mimeType: null,
        errorCode: 'CONVERTER_UNAVAILABLE',
        errorMessage: 'Native Media3 audio converter module is not available in this build.',
      };
    }

    const subscription = onProgress
      ? mod.addListener('conversionProgress', (event: NativeConversionProgressEvent) => {
          onProgress({
            jobId: event.jobId,
            progressPercent: event.progressPercent,
            elapsedMs: event.elapsedMs,
          });
        })
      : null;

    try {
      return await mod.convertLocalAudio(options);
    } finally {
      subscription?.remove();
    }
  },

  cancelConversion(): boolean {
    try {
      const mod = getOmniMusicConverterModule();
      return mod ? mod.cancelConversion() : false;
    } catch {
      return false;
    }
  },

  async cleanupStagedConversions(): Promise<boolean> {
    try {
      const mod = getOmniMusicConverterModule();
      return mod ? await mod.cleanupStagedConversions() : false;
    } catch {
      return false;
    }
  },

  async deleteConvertedFile(fileUri: string): Promise<boolean> {
    try {
      const mod = getOmniMusicConverterModule();
      return mod ? await mod.deleteConvertedFile(fileUri) : false;
    } catch {
      return false;
    }
  },
};
