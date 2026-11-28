import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { STRINGS } from '@/constants/strings';
import { formatDurationMs } from '@/services/metadataParser';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { Track } from '@/types/music';

interface TrackRowProps {
  readonly track: Track;
  readonly isActive: boolean;
  readonly isPlaying: boolean;
  readonly onPress: (track: Track) => void;
}

export function TrackRow({ track, isActive, isPlaying, onPress }: TrackRowProps) {
  const artistName = track.artist ?? STRINGS.common.unknownArtist;
  const subtitle = track.album ? `${artistName} · ${track.album}` : artistName;
  const durationLabel = formatDurationMs(track.durationMs);

  return (
    <Pressable
      onPress={() => onPress(track)}
      accessibilityRole="button"
      accessibilityState={{ selected: isActive }}
      accessibilityLabel={STRINGS.accessibility.trackRow(track.title, artistName)}
      style={({ pressed }) => [
        styles.row,
        isActive ? styles.rowActive : null,
        pressed ? styles.rowPressed : null,
      ]}
    >
      <View style={[styles.iconBox, isActive ? styles.iconBoxActive : null]}>
        <Ionicons
          name={isActive && isPlaying ? 'volume-high' : 'musical-note'}
          size={18}
          color={isActive ? COLORS.accent : COLORS.textSecondary}
        />
      </View>

      <View style={styles.textColumn}>
        <Text style={[styles.title, isActive ? styles.titleActive : null]} numberOfLines={1}>
          {track.title}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>

      <Text style={styles.duration}>{durationLabel}</Text>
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
    minHeight: LAYOUT.minTouchTarget + 12,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  rowActive: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.accent,
  },
  rowPressed: {
    opacity: 0.84,
  },
  iconBox: {
    alignItems: 'center',
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.sm,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  iconBoxActive: {
    backgroundColor: COLORS.accentMuted,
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
  titleActive: {
    color: COLORS.accent,
  },
  subtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  duration: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textMuted,
    marginLeft: SPACING.sm,
  },
});
