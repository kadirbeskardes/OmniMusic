import { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { appEnvironmentConfig } from '@env/app-config';
import { ActionButton } from '@/components/ActionButton';
import { ScreenContainer } from '@/components/ScreenContainer';
import { runWithDatabase } from '@/database/client';
import { getDatabaseInspection } from '@/database/trackRepository';
import { DEBUG_STRINGS } from '@/debug/strings';
import {
  resetTestUpdaterState,
  simulateTestUpdateError,
  simulateTestUpdatePrompt,
} from '@/debug/updaterSimulator';
import {
  clearProviderDiagnostics,
  getRecentProviderDiagnostics,
  listMediaProviders,
  resolveMediaSourceUrl,
} from '@/providers/providerRegistry';
import type { ProviderDiagnosticEvent } from '@/providers/types';
import { getAppRuntimeInfo } from '@/services/appInfoService';
import { cleanupStagedConversionsOnStartup } from '@/services/converter/localConversionService';
import { nativeConverterBridge } from '@/services/converter/nativeConverterBridge';
import { useConversionStore } from '@/store/useConversionStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { DatabaseInspection } from '@/types/music';

interface DebugRowProps {
  readonly label: string;
  readonly value: string;
}

function DebugRow({ label, value }: DebugRowProps) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

/**
 * Test-only developer diagnostics screen. Excluded from production bundles by Metro.
 */
export function DebugMenuScreen() {
  const runtimeInfo = getAppRuntimeInfo();
  const currentTrack = usePlaybackStore((state) => state.currentTrack);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const queue = usePlaybackStore((state) => state.queue);
  const currentIndex = usePlaybackStore((state) => state.currentIndex);
  const isShuffleEnabled = usePlaybackStore((state) => state.isShuffleEnabled);
  const repeatMode = usePlaybackStore((state) => state.repeatMode);
  const conversionStatus = useConversionStore((state) => state.status);
  const conversionProgress = useConversionStore((state) => state.progressPercent);
  const [inspection, setInspection] = useState<DatabaseInspection | null>(null);
  const [inspectionError, setInspectionError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [providerEvents, setProviderEvents] = useState<readonly ProviderDiagnosticEvent[]>(() =>
    getRecentProviderDiagnostics(),
  );
  const providers = listMediaProviders();

  const refreshProviderDiagnostics = () => {
    setProviderEvents(getRecentProviderDiagnostics());
  };

  const simulateProviderProbe = async (rawUrl: string) => {
    await resolveMediaSourceUrl(rawUrl);
    refreshProviderDiagnostics();
  };

  const loadInspection = useCallback(async () => {
    setIsLoading(true);
    setInspectionError(null);
    try {
      const result = await runWithDatabase((db) =>
        getDatabaseInspection(db, runtimeInfo.databaseName),
      );
      setInspection(result);
    } catch {
      setInspectionError(DEBUG_STRINGS.databaseLoadError);
    } finally {
      setIsLoading(false);
    }
  }, [runtimeInfo.databaseName]);

  useEffect(() => {
    let cancelled = false;
    void runWithDatabase((db) => getDatabaseInspection(db, runtimeInfo.databaseName))
      .then((result) => {
        if (!cancelled) {
          setInspection(result);
          setInspectionError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInspectionError(DEBUG_STRINGS.databaseLoadError);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [runtimeInfo.databaseName]);

  return (
    <ScreenContainer title={DEBUG_STRINGS.screenTitle}>
      <View style={styles.banner}>
        <Text style={styles.bannerTitle}>{DEBUG_STRINGS.bannerTitle}</Text>
        <Text style={styles.bannerBody}>{DEBUG_STRINGS.bannerDescription}</Text>
      </View>

      <Text style={styles.sectionTitle}>{DEBUG_STRINGS.generalSectionTitle}</Text>
      <View style={styles.card}>
        <DebugRow label={DEBUG_STRINGS.labels.appLabel} value={runtimeInfo.appLabel} />
        <DebugRow label={DEBUG_STRINGS.labels.applicationId} value={runtimeInfo.applicationId} />
        <DebugRow
          label={DEBUG_STRINGS.labels.version}
          value={`${runtimeInfo.versionName} (${runtimeInfo.versionCode})`}
        />
        <DebugRow label={DEBUG_STRINGS.labels.variant} value={runtimeInfo.variant} />
        <DebugRow label={DEBUG_STRINGS.labels.database} value={runtimeInfo.databaseName} />
        <DebugRow label={DEBUG_STRINGS.labels.logLevel} value={runtimeInfo.logLevel} />
        <DebugRow
          label={DEBUG_STRINGS.labels.platform}
          value={`${Platform.OS} ${String(Platform.Version)}`}
        />
      </View>

      <Text style={styles.sectionTitle}>{DEBUG_STRINGS.databaseInspectorTitle}</Text>
      <View style={styles.inspectorSection}>
        <ActionButton
          label={DEBUG_STRINGS.databaseRefreshButton}
          icon="refresh-outline"
          variant="secondary"
          loading={isLoading}
          onPress={() => void loadInspection()}
        />

        {inspectionError ? <Text style={styles.errorText}>{inspectionError}</Text> : null}

        {inspection ? (
          <View style={styles.card}>
            <DebugRow
              label={DEBUG_STRINGS.databaseSchemaVersionLabel}
              value={String(inspection.schemaVersion)}
            />
            {inspection.tableCounts.map((entry) => (
              <DebugRow key={entry.table} label={entry.table} value={String(entry.count)} />
            ))}
            <DebugRow
              label={DEBUG_STRINGS.databaseRecentTracksLabel}
              value={
                inspection.recentTrackTitles.length > 0
                  ? inspection.recentTrackTitles.join(', ')
                  : DEBUG_STRINGS.databaseEmptyTracks
              }
            />
          </View>
        ) : null}
      </View>

      <Text style={styles.sectionTitle}>{DEBUG_STRINGS.updaterChannelTitle}</Text>
      <View style={styles.card}>
        <DebugRow
          label={DEBUG_STRINGS.updaterChannelEnabledLabel}
          value={
            appEnvironmentConfig.updateChannel.enabled
              ? DEBUG_STRINGS.updaterChannelEnabledValue
              : DEBUG_STRINGS.updaterChannelDisabledValue
          }
        />
        <DebugRow
          label={DEBUG_STRINGS.updaterChannelManifestLabel}
          value={
            appEnvironmentConfig.updateChannel.manifestUrl ?? DEBUG_STRINGS.updaterChannelUnsetValue
          }
        />
        <DebugRow
          label={DEBUG_STRINGS.updaterChannelCertLabel}
          value={
            appEnvironmentConfig.updateChannel.pinnedCertSha256
              ? `${appEnvironmentConfig.updateChannel.pinnedCertSha256.slice(0, 12)}...${appEnvironmentConfig.updateChannel.pinnedCertSha256.slice(-12)}`
              : DEBUG_STRINGS.updaterChannelUnsetValue
          }
        />
      </View>

      <Text style={styles.sectionTitle}>{DEBUG_STRINGS.updaterSimulatorTitle}</Text>
      <View style={styles.inspectorSection}>
        <ActionButton
          label={DEBUG_STRINGS.updaterSimulateOptionalButton}
          variant="secondary"
          onPress={() => simulateTestUpdatePrompt(false)}
        />
        <ActionButton
          label={DEBUG_STRINGS.updaterSimulateMandatoryButton}
          variant="secondary"
          onPress={() => simulateTestUpdatePrompt(true)}
        />
        <ActionButton
          label={DEBUG_STRINGS.updaterSimulateShaErrorButton}
          variant="secondary"
          onPress={() => simulateTestUpdateError('SHA256_MISMATCH')}
        />
        <ActionButton
          label={DEBUG_STRINGS.updaterSimulateCertErrorButton}
          variant="secondary"
          onPress={() => simulateTestUpdateError('CERTIFICATE_MISMATCH')}
        />
        <ActionButton
          label={DEBUG_STRINGS.updaterSimulateOfflineButton}
          variant="secondary"
          onPress={() => simulateTestUpdateError('OFFLINE_OR_TIMEOUT')}
        />
        <ActionButton
          label={DEBUG_STRINGS.updaterResetButton}
          variant="secondary"
          onPress={resetTestUpdaterState}
        />
      </View>

      <Text style={styles.sectionTitle}>{DEBUG_STRINGS.playbackInspectorTitle}</Text>
      <View style={styles.card}>
        <DebugRow
          label={DEBUG_STRINGS.playbackInspectorTrackLabel}
          value={currentTrack?.title ?? DEBUG_STRINGS.playbackInspectorEmptyTrack}
        />
        <DebugRow
          label={DEBUG_STRINGS.playbackInspectorStateLabel}
          value={
            isPlaying
              ? DEBUG_STRINGS.playbackInspectorPlaying
              : DEBUG_STRINGS.playbackInspectorPaused
          }
        />
        <DebugRow
          label={DEBUG_STRINGS.playbackInspectorQueueLabel}
          value={`${queue.length} / ${currentIndex}`}
        />
        <DebugRow
          label={DEBUG_STRINGS.playbackInspectorModesLabel}
          value={`${isShuffleEnabled ? 'shuffle' : 'linear'} / ${repeatMode}`}
        />
      </View>

      <Text style={styles.sectionTitle}>{DEBUG_STRINGS.providerInspectorTitle}</Text>
      <View style={styles.inspectorSection}>
        <View style={styles.card}>
          {providers.map((provider) => {
            const caps = provider.getCapabilities();
            const capSummary = [
              caps.canResolveMetadata ? 'meta' : null,
              caps.canUseOfficialPlayback ? 'official' : null,
              caps.canPlayDirectStream ? 'stream' : null,
              caps.canDownloadAuthorizedMedia ? 'download' : 'no-dl',
              caps.requiresUserAuthentication ? 'auth' : 'no-auth',
            ]
              .filter(Boolean)
              .join(' · ');
            return <DebugRow key={provider.id} label={provider.displayName} value={capSummary} />;
          })}
          <DebugRow
            label={DEBUG_STRINGS.providerInspectorEventsLabel}
            value={
              providerEvents.length > 0
                ? providerEvents
                    .slice(0, 5)
                    .map(
                      (ev) =>
                        `${ev.providerId}:${ev.errorCode ?? ev.playbackMode} (${ev.durationMs}ms)`,
                    )
                    .join(' | ')
                : DEBUG_STRINGS.providerInspectorEmptyEvents
            }
          />
        </View>
        <ActionButton
          label={DEBUG_STRINGS.providerInspectorRefreshButton}
          variant="secondary"
          onPress={refreshProviderDiagnostics}
        />
        <ActionButton
          label={DEBUG_STRINGS.providerInspectorSimulateHttpButton}
          variant="secondary"
          onPress={() => void simulateProviderProbe('http://insecure.example.com/song.mp3')}
        />
        <ActionButton
          label={DEBUG_STRINGS.providerInspectorSimulateSsrfButton}
          variant="secondary"
          onPress={() => void simulateProviderProbe('https://127.0.0.1/internal.mp3')}
        />
        <ActionButton
          label={DEBUG_STRINGS.providerInspectorClearButton}
          variant="secondary"
          onPress={() => {
            clearProviderDiagnostics();
            refreshProviderDiagnostics();
          }}
        />
      </View>

      <Text style={styles.sectionTitle}>{DEBUG_STRINGS.converterInspectorTitle}</Text>
      <View style={styles.inspectorSection}>
        <View style={styles.card}>
          <DebugRow
            label={DEBUG_STRINGS.converterInspectorNativeLabel}
            value={
              nativeConverterBridge.isSupported()
                ? DEBUG_STRINGS.converterInspectorNativeAvailable
                : DEBUG_STRINGS.converterInspectorNativeUnavailable
            }
          />
          <DebugRow
            label={DEBUG_STRINGS.converterInspectorFormatsLabel}
            value={nativeConverterBridge.getSupportedOutputFormats().join(', ')}
          />
          <DebugRow
            label={DEBUG_STRINGS.converterInspectorStatusLabel}
            value={`${conversionStatus} (${Math.round(conversionProgress)}%)`}
          />
        </View>
        <ActionButton
          label={DEBUG_STRINGS.converterInspectorCleanupButton}
          variant="secondary"
          onPress={() => void cleanupStagedConversionsOnStartup()}
        />
      </View>

      <Text style={styles.sectionTitle}>{DEBUG_STRINGS.upcomingSectionTitle}</Text>
      <View style={styles.toolList}>
        {DEBUG_STRINGS.upcomingTools.map((tool) => (
          <View key={tool.title} style={styles.toolCard}>
            <Text style={styles.toolTitle}>{tool.title}</Text>
            <Text style={styles.toolDescription}>{tool.description}</Text>
          </View>
        ))}
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.xs,
    marginBottom: SPACING.lg,
    padding: SPACING.md,
  },
  bannerTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.accent,
  },
  bannerBody: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
  },
  sectionTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
  inspectorSection: {
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  errorText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.error,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    marginBottom: SPACING.lg,
    overflow: 'hidden',
  },
  row: {
    borderBottomColor: COLORS.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 4,
  },
  rowLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  rowValue: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
    flexShrink: 1,
    marginLeft: SPACING.md,
    textAlign: 'right',
  },
  toolList: {
    gap: SPACING.sm,
  },
  toolCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.xs,
    padding: SPACING.md,
  },
  toolTitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  toolDescription: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
});
