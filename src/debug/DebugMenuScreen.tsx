import { Platform, StyleSheet, Text, View } from 'react-native';

import { ScreenContainer } from '@/components/ScreenContainer';
import { DEBUG_STRINGS } from '@/debug/strings';
import { getAppRuntimeInfo } from '@/services/appInfoService';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '@/theme';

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
