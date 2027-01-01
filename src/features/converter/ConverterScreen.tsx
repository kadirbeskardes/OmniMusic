import { Ionicons } from '@expo/vector-icons';
import { type RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { ScreenContainer } from '@/components/ScreenContainer';
import { STRINGS } from '@/constants/strings';
import type { RootStackParamList } from '@/navigation/types';
import {
  estimateConvertedOutputBytes,
  formatBytes,
  isTrackEligibleForConversion,
} from '@/services/converter/localConversionService';
import { useConversionStore } from '@/store/useConversionStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type {
  ConversionBitrateKbps,
  ConversionChannelCount,
  ConversionOutputFormat,
  ConversionSampleRateHz,
} from '@/types/converter';

const FORMAT_OPTIONS: readonly { readonly key: ConversionOutputFormat; readonly label: string }[] =
  [
    { key: 'm4a_aac', label: STRINGS.converter.formatOptions.m4a_aac },
    { key: 'wav_pcm', label: STRINGS.converter.formatOptions.wav_pcm },
  ];

const BITRATE_OPTIONS: readonly ConversionBitrateKbps[] = [128, 192, 256, 320];

const SAMPLE_RATE_OPTIONS: readonly {
  readonly value: ConversionSampleRateHz | null;
  readonly label: string;
}[] = [
  { value: null, label: STRINGS.converter.sampleRateOptions.original },
  { value: 44100, label: STRINGS.converter.sampleRateOptions[44100] },
  { value: 48000, label: STRINGS.converter.sampleRateOptions[48000] },
];

const CHANNEL_OPTIONS: readonly {
  readonly value: ConversionChannelCount | null;
  readonly label: string;
}[] = [
  { value: null, label: STRINGS.converter.channelOptions.original },
  { value: 1, label: STRINGS.converter.channelOptions.mono },
  { value: 2, label: STRINGS.converter.channelOptions.stereo },
];

function formatBatterySummary(
  levelPercent: number,
  isCharging: boolean,
  isPowerSaveMode: boolean,
): string {
  const base = isCharging
    ? STRINGS.converter.batteryChargingLabel(levelPercent)
    : STRINGS.converter.batteryDischargingLabel(levelPercent);
  return isPowerSaveMode && !isCharging
    ? `${base}${STRINGS.converter.batteryPowerSaveSuffix}`
    : base;
}

type ConverterRouteParams = { trackId?: string } | undefined;

export function ConverterScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<{ Converter: ConverterRouteParams }, 'Converter'>>();
  const initialTrackId = route.params?.trackId;

  const tracks = useLibraryStore((state) => state.tracks);
  const isImporting = useLibraryStore((state) => state.isImporting);
  const importLocalFiles = useLibraryStore((state) => state.importLocalFiles);

  const playTrack = usePlaybackStore((state) => state.playTrack);

  const selectedTrack = useConversionStore((state) => state.selectedTrack);
  const outputFormat = useConversionStore((state) => state.outputFormat);
  const bitrateKbps = useConversionStore((state) => state.bitrateKbps);
  const sampleRateHz = useConversionStore((state) => state.sampleRateHz);
  const channelCount = useConversionStore((state) => state.channelCount);
  const environmentCheck = useConversionStore((state) => state.environmentCheck);
  const status = useConversionStore((state) => state.status);
  const progressPercent = useConversionStore((state) => state.progressPercent);
  const elapsedMs = useConversionStore((state) => state.elapsedMs);
  const completedDetails = useConversionStore((state) => state.completedDetails);
  const convertedTrack = useConversionStore((state) => state.convertedTrack);
  const errorCode = useConversionStore((state) => state.errorCode);
  const selectTrack = useConversionStore((state) => state.selectTrack);
  const setOutputFormat = useConversionStore((state) => state.setOutputFormat);
  const setBitrateKbps = useConversionStore((state) => state.setBitrateKbps);
  const setSampleRateHz = useConversionStore((state) => state.setSampleRateHz);
  const setChannelCount = useConversionStore((state) => state.setChannelCount);
  const inspectSelectedTrack = useConversionStore((state) => state.inspectSelectedTrack);
  const startConversion = useConversionStore((state) => state.startConversion);
  const cancelConversion = useConversionStore((state) => state.cancelConversion);
  const resetConversionState = useConversionStore((state) => state.resetConversionState);

  const eligibleLocalTracks = useMemo(
    () => tracks.filter((track) => isTrackEligibleForConversion(track)),
    [tracks],
  );

  useEffect(() => {
    if (initialTrackId) {
      const requested = eligibleLocalTracks.find((track) => track.id === initialTrackId);
      if (requested && selectedTrack?.id !== requested.id) {
        selectTrack(requested);
      }
      return;
    }

    if (!selectedTrack && eligibleLocalTracks.length > 0) {
      const first = eligibleLocalTracks[0];
      if (first) {
        selectTrack(first);
      }
    }
  }, [eligibleLocalTracks, initialTrackId, selectTrack, selectedTrack]);

  const isBusy = status === 'inspecting' || status === 'converting' || status === 'cancelling';

  const fallbackEstimateBytes = useMemo(() => {
    if (!selectedTrack) {
      return 0;
    }
    return estimateConvertedOutputBytes(
      environmentCheck?.sourceBytes ?? 0,
      selectedTrack.durationMs,
      outputFormat,
      bitrateKbps,
      sampleRateHz,
      channelCount,
    );
  }, [
    bitrateKbps,
    channelCount,
    environmentCheck?.sourceBytes,
    outputFormat,
    sampleRateHz,
    selectedTrack,
  ]);

  const handleImportAndSelect = async () => {
    const outcome = await importLocalFiles();
    const firstImported = outcome?.importedTracks[0];
    if (firstImported && isTrackEligibleForConversion(firstImported)) {
      selectTrack(firstImported);
    }
  };

  const handlePlayConverted = async () => {
    if (!convertedTrack) {
      return;
    }
    navigation.navigate('Player');
    await playTrack(convertedTrack, [convertedTrack]);
  };

  const warningReasons: string[] = [];
  if (environmentCheck) {
    if (environmentCheck.isLargeFile) {
      warningReasons.push(STRINGS.converter.largeFileWarning);
    }
    if (environmentCheck.batteryWarningCode === 'LOW_BATTERY') {
      warningReasons.push(STRINGS.converter.lowBatteryWarning);
    } else if (environmentCheck.batteryWarningCode === 'POWER_SAVE_ACTIVE') {
      warningReasons.push(STRINGS.converter.powerSaveWarning);
    }
  }

  return (
    <ScreenContainer title={STRINGS.converter.title} subtitle={STRINGS.converter.subtitle}>
      <View style={styles.policyCard}>
        <View style={styles.policyHeader}>
          <Ionicons name="shield-checkmark-outline" size={20} color={COLORS.accent} />
          <Text style={styles.policyTitle}>{STRINGS.converter.policyBannerTitle}</Text>
        </View>
        <Text style={styles.policyDescription}>{STRINGS.converter.policyBannerDescription}</Text>
      </View>

      {status === 'failed' && errorCode ? (
        <FeedbackBanner
          tone="error"
          message={STRINGS.converter.errors[errorCode]}
          onDismiss={resetConversionState}
        />
      ) : null}

      {status === 'cancelled' ? (
        <FeedbackBanner
          tone="info"
          message={STRINGS.converter.cancelledMessage}
          onDismiss={resetConversionState}
        />
      ) : null}

      <Text style={styles.sectionTitle}>{STRINGS.converter.sourceSectionTitle}</Text>
      <View style={styles.sectionCard}>
        <ActionButton
          label={STRINGS.converter.pickLocalFileButton}
          icon="folder-open-outline"
          variant="secondary"
          loading={isImporting}
          disabled={isBusy}
          onPress={() => void handleImportAndSelect()}
          accessibilityLabel={STRINGS.accessibility.pickAudioFilesButton}
        />

        {eligibleLocalTracks.length === 0 ? (
          <EmptyStateCard
            icon="musical-notes-outline"
            title={STRINGS.converter.emptyLocalTitle}
            description={STRINGS.converter.emptyLocalDescription}
          />
        ) : (
          <View style={styles.trackList}>
            {eligibleLocalTracks.slice(0, 12).map((track) => {
              const isSelected = selectedTrack?.id === track.id;
              return (
                <Pressable
                  key={track.id}
                  disabled={isBusy}
                  onPress={() => selectTrack(track)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected, disabled: isBusy }}
                  accessibilityLabel={STRINGS.accessibility.converterTrackOption(track.title)}
                  style={[styles.trackRow, isSelected ? styles.trackRowSelected : null]}
                >
                  <Ionicons
                    name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={isSelected ? COLORS.accent : COLORS.textMuted}
                  />
                  <View style={styles.trackTextCol}>
                    <Text
                      style={[styles.trackTitle, isSelected ? styles.trackTitleSelected : null]}
                      numberOfLines={1}
                    >
                      {track.title}
                    </Text>
                    <Text style={styles.trackSubtitle} numberOfLines={1}>
                      {track.artist ?? STRINGS.common.unknownArtist}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      {selectedTrack ? (
        <>
          <Text style={styles.sectionTitle}>{STRINGS.converter.optionsSectionTitle}</Text>
          <View style={styles.sectionCard}>
            <Text style={styles.optionGroupLabel}>{STRINGS.converter.formatLabel}</Text>
            <View style={styles.chipRow}>
              {FORMAT_OPTIONS.map((option) => {
                const selected = outputFormat === option.key;
                return (
                  <Pressable
                    key={option.key}
                    disabled={isBusy}
                    onPress={() => setOutputFormat(option.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled: isBusy }}
                    accessibilityLabel={STRINGS.accessibility.converterFormatOption(option.label)}
                    style={[styles.optionChip, selected ? styles.optionChipSelected : null]}
                  >
                    <Text
                      style={[
                        styles.optionChipText,
                        selected ? styles.optionChipTextSelected : null,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {outputFormat === 'm4a_aac' ? (
              <>
                <Text style={styles.optionGroupLabel}>{STRINGS.converter.bitrateLabel}</Text>
                <View style={styles.chipRow}>
                  {BITRATE_OPTIONS.map((bitrate) => {
                    const selected = bitrateKbps === bitrate;
                    const label = STRINGS.converter.bitrateOptions[bitrate];
                    return (
                      <Pressable
                        key={bitrate}
                        disabled={isBusy}
                        onPress={() => setBitrateKbps(bitrate)}
                        accessibilityRole="button"
                        accessibilityState={{ selected, disabled: isBusy }}
                        accessibilityLabel={STRINGS.accessibility.converterBitrateOption(label)}
                        style={[styles.optionChip, selected ? styles.optionChipSelected : null]}
                      >
                        <Text
                          style={[
                            styles.optionChipText,
                            selected ? styles.optionChipTextSelected : null,
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            <Text style={styles.optionGroupLabel}>{STRINGS.converter.sampleRateLabel}</Text>
            <View style={styles.chipRow}>
              {SAMPLE_RATE_OPTIONS.map((option) => {
                const selected = sampleRateHz === option.value;
                return (
                  <Pressable
                    key={String(option.value)}
                    disabled={isBusy}
                    onPress={() => setSampleRateHz(option.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled: isBusy }}
                    accessibilityLabel={STRINGS.accessibility.converterSampleRateOption(
                      option.label,
                    )}
                    style={[styles.optionChip, selected ? styles.optionChipSelected : null]}
                  >
                    <Text
                      style={[
                        styles.optionChipText,
                        selected ? styles.optionChipTextSelected : null,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.optionGroupLabel}>{STRINGS.converter.channelLabel}</Text>
            <View style={styles.chipRow}>
              {CHANNEL_OPTIONS.map((option) => {
                const selected = channelCount === option.value;
                return (
                  <Pressable
                    key={String(option.value)}
                    disabled={isBusy}
                    onPress={() => setChannelCount(option.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled: isBusy }}
                    accessibilityLabel={STRINGS.accessibility.converterChannelOption(option.label)}
                    style={[styles.optionChip, selected ? styles.optionChipSelected : null]}
                  >
                    <Text
                      style={[
                        styles.optionChipText,
                        selected ? styles.optionChipTextSelected : null,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Text style={styles.sectionTitle}>{STRINGS.converter.environmentSectionTitle}</Text>
          <View style={styles.sectionCard}>
            <View style={styles.envRow}>
              <Text style={styles.envLabel}>{STRINGS.converter.selectedSourceLabel}</Text>
              <Text style={styles.envValue} numberOfLines={1}>
                {selectedTrack.title}
              </Text>
            </View>

            {environmentCheck ? (
              <>
                <View style={styles.envRow}>
                  <Text style={styles.envLabel}>{STRINGS.converter.sourceSizeLabel}</Text>
                  <Text style={styles.envValue}>
                    {formatBytes(environmentCheck.sourceBytes)}
                    {environmentCheck.isLargeFile ? ` · ${STRINGS.converter.largeFileBadge}` : ''}
                  </Text>
                </View>
                <View style={styles.envRow}>
                  <Text style={styles.envLabel}>{STRINGS.converter.estimatedSizeLabel}</Text>
                  <Text style={styles.envValue}>
                    {formatBytes(environmentCheck.estimatedOutputBytes)}
                  </Text>
                </View>
                <View style={styles.envRow}>
                  <Text style={styles.envLabel}>{STRINGS.converter.availableStorageLabel}</Text>
                  <Text style={styles.envValue}>
                    {formatBytes(environmentCheck.availableStorageBytes)}
                  </Text>
                </View>
                <View style={styles.envRow}>
                  <Text style={styles.envLabel}>{STRINGS.converter.batteryStatusLabel}</Text>
                  <Text style={styles.envValue}>
                    {formatBatterySummary(
                      environmentCheck.batteryLevelPercent,
                      environmentCheck.isCharging,
                      environmentCheck.isPowerSaveMode,
                    )}
                  </Text>
                </View>
              </>
            ) : (
              <View style={styles.envRow}>
                <Text style={styles.envLabel}>{STRINGS.converter.estimatedSizeLabel}</Text>
                <Text style={styles.envValue}>{formatBytes(fallbackEstimateBytes)}</Text>
              </View>
            )}

            <ActionButton
              label={
                status === 'inspecting'
                  ? STRINGS.converter.inspectingLabel
                  : STRINGS.converter.inspectButton
              }
              icon="hardware-chip-outline"
              variant="secondary"
              loading={status === 'inspecting'}
              disabled={isBusy}
              onPress={() => void inspectSelectedTrack()}
            />
          </View>

          {status === 'awaitingConfirmation' ? (
            <View style={styles.warningCard}>
              {warningReasons.map((reason) => (
                <Text key={reason} style={styles.warningText}>
                  {reason}
                </Text>
              ))}
              <ActionButton
                label={STRINGS.converter.confirmProceedButton}
                icon="checkmark-circle-outline"
                onPress={() => void startConversion(true)}
                accessibilityLabel={STRINGS.accessibility.converterConfirmProceedButton}
              />
              <ActionButton
                label={STRINGS.converter.confirmCancelButton}
                icon="close-outline"
                variant="secondary"
                onPress={resetConversionState}
              />
            </View>
          ) : null}

          {status === 'converting' || status === 'cancelling' ? (
            <View style={styles.progressCard}>
              <Text style={styles.progressTitle}>
                {status === 'cancelling'
                  ? STRINGS.converter.cancellingTitle
                  : STRINGS.converter.convertingTitle}
              </Text>
              <View
                style={styles.progressTrack}
                accessibilityRole="progressbar"
                accessibilityValue={{
                  min: 0,
                  max: 100,
                  now: Math.round(progressPercent),
                }}
              >
                <View
                  style={[
                    styles.progressFill,
                    { width: `${Math.max(4, Math.min(100, progressPercent))}%` },
                  ]}
                />
              </View>
              <View style={styles.progressMetaRow}>
                <Text style={styles.progressMeta}>
                  {STRINGS.converter.progressPercentLabel(progressPercent)}
                </Text>
                <Text style={styles.progressMeta}>
                  {STRINGS.converter.elapsedSecondsLabel(Math.round(elapsedMs / 1000))}
                </Text>
              </View>
              <ActionButton
                label={STRINGS.converter.cancelButton}
                icon="stop-circle-outline"
                variant="secondary"
                disabled={status === 'cancelling'}
                onPress={() => cancelConversion()}
                accessibilityLabel={STRINGS.accessibility.converterCancelButton}
              />
            </View>
          ) : null}

          {status === 'completed' && completedDetails ? (
            <View style={styles.completedCard}>
              <View style={styles.policyHeader}>
                <Ionicons name="checkmark-circle" size={22} color={COLORS.success} />
                <Text style={styles.completedTitle}>{STRINGS.converter.completedTitle}</Text>
              </View>
              <Text style={styles.policyDescription}>
                {STRINGS.converter.completedSummary(
                  completedDetails.outputFileName,
                  formatBytes(completedDetails.outputSizeBytes),
                )}
              </Text>
              {convertedTrack ? (
                <ActionButton
                  label={STRINGS.converter.playConvertedButton}
                  icon="play-outline"
                  onPress={() => void handlePlayConverted()}
                  accessibilityLabel={STRINGS.accessibility.converterPlayOutputButton}
                />
              ) : null}
              <ActionButton
                label={STRINGS.converter.convertAnotherButton}
                icon="refresh-outline"
                variant="secondary"
                onPress={resetConversionState}
              />
            </View>
          ) : null}

          {status !== 'converting' &&
          status !== 'cancelling' &&
          status !== 'awaitingConfirmation' ? (
            <ActionButton
              label={STRINGS.converter.startButton}
              icon="swap-horizontal-outline"
              loading={status === 'inspecting'}
              onPress={() => void startConversion(false)}
              accessibilityLabel={STRINGS.accessibility.converterStartButton}
            />
          ) : null}
        </>
      ) : null}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  policyCard: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.xs,
    marginBottom: SPACING.lg,
    padding: SPACING.md,
  },
  policyHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  policyTitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.accent,
    fontWeight: '700',
  },
  policyDescription: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
  },
  sectionTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
  sectionCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
    padding: SPACING.md,
  },
  trackList: {
    gap: SPACING.xs,
  },
  trackRow: {
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  trackRowSelected: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.accent,
  },
  trackTextCol: {
    flex: 1,
    gap: 2,
  },
  trackTitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  trackTitleSelected: {
    color: COLORS.accent,
  },
  trackSubtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  optionGroupLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    fontWeight: '700',
    marginTop: SPACING.xs,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  optionChip: {
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: LAYOUT.minTouchTarget - 6,
    paddingHorizontal: SPACING.md,
  },
  optionChipSelected: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
  },
  optionChipText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  optionChipTextSelected: {
    color: COLORS.accent,
  },
  envRow: {
    alignItems: 'center',
    borderBottomColor: COLORS.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: SPACING.xs,
  },
  envLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  envValue: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
    flexShrink: 1,
    fontWeight: '600',
    marginLeft: SPACING.md,
    textAlign: 'right',
  },
  warningCard: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.warning,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
    padding: SPACING.md,
  },
  warningText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.warning,
    fontWeight: '600',
  },
  progressCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.accent,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
    padding: SPACING.md,
  },
  progressTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  progressTrack: {
    backgroundColor: COLORS.background,
    borderRadius: RADII.pill,
    height: 10,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    backgroundColor: COLORS.accent,
    borderRadius: RADII.pill,
    height: '100%',
  },
  progressMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  progressMeta: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  completedCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.success,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
    padding: SPACING.md,
  },
  completedTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.success,
  },
});
