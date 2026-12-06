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
  readonly isFavorite?: boolean;
  readonly onToggleFavorite?: (track: Track) => void;
  readonly onAddToPlaylist?: (track: Track) => void;
  readonly onAddToQueue?: (track: Track) => void;
}

export function TrackRow({
  track,
  isActive,
  isPlaying,
  onPress,
  isFavorite = false,
  onToggleFavorite,
  onAddToPlaylist,
  onAddToQueue,
}: TrackRowProps) {
  const artistName = track.artist ?? STRINGS.common.unknownArtist;
  const subtitle = track.album ? `${artistName} · ${track.album}` : artistName;
  const durationLabel = formatDurationMs(track.durationMs);
  const iconName =
    track.playbackMode === 'official_external'
      ? 'open-outline'
      : isActive && isPlaying
        ? 'volume-high'
        : track.playbackMode === 'authorized_stream'
          ? 'radio-outline'
          : 'musical-note';

  return (
    <View style={[styles.row, isActive ? styles.rowActive : null]}>
      <Pressable
        onPress={() => onPress(track)}
        accessibilityRole="button"
        accessibilityState={{ selected: isActive }}
        accessibilityLabel={STRINGS.accessibility.trackRow(track.title, artistName)}
        style={({ pressed }) => [styles.mainArea, pressed ? styles.rowPressed : null]}
      >
        <View style={[styles.iconBox, isActive ? styles.iconBoxActive : null]}>
          <Ionicons
            name={iconName}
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

      <View style={styles.actionsRow}>
        {onToggleFavorite ? (
          <Pressable
            onPress={() => onToggleFavorite(track)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityState={{ selected: isFavorite }}
            accessibilityLabel={STRINGS.accessibility.toggleFavoriteButton(track.title, isFavorite)}
            style={({ pressed }) => [styles.actionButton, pressed ? styles.rowPressed : null]}
          >
            <Ionicons
              name={isFavorite ? 'heart' : 'heart-outline'}
              size={20}
              color={isFavorite ? COLORS.accent : COLORS.textSecondary}
            />
          </Pressable>
        ) : null}

        {onAddToPlaylist ? (
          <Pressable
            onPress={() => onAddToPlaylist(track)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={STRINGS.accessibility.addToPlaylistButton(track.title)}
            style={({ pressed }) => [styles.actionButton, pressed ? styles.rowPressed : null]}
          >
            <Ionicons name="list-outline" size={20} color={COLORS.textSecondary} />
          </Pressable>
        ) : null}

        {onAddToQueue && track.playbackMode !== 'official_external' ? (
          <Pressable
            onPress={() => onAddToQueue(track)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={STRINGS.accessibility.addToQueueButton(track.title)}
            style={({ pressed }) => [styles.actionButton, pressed ? styles.rowPressed : null]}
          >
            <Ionicons name="add-circle-outline" size={20} color={COLORS.textSecondary} />
          </Pressable>
        ) : null}
      </View>
    </View>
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
    marginBottom: SPACING.sm,
    minHeight: LAYOUT.minTouchTarget + 12,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
  },
  rowActive: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.accent,
  },
  mainArea: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.md,
    paddingVertical: SPACING.sm,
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
    marginRight: SPACING.xs,
  },
  actionsRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  actionButton: {
    alignItems: 'center',
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    width: 40,
  },
});
