import { Pressable, StyleSheet, Text, View } from 'react-native';

import { EmptyStateCard } from '@/components/EmptyStateCard';
import { ScreenContainer } from '@/components/ScreenContainer';
import { STRINGS } from '@/constants/strings';
import { type LibraryFilter, useAppShellStore } from '@/store/useAppShellStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';

const FILTER_OPTIONS: readonly { readonly key: LibraryFilter; readonly label: string }[] = [
  { key: 'tracks', label: STRINGS.library.filters.tracks },
  { key: 'artists', label: STRINGS.library.filters.artists },
  { key: 'albums', label: STRINGS.library.filters.albums },
];

export function LibraryScreen() {
  const libraryFilter = useAppShellStore((state) => state.libraryFilter);
  const setLibraryFilter = useAppShellStore((state) => state.setLibraryFilter);

  return (
    <ScreenContainer title={STRINGS.library.title} subtitle={STRINGS.library.subtitle}>
      <View style={styles.filterRow} accessibilityRole="tablist">
        {FILTER_OPTIONS.map((option) => {
          const isSelected = option.key === libraryFilter;
          return (
            <Pressable
              key={option.key}
              onPress={() => setLibraryFilter(option.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={STRINGS.accessibility.libraryFilterTab(option.label)}
              style={[styles.filterChip, isSelected ? styles.filterChipActive : null]}
            >
              <Text style={[styles.filterText, isSelected ? styles.filterTextActive : null]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <EmptyStateCard
        icon="musical-notes-outline"
        title={STRINGS.library.emptyTitle}
        description={STRINGS.library.emptyDescription}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  filterRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  filterChip: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: SPACING.md,
  },
  filterChipActive: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
  },
  filterText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  filterTextActive: {
    color: COLORS.accent,
    fontWeight: '700',
  },
});
