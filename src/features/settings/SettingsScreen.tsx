import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { appEnvironmentConfig } from '@env/app-config';
import { debugEntry } from '@env/debug-entry';
import { ActionButton } from '@/components/ActionButton';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { ScreenContainer } from '@/components/ScreenContainer';
import { STRINGS } from '@/constants/strings';
import { getAppRuntimeInfo } from '@/services/appInfoService';
import { useLibraryStore } from '@/store/useLibraryStore';
import { useUpdaterStore } from '@/store/useUpdaterStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { MediaPermissionState } from '@/types/music';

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
  const requestPermissionAndScan = useLibraryStore((state) => state.requestPermissionAndScan);
  const refreshPermissionState = useLibraryStore((state) => state.refreshPermissionState);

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

  return (
    <ScreenContainer title={STRINGS.settings.title} subtitle={STRINGS.settings.subtitle}>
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
