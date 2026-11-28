import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { STRINGS } from '@/constants/strings';
import { useUpdaterStore } from '@/store/useUpdaterStore';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '@/theme';

function formatApkSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) {
    return `${mb.toFixed(1)} MB`;
  }
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

export function UpdateModal() {
  const isModalVisible = useUpdaterStore((state) => state.isModalVisible);
  const status = useUpdaterStore((state) => state.status);
  const manifest = useUpdaterStore((state) => state.availableManifest);
  const isMandatory = useUpdaterStore((state) => state.isMandatory);
  const progress = useUpdaterStore((state) => state.progress);
  const stagedApk = useUpdaterStore((state) => state.stagedApk);
  const requiresInstallPermission = useUpdaterStore((state) => state.requiresInstallPermission);
  const errorMessage = useUpdaterStore((state) => state.errorMessage);
  const startDownloadAndVerify = useUpdaterStore((state) => state.startDownloadAndVerify);
  const startInstall = useUpdaterStore((state) => state.startInstall);
  const cancelUpdate = useUpdaterStore((state) => state.cancelUpdate);
  const openInstallPermissionSettings = useUpdaterStore(
    (state) => state.openInstallPermissionSettings,
  );
  const dismissModal = useUpdaterStore((state) => state.dismissModal);

  if (!isModalVisible) {
    return null;
  }

  const progressRatio =
    progress && progress.totalBytes > 0
      ? Math.min(1, Math.max(0, progress.bytesWritten / progress.totalBytes))
      : 0;
  const progressPercent = Math.round(progressRatio * 100);
  const canDismiss = !isMandatory || status === 'cancelled' || status === 'upToDate';

  return (
    <Modal
      visible={isModalVisible}
      transparent
      animationType="fade"
      onRequestClose={dismissModal}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <Ionicons name="cloud-download-outline" size={24} color={COLORS.accent} />
            <Text style={styles.title}>{STRINGS.updater.modalTitle}</Text>
          </View>

          {isMandatory ? (
            <View style={styles.mandatoryBox}>
              <Text style={styles.mandatoryBadge}>{STRINGS.updater.mandatoryBadge}</Text>
              <Text style={styles.mandatoryReason}>{STRINGS.updater.mandatoryReason}</Text>
            </View>
          ) : null}

          {manifest ? (
            <View style={styles.metaCard}>
              <View style={styles.metaRow}>
                <Text style={styles.metaLabel}>{STRINGS.updater.newVersionLabel}</Text>
                <Text style={styles.metaValue}>
                  {`${manifest.versionName} (${manifest.versionCode})`}
                </Text>
              </View>
              <View style={styles.metaRow}>
                <Text style={styles.metaLabel}>{STRINGS.updater.fileSizeLabel}</Text>
                <Text style={styles.metaValue}>{formatApkSize(manifest.apk.sizeBytes)}</Text>
              </View>
            </View>
          ) : null}

          {manifest ? (
            <View style={styles.notesSection}>
              <Text style={styles.sectionTitle}>{STRINGS.updater.releaseNotesTitle}</Text>
              <ScrollView style={styles.notesScroll}>
                {manifest.releaseNotes.length > 0 ? (
                  manifest.releaseNotes.map((note, index) => (
                    <Text key={`${index}-${note.slice(0, 12)}`} style={styles.noteLine}>
                      {`• ${note}`}
                    </Text>
                  ))
                ) : (
                  <Text style={styles.noteLine}>{STRINGS.updater.noReleaseNotes}</Text>
                )}
              </ScrollView>
            </View>
          ) : null}

          {status === 'downloading' ? (
            <View style={styles.progressSection} accessibilityLiveRegion="polite">
              <Text style={styles.sectionTitle}>{STRINGS.updater.downloadingTitle}</Text>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${progressPercent}%` }]} />
              </View>
              <Text style={styles.progressLabel}>
                {STRINGS.updater.downloadingPercent(progressPercent)}
              </Text>
            </View>
          ) : null}

          {status === 'verifying' ? (
            <View style={styles.statusRow} accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={COLORS.accent} />
              <Text style={styles.statusText}>{STRINGS.updater.verifyingMessage}</Text>
            </View>
          ) : null}

          {status === 'installing' ? (
            <View style={styles.statusRow} accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={COLORS.accent} />
              <Text style={styles.statusText}>{STRINGS.updater.installingMessage}</Text>
            </View>
          ) : null}

          {status === 'installReady' && stagedApk ? (
            requiresInstallPermission ? (
              <FeedbackBanner
                tone="warning"
                message={STRINGS.updater.permissionRequiredDescription}
                actionLabel={STRINGS.updater.openInstallSettingsButton}
                onAction={openInstallPermissionSettings}
              />
            ) : (
              <FeedbackBanner tone="info" message={STRINGS.updater.installReadyExplanation} />
            )
          ) : null}

          {status === 'cancelled' ? (
            <FeedbackBanner tone="warning" message={STRINGS.updater.cancelledMessage} />
          ) : null}

          {status === 'failed' && errorMessage ? (
            <FeedbackBanner tone="error" message={errorMessage} />
          ) : null}

          <View style={styles.actionsColumn}>
            {status === 'updateAvailable' && manifest ? (
              <ActionButton
                label={STRINGS.updater.downloadButton}
                icon="download-outline"
                onPress={() => void startDownloadAndVerify()}
                accessibilityLabel={STRINGS.accessibility.updateDownloadButton}
              />
            ) : null}

            {status === 'downloading' ? (
              <ActionButton
                label={STRINGS.updater.cancelDownloadButton}
                icon="close-circle-outline"
                variant="secondary"
                onPress={cancelUpdate}
                accessibilityLabel={STRINGS.accessibility.updateCancelButton}
              />
            ) : null}

            {status === 'installReady' && stagedApk ? (
              <ActionButton
                label={STRINGS.updater.startInstallButton}
                icon="shield-checkmark-outline"
                onPress={() => void startInstall()}
                accessibilityLabel={STRINGS.accessibility.updateInstallButton}
              />
            ) : null}

            {(status === 'failed' || status === 'cancelled') && manifest ? (
              <ActionButton
                label={STRINGS.updater.retryButton}
                icon="refresh-outline"
                onPress={() => void startDownloadAndVerify()}
                accessibilityLabel={STRINGS.accessibility.updateDownloadButton}
              />
            ) : null}

            {canDismiss ? (
              <ActionButton
                label={
                  status === 'updateAvailable'
                    ? STRINGS.updater.remindLaterButton
                    : STRINGS.updater.closeButton
                }
                variant="secondary"
                onPress={dismissModal}
                accessibilityLabel={STRINGS.accessibility.updateCloseButton}
              />
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    flex: 1,
    justifyContent: 'center',
    padding: SPACING.md,
  },
  card: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.md,
    maxHeight: '88%',
    padding: SPACING.lg,
    width: '100%',
  },
  headerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  title: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
    flex: 1,
  },
  mandatoryBox: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.xs,
    padding: SPACING.sm,
  },
  mandatoryBadge: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '700',
  },
  mandatoryReason: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
  },
  metaCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.xs,
    padding: SPACING.md,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metaLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  metaValue: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  notesSection: {
    gap: SPACING.xs,
  },
  sectionTitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
    fontWeight: '700',
  },
  notesScroll: {
    maxHeight: 130,
  },
  noteLine: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    marginBottom: SPACING.xs,
  },
  progressSection: {
    gap: SPACING.xs,
  },
  progressTrack: {
    backgroundColor: COLORS.border,
    borderRadius: RADII.pill,
    height: 8,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    backgroundColor: COLORS.accent,
    height: '100%',
  },
  progressLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  statusRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  statusText: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
  },
  actionsColumn: {
    gap: SPACING.sm,
  },
});
