import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '@/theme';

interface FeedbackBannerProps {
  readonly tone: 'info' | 'error' | 'warning';
  readonly message: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

export function FeedbackBanner({ tone, message, actionLabel, onAction }: FeedbackBannerProps) {
  const accentColor =
    tone === 'error' ? COLORS.error : tone === 'warning' ? COLORS.warning : COLORS.success;
  const iconName =
    tone === 'error'
      ? 'alert-circle-outline'
      : tone === 'warning'
        ? 'warning-outline'
        : 'checkmark-circle-outline';

  return (
    <View style={[styles.container, { borderColor: accentColor }]}>
      <View style={styles.row}>
        <Ionicons name={iconName} size={20} color={accentColor} />
        <Text style={styles.message}>{message}</Text>
      </View>
      {actionLabel && onAction ? (
        <ActionButton label={actionLabel} onPress={onAction} variant="secondary" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  message: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
    flex: 1,
  },
});
