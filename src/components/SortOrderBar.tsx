import { Pressable, StyleSheet, Text, View } from 'react-native';

import { STRINGS } from '@/constants/strings';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { TrackSortOrder } from '@/types/music';

const SORT_OPTIONS: readonly { readonly key: TrackSortOrder; readonly label: string }[] = [
  { key: 'title_asc', label: STRINGS.library.sortOptions.title_asc },
  { key: 'artist_asc', label: STRINGS.library.sortOptions.artist_asc },
  { key: 'recent_added', label: STRINGS.library.sortOptions.recent_added },
  { key: 'duration_desc', label: STRINGS.library.sortOptions.duration_desc },
];

interface SortOrderBarProps {
  readonly value: TrackSortOrder;
  readonly onChange: (nextOrder: TrackSortOrder) => void;
}

export function SortOrderBar({ value, onChange }: SortOrderBarProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.label}>{STRINGS.library.sortLabel}</Text>
      <View style={styles.chipsRow}>
        {SORT_OPTIONS.map((option) => {
          const isSelected = option.key === value;
          return (
            <Pressable
              key={option.key}
              onPress={() => onChange(option.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={STRINGS.accessibility.sortOrderOption(option.label)}
              style={({ pressed }) => [
                styles.chip,
                isSelected ? styles.chipActive : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text style={[styles.chipText, isSelected ? styles.chipTextActive : null]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.xs,
    marginBottom: SPACING.md,
  },
  label: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  chip: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: LAYOUT.minTouchTarget - 8,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  chipActive: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
  },
  chipText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  chipTextActive: {
    color: COLORS.accent,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
});
