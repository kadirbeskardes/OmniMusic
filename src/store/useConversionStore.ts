import { create } from 'zustand';

import { runWithDatabase } from '@/database/client';
import { upsertTracks } from '@/database/trackRepository';
import {
  cancelActiveLocalConversion,
  convertLocalTrack,
  getConversionEligibilityError,
  inspectLocalTrackConversion,
  requiresConfirmationBeforeConvert,
} from '@/services/converter/localConversionService';
import type { ConverterRuntimeBridge } from '@/services/converter/nativeConverterBridge';
import { useLibraryStore } from '@/store/useLibraryStore';
import type {
  ConversionBitrateKbps,
  ConversionChannelCount,
  ConversionEnvironmentCheck,
  ConversionErrorCode,
  ConversionOutputFormat,
  ConversionPresetOptions,
  ConversionSampleRateHz,
  ConversionStatus,
  ConversionSuccessDetails,
} from '@/types/converter';
import type { Track } from '@/types/music';

interface ConversionState {
  readonly selectedTrack: Track | null;
  readonly outputFormat: ConversionOutputFormat;
  readonly bitrateKbps: ConversionBitrateKbps;
  readonly sampleRateHz: ConversionSampleRateHz | null;
  readonly channelCount: ConversionChannelCount | null;
  readonly environmentCheck: ConversionEnvironmentCheck | null;
  readonly status: ConversionStatus;
  readonly progressPercent: number;
  readonly elapsedMs: number;
  readonly completedDetails: ConversionSuccessDetails | null;
  readonly convertedTrack: Track | null;
  readonly errorCode: ConversionErrorCode | null;
  readonly selectTrack: (track: Track | null) => void;
  readonly setOutputFormat: (outputFormat: ConversionOutputFormat) => void;
  readonly setBitrateKbps: (bitrateKbps: ConversionBitrateKbps) => void;
  readonly setSampleRateHz: (sampleRateHz: ConversionSampleRateHz | null) => void;
  readonly setChannelCount: (channelCount: ConversionChannelCount | null) => void;
  readonly inspectSelectedTrack: (
    bridge?: ConverterRuntimeBridge,
  ) => Promise<ConversionEnvironmentCheck | null>;
  readonly startConversion: (
    allowLowBatteryOverride?: boolean,
    bridge?: ConverterRuntimeBridge,
  ) => Promise<void>;
  readonly cancelConversion: (bridge?: ConverterRuntimeBridge) => void;
  readonly resetConversionState: () => void;
}

let activeConversionRequestId = 0;

function getPresetOptions(state: ConversionState): ConversionPresetOptions {
  return {
    outputFormat: state.outputFormat,
    bitrateKbps: state.bitrateKbps,
    sampleRateHz: state.sampleRateHz,
    channelCount: state.channelCount,
  };
}

export const useConversionStore = create<ConversionState>((set, get) => ({
  selectedTrack: null,
  outputFormat: 'm4a_aac',
  bitrateKbps: 192,
  sampleRateHz: null,
  channelCount: null,
  environmentCheck: null,
  status: 'idle',
  progressPercent: 0,
  elapsedMs: 0,
  completedDetails: null,
  convertedTrack: null,
  errorCode: null,

  selectTrack: (track) => {
    const currentStatus = get().status;
    if (currentStatus === 'converting' || currentStatus === 'cancelling') {
      return;
    }
    set({
      selectedTrack: track,
      environmentCheck: null,
      status: 'idle',
      progressPercent: 0,
      elapsedMs: 0,
      completedDetails: null,
      convertedTrack: null,
      errorCode: null,
    });
  },

  setOutputFormat: (outputFormat) => {
    const currentStatus = get().status;
    if (currentStatus === 'converting' || currentStatus === 'cancelling') {
      return;
    }
    set({
      outputFormat,
      environmentCheck: null,
      status: 'idle',
      completedDetails: null,
      convertedTrack: null,
      errorCode: null,
    });
  },

  setBitrateKbps: (bitrateKbps) => {
    const currentStatus = get().status;
    if (currentStatus === 'converting' || currentStatus === 'cancelling') {
      return;
    }
    set({
      bitrateKbps,
      environmentCheck: null,
      status: 'idle',
      completedDetails: null,
      convertedTrack: null,
      errorCode: null,
    });
  },

  setSampleRateHz: (sampleRateHz) => {
    const currentStatus = get().status;
    if (currentStatus === 'converting' || currentStatus === 'cancelling') {
      return;
    }
    set({
      sampleRateHz,
      environmentCheck: null,
      status: 'idle',
      completedDetails: null,
      convertedTrack: null,
      errorCode: null,
    });
  },

  setChannelCount: (channelCount) => {
    const currentStatus = get().status;
    if (currentStatus === 'converting' || currentStatus === 'cancelling') {
      return;
    }
    set({
      channelCount,
      environmentCheck: null,
      status: 'idle',
      completedDetails: null,
      convertedTrack: null,
      errorCode: null,
    });
  },

  inspectSelectedTrack: async (bridge) => {
    const state = get();
    const track = state.selectedTrack;
    if (!track) {
      return null;
    }
    const requestId = ++activeConversionRequestId;
    set({ status: 'inspecting', errorCode: null });

    const check = await inspectLocalTrackConversion(track, getPresetOptions(state), { bridge });
    if (requestId !== activeConversionRequestId) {
      return check;
    }

    if (
      !check.ok ||
      !check.hasSufficientStorage ||
      check.batteryWarningCode === 'CRITICAL_BATTERY'
    ) {
      const resolvedError: ConversionErrorCode =
        check.errorCode ??
        (!check.hasSufficientStorage
          ? 'INSUFFICIENT_STORAGE'
          : check.batteryWarningCode === 'CRITICAL_BATTERY'
            ? 'CRITICAL_BATTERY'
            : 'TRANSCODE_FAILED');
      set({
        environmentCheck: check,
        status: 'failed',
        errorCode: resolvedError,
      });
      return check;
    }

    set({
      environmentCheck: check,
      status: 'idle',
      errorCode: null,
    });
    return check;
  },

  startConversion: async (allowLowBatteryOverride = false, bridge) => {
    const state = get();
    if (state.status === 'converting' || state.status === 'cancelling') {
      return;
    }
    const track = state.selectedTrack;
    const eligibilityError = getConversionEligibilityError(track);
    if (!track || eligibilityError !== null) {
      set({
        status: 'failed',
        errorCode: eligibilityError ?? 'INVALID_SOURCE_URI',
      });
      return;
    }

    const requestId = ++activeConversionRequestId;
    const presetOptions = getPresetOptions(state);

    if (!allowLowBatteryOverride) {
      set({
        status: 'inspecting',
        progressPercent: 0,
        elapsedMs: 0,
        completedDetails: null,
        convertedTrack: null,
        errorCode: null,
      });
      const envCheck = await inspectLocalTrackConversion(track, presetOptions, { bridge });
      if (requestId !== activeConversionRequestId) {
        return;
      }

      if (
        !envCheck.ok ||
        !envCheck.hasSufficientStorage ||
        envCheck.batteryWarningCode === 'CRITICAL_BATTERY'
      ) {
        const code: ConversionErrorCode =
          envCheck.errorCode ??
          (!envCheck.hasSufficientStorage
            ? 'INSUFFICIENT_STORAGE'
            : envCheck.batteryWarningCode === 'CRITICAL_BATTERY'
              ? 'CRITICAL_BATTERY'
              : 'TRANSCODE_FAILED');
        set({
          environmentCheck: envCheck,
          status: 'failed',
          errorCode: code,
        });
        return;
      }

      if (requiresConfirmationBeforeConvert(envCheck)) {
        set({
          environmentCheck: envCheck,
          status: 'awaitingConfirmation',
          errorCode: null,
        });
        return;
      }
      set({ environmentCheck: envCheck });
    }

    set({
      status: 'converting',
      progressPercent: 0,
      elapsedMs: 0,
      completedDetails: null,
      convertedTrack: null,
      errorCode: null,
    });

    const outcome = await convertLocalTrack(
      track,
      presetOptions,
      allowLowBatteryOverride,
      (progress) => {
        if (requestId !== activeConversionRequestId) {
          return;
        }
        set({
          progressPercent: Math.max(0, Math.min(100, progress.progressPercent)),
          elapsedMs: Math.max(0, progress.elapsedMs),
        });
      },
      { bridge },
    );

    if (requestId !== activeConversionRequestId) {
      return;
    }

    if (outcome.status === 'cancelled') {
      set({
        status: 'cancelled',
        progressPercent: 0,
        errorCode: null,
      });
      return;
    }

    if (outcome.status === 'failed') {
      set({
        status: 'failed',
        errorCode: outcome.code,
      });
      return;
    }

    let persistedTrack: Track | null = null;
    try {
      const savedTracks = await runWithDatabase((db) =>
        upsertTracks(db, [outcome.convertedTrackInput]),
      );
      persistedTrack = savedTracks[0] ?? null;
      await useLibraryStore.getState().refreshLibraryData();
    } catch {
      // Even if library persistence fails, the converted local file exists safely.
    }

    if (requestId !== activeConversionRequestId) {
      return;
    }

    set({
      status: 'completed',
      progressPercent: 100,
      elapsedMs: outcome.details.elapsedMs,
      completedDetails: outcome.details,
      convertedTrack: persistedTrack,
      errorCode: null,
    });
  },

  cancelConversion: (bridge) => {
    const state = get();
    if (state.status !== 'converting') {
      return;
    }
    set({ status: 'cancelling' });
    cancelActiveLocalConversion({ bridge });
  },

  resetConversionState: () => {
    activeConversionRequestId += 1;
    set({
      environmentCheck: null,
      status: 'idle',
      progressPercent: 0,
      elapsedMs: 0,
      completedDetails: null,
      convertedTrack: null,
      errorCode: null,
    });
  },
}));
