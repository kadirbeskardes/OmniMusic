import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { appEnvironmentConfig } from '@env/app-config';
import { debugEntry } from '@env/debug-entry';
import { ActionButton } from '@/components/ActionButton';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { ScreenContainer } from '@/components/ScreenContainer';
import { STRINGS } from '@/constants/strings';
import { getAppRuntimeInfo } from '@/services/appInfoService';
import { formatDurationMs } from '@/services/metadataParser';
import { useAppShellStore } from '@/store/useAppShellStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { useUpdaterStore } from '@/store/useUpdaterStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import { PLAYBACK_RATES, type MediaPermissionState } from '@/types/music';

interface SettingsRowProps {
  readonly label: string;
  readonly value: string;
  readonly isLast?: boolean;
}

function SettingsRow({ label, value, isLast = false }: SettingsRowProps) {
  return (
    <View style={[styles.row, isLast ? styles.rowLast : null]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

function getPermissionLabel(state: MediaPermissionState): string {
  switch (state) {
    case 'granted':
      return STRINGS.settings.permissionGranted;
    case 'denied':
      return STRINGS.settings.permissionDenied;
    case 'blocked':
      return STRINGS.settings.permissionBlocked;
    default:
      return STRINGS.settings.permissionUnknown;
  }
}

export function SettingsScreen() {
  const runtimeInfo = getAppRuntimeInfo();
  const versionAction = debugEntry.useVersionPressAction();

  const permissionState = useLibraryStore((state) => state.permissionState);
  const isScanning = useLibraryStore((state) => state.isScanning);
  const isBackingUp = useLibraryStore((state) => state.isBackingUp);
  const isRestoring = useLibraryStore((state) => state.isRestoring);
  const libraryStatusMessage = useLibraryStore((state) => state.statusMessage);
  const libraryErrorMessage = useLibraryStore((state) => state.errorMessage);
  const requestPermissionAndScan = useLibraryStore((state) => state.requestPermissionAndScan);
  const refreshPermissionState = useLibraryStore((state) => state.refreshPermissionState);
  const exportLibraryBackup = useLibraryStore((state) => state.exportLibraryBackup);
  const importLibraryBackup = useLibraryStore((state) => state.importLibraryBackup);
  const clearHistory = useLibraryStore((state) => state.clearHistory);
  const clearLibraryMessages = useLibraryStore((state) => state.clearMessages);

  const loadLibrarySettings = useAppShellStore((state) => state.loadLibrarySettings);

  const playbackRate = usePlaybackStore((state) => state.playbackRate);
  const sleepTimerMode = usePlaybackStore((state) => state.sleepTimerMode);
  const sleepTimerRemainingMs = usePlaybackStore((state) => state.sleepTimerRemainingMs);
  const setPlaybackRate = usePlaybackStore((state) => state.setPlaybackRate);
  const cancelSleepTimer = usePlaybackStore((state) => state.cancelSleepTimer);
  const loadPlaybackSettings = usePlaybackStore((state) => state.loadPlaybackSettings);

  const updaterStatus = useUpdaterStore((state) => state.status);
  const lastCheckedAt = useUpdaterStore((state) => state.lastCheckedAt);
  const availableManifest = useUpdaterStore((state) => state.availableManifest);
  const updaterErrorMessage = useUpdaterStore((state) => state.errorMessage);
  const checkForUpdates = useUpdaterStore((state) => state.checkForUpdates);
  const openUpdateModal = useUpdaterStore((state) => state.openModal);

  const environmentLabel =
    runtimeInfo.variant === 'production'
      ? STRINGS.app.productionEnvironmentBadge
      : STRINGS.app.testEnvironmentBadge;

  const updateChannelLabel = appEnvironmentConfig.updateChannel.enabled
    ? STRINGS.settings.updateChannelConfigured
    : STRINGS.settings.updateChannelUnconfigured;

  const lastUpdateCheckLabel = lastCheckedAt
    ? lastCheckedAt.replace('T', ' ').slice(0, 16)
    : STRINGS.settings.updateNotCheckedYet;

  const handlePermissionAction = () => {
    if (permissionState === 'blocked') {
      void Linking.openSettings();
      return;
    }
    if (permissionState === 'granted') {
      void refreshPermissionState();
      return;
    }
    void requestPermissionAndScan();
  };

  const handleRestoreBackup = async () => {
    const result = await importLibraryBackup();
    if (result && !result.canceled) {
      await Promise.all([loadLibrarySettings(), loadPlaybackSettings()]);
    }
  };

  const sleepTimerSummary =
    sleepTimerMode === 'end_of_track'
      ? STRINGS.player.sleepTimerEndOfTrackBadge
      : sleepTimerMode === 'duration' && sleepTimerRemainingMs > 0
        ? formatDurationMs(sleepTimerRemainingMs)
        : null;

  return (
    <ScreenContainer title={STRINGS.settings.title} subtitle={STRINGS.settings.subtitle}>
      {libraryErrorMessage ? (
        <FeedbackBanner
          tone="error"
          message={libraryErrorMessage}
          onDismiss={clearLibraryMessages}
        />
      ) : null}
      {libraryStatusMessage ? (
        <FeedbackBanner
          tone="info"
          message={libraryStatusMessage}
          onDismiss={clearLibraryMessages}
        />
      ) : null}

      <Text style={styles.sectionTitle}>{STRINGS.settings.appSectionTitle}</Text>
      <View style={styles.card}>
        <SettingsRow label={STRINGS.settings.appNameLabel} value={runtimeInfo.appLabel} />
        <Pressable
          onPress={versionAction.onPress}
          disabled={!versionAction.enabled}
          accessibilityRole={versionAction.enabled ? 'button' : 'text'}
          accessibilityLabel={STRINGS.accessibility.versionInfoCard}
          style={styles.pressableRow}
        >
          <SettingsRow
            label={STRINGS.settings.versionLabel}
            value={`${runtimeInfo.versionName} (${runtimeInfo.versionCode})`}
          />
        </Pressable>
        <SettingsRow label={STRINGS.settings.buildNumberLabel} value={runtimeInfo.versionCode} />
        <SettingsRow label={STRINGS.settings.packageIdLabel} value={runtimeInfo.applicationId} />
        <SettingsRow label={STRINGS.settings.environmentLabel} value={environmentLabel} />
        <SettingsRow
          label={STRINGS.settings.databaseLabel}
          value={runtimeInfo.databaseName}
          isLast
        />
      </View>

      {versionAction.hintText ? (
        <Text style={styles.hintText}>{versionAction.hintText}</Text>
      ) : null}

      <Text style={styles.sectionTitle}>{STRINGS.settings.playbackSectionTitle}</Text>
      <View style={styles.sectionCard}>
        <Text style={styles.subLabel}>{STRINGS.settings.playbackRateLabel}</Text>
        <View style={styles.chipRow}>
          {PLAYBACK_RATES.map((rate) => {
            const selected = playbackRate === rate;
            return (
              <Pressable
                key={rate}
                onPress={() => setPlaybackRate(rate)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={STRINGS.accessibility.playbackSpeedOption(rate)}
                style={[styles.speedChip, selected ? styles.speedChipActive : null]}
              >
                <Text style={[styles.speedChipText, selected ? styles.speedChipTextActive : null]}>
                  {STRINGS.player.speedBadge(rate)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {sleepTimerSummary ? (
          <View style={styles.sleepActiveBox}>
            <View style={styles.sleepActiveMeta}>
              <Text style={styles.rowLabel}>{STRINGS.settings.sleepTimerActiveLabel}</Text>
              <Text style={styles.sleepValue}>{sleepTimerSummary}</Text>
            </View>
            <ActionButton
              label={STRINGS.settings.sleepTimerCancelButton}
              icon="close-circle-outline"
              variant="secondary"
              onPress={cancelSleepTimer}
            />
          </View>
        ) : null}
      </View>

      <Text style={styles.sectionTitle}>{STRINGS.settings.backupSectionTitle}</Text>
      <View style={styles.sectionCard}>
        <Text style={styles.backupDescription}>{STRINGS.settings.backupDescription}</Text>
        <ActionButton
          label={
            isBackingUp
              ? STRINGS.settings.exportingBackupButton
              : STRINGS.settings.exportBackupButton
          }
          icon="download-outline"
          loading={isBackingUp}
          onPress={() => void exportLibraryBackup()}
          accessibilityLabel={STRINGS.accessibility.exportBackupButton}
        />
        <ActionButton
          label={
            isRestoring
              ? STRINGS.settings.importingBackupButton
              : STRINGS.settings.importBackupButton
          }
          icon="push-outline"
          variant="secondary"
          loading={isRestoring}
          onPress={() => void handleRestoreBackup()}
          accessibilityLabel={STRINGS.accessibility.importBackupButton}
        />
        <ActionButton
          label={STRINGS.settings.clearHistoryButton}
          icon="trash-outline"
          variant="secondary"
          onPress={() => void clearHistory()}
          accessibilityLabel={STRINGS.accessibility.clearHistoryButton}
        />
      </View>

      <Text style={styles.sectionTitle}>{STRINGS.settings.themeSectionTitle}</Text>
      <View style={styles.card}>
        <SettingsRow
          label={STRINGS.settings.themeModeLabel}
          value={STRINGS.settings.themeModeValue}
        />
        <SettingsRow
          label={STRINGS.settings.permissionsLabel}
          value={getPermissionLabel(permissionState)}
        />
        <SettingsRow label={STRINGS.settings.updateChannelLabel} value={updateChannelLabel} />
        <SettingsRow
          label={STRINGS.settings.lastUpdateCheckLabel}
          value={lastUpdateCheckLabel}
          isLast
        />
      </View>

      {updaterStatus === 'upToDate' ? (
        <FeedbackBanner tone="info" message={STRINGS.updater.upToDateMessage} />
      ) : null}

      {updaterStatus === 'failed' && updaterErrorMessage ? (
        <FeedbackBanner tone="error" message={updaterErrorMessage} />
      ) : null}

      {availableManifest ? (
        <FeedbackBanner
          tone="info"
          message={STRINGS.updater.updateAvailableSummary(availableManifest.versionName)}
          actionLabel={STRINGS.settings.openUpdateDialogButton}
          onAction={openUpdateModal}
        />
      ) : null}

      <View style={styles.actionsGroup}>
        <ActionButton
          label={
            updaterStatus === 'checking'
              ? STRINGS.settings.checkingUpdatesButton
              : STRINGS.settings.checkUpdatesButton
          }
          icon="cloud-download-outline"
          loading={updaterStatus === 'checking'}
          onPress={() => void checkForUpdates('manual')}
          accessibilityLabel={STRINGS.accessibility.checkUpdatesButton}
        />

        <ActionButton
          label={
            permissionState === 'granted'
              ? STRINGS.settings.permissionActionRefresh
              : STRINGS.settings.permissionActionGrant
          }
          icon="shield-checkmark-outline"
          variant="secondary"
          loading={isScanning}
          onPress={handlePermissionAction}
          accessibilityLabel={STRINGS.accessibility.requestPermissionButton}
        />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  sectionTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    marginBottom: SPACING.lg,
    overflow: 'hidden',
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
  subLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    fontWeight: '700',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  speedChip: {
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 38,
    paddingHorizontal: SPACING.md,
  },
  speedChipActive: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
  },
  speedChipText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  speedChipTextActive: {
    color: COLORS.accent,
    fontWeight: '700',
  },
  sleepActiveBox: {
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
    gap: SPACING.sm,
    marginTop: SPACING.xs,
    paddingTop: SPACING.sm,
  },
  sleepActiveMeta: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sleepValue: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '700',
  },
  backupDescription: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  pressableRow: {
    minHeight: LAYOUT.minTouchTarget,
  },
  row: {
    alignItems: 'center',
    borderBottomColor: COLORS.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowLabel: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
  },
  rowValue: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
    flexShrink: 1,
    marginLeft: SPACING.md,
    textAlign: 'right',
  },
  hintText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    marginBottom: SPACING.md,
    marginTop: -SPACING.sm,
  },
  actionsGroup: {
    gap: SPACING.sm,
  },
});
