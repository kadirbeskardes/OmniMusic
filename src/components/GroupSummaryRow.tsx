import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { STRINGS } from '@/constants/strings';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

interface GroupSummaryRowProps {
  readonly icon: IoniconName;
  readonly title: string;
  readonly subtitle?: string | null;
  readonly trackCount: number;
  readonly onPress?: () => void;
}

export function GroupSummaryRow({
  icon,
  title,
  subtitle,
  trackCount,
  onPress,
}: GroupSummaryRowProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : 'summary'}
      style={({ pressed }) => [styles.row, pressed && onPress ? styles.rowPressed : null]}
    >
      <View style={styles.iconBox}>
        <Ionicons name={icon} size={18} color={COLORS.accent} />
      </View>

      <View style={styles.textColumn}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      <Text style={styles.countLabel}>{STRINGS.common.trackCount(trackCount)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.md,
    marginBottom: SPACING.sm,
    minHeight: LAYOUT.minTouchTarget + 8,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  rowPressed: {
    opacity: 0.84,
  },
  iconBox: {
    alignItems: 'center',
    backgroundColor: COLORS.accentMuted,
    borderRadius: RADII.sm,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  textColumn: {
    flex: 1,
    gap: 2,
  },
  title: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  subtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  countLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textMuted,
  },
});
