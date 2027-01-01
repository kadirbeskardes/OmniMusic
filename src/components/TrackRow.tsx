import { Ionicons } from '@expo/vector-icons';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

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
  readonly isMissingFile?: boolean;
  readonly selectionMode?: boolean;
  readonly isSelected?: boolean;
  readonly onToggleSelect?: (track: Track) => void;
  readonly onToggleFavorite?: (track: Track) => void;
  readonly onAddToPlaylist?: (track: Track) => void;
  readonly onAddToQueue?: (track: Track) => void;
  readonly onManageTrack?: (track: Track) => void;
}

function resolveSourceBadgeLabel(track: Track, isMissingFile: boolean): string {
  if (isMissingFile) {
    return STRINGS.library.sourceBadges.missingFile;
  }
  if (track.playbackMode !== 'local_file') {
    return STRINGS.library.sourceBadges.remoteSaved;
  }
  return track.providerId === 'local_file'
    ? STRINGS.library.sourceBadges.localImported
    : STRINGS.library.sourceBadges.localMediaStore;
}

export function TrackRow({
  track,
  isActive,
  isPlaying,
  onPress,
  isFavorite = false,
  isMissingFile = false,
  selectionMode = false,
  isSelected = false,
  onToggleSelect,
  onToggleFavorite,
  onAddToPlaylist,
  onAddToQueue,
  onManageTrack,
}: TrackRowProps) {
  const artistName = track.artist ?? STRINGS.common.unknownArtist;
  const durationLabel = formatDurationMs(track.durationMs);
  const subtitleParts = [artistName];
  if (track.album) {
    subtitleParts.push(track.album);
  }
  if (track.durationMs && track.durationMs > 0) {
    subtitleParts.push(durationLabel);
  }
  const subtitle = subtitleParts.join(' · ');
  const sourceBadge = resolveSourceBadgeLabel(track, isMissingFile);

  const iconName =
    isActive && isPlaying
      ? 'volume-high'
      : isMissingFile
        ? 'alert-circle-outline'
        : track.playbackMode === 'authorized_stream' || track.playbackMode === 'extracted_stream'
          ? 'radio-outline'
          : 'musical-note';

  const handleMainPress = () => {
    if (selectionMode && onToggleSelect) {
      onToggleSelect(track);
      return;
    }
    onPress(track);
  };

  return (
    <View
      style={[
        styles.row,
        isActive ? styles.rowActive : null,
        selectionMode && isSelected ? styles.rowSelected : null,
      ]}
    >
      <Pressable
        onPress={handleMainPress}
        onLongPress={() => onManageTrack?.(track)}
        accessibilityRole={selectionMode ? 'checkbox' : 'button'}
        accessibilityState={selectionMode ? { checked: isSelected } : { selected: isActive }}
        accessibilityLabel={
          selectionMode
            ? STRINGS.accessibility.selectTrackButton(track.title)
            : STRINGS.accessibility.trackRow(track.title, artistName)
        }
        style={({ pressed }) => [styles.mainArea, pressed ? styles.rowPressed : null]}
      >
        {selectionMode ? (
          <View style={styles.checkboxBox}>
            <Ionicons
              name={isSelected ? 'checkbox' : 'square-outline'}
              size={22}
              color={isSelected ? COLORS.accent : COLORS.textMuted}
            />
          </View>
        ) : (
          <View style={[styles.iconBox, isActive ? styles.iconBoxActive : null]}>
            {track.artworkUri ? (
              <Image source={{ uri: track.artworkUri }} style={styles.artworkImage} />
            ) : (
              <Ionicons
                name={iconName}
                size={18}
                color={
                  isMissingFile ? COLORS.warning : isActive ? COLORS.accent : COLORS.textSecondary
                }
              />
            )}
          </View>
        )}

        <View style={styles.textColumn}>
          <Text style={[styles.title, isActive ? styles.titleActive : null]} numberOfLines={1}>
            {track.title}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
          <View style={styles.badgeRow}>
            <View
              style={[
                styles.sourcePill,
                isMissingFile
                  ? styles.sourcePillWarning
                  : track.playbackMode === 'local_file'
                    ? styles.sourcePillLocal
                    : styles.sourcePillRemote,
              ]}
            >
              <Text
                style={[
                  styles.sourcePillText,
                  isMissingFile
                    ? styles.sourcePillTextWarning
                    : track.playbackMode === 'local_file'
                      ? styles.sourcePillTextLocal
                      : styles.sourcePillTextRemote,
                ]}
              >
                {sourceBadge}
              </Text>
            </View>
          </View>
        </View>
      </Pressable>

      {!selectionMode ? (
        <View style={styles.actionsRow}>
          {onToggleFavorite ? (
            <Pressable
              onPress={() => onToggleFavorite(track)}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityState={{ selected: isFavorite }}
              accessibilityLabel={STRINGS.accessibility.toggleFavoriteButton(
                track.title,
                isFavorite,
              )}
              style={({ pressed }) => [styles.actionButton, pressed ? styles.rowPressed : null]}
            >
              <Ionicons
                name={isFavorite ? 'heart' : 'heart-outline'}
                size={19}
                color={isFavorite ? COLORS.accent : COLORS.textSecondary}
              />
            </Pressable>
          ) : null}

          {onAddToQueue ? (
            <Pressable
              onPress={() => onAddToQueue(track)}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.addToQueueButton(track.title)}
              style={({ pressed }) => [styles.actionButton, pressed ? styles.rowPressed : null]}
            >
              <Ionicons name="add-circle-outline" size={19} color={COLORS.textSecondary} />
            </Pressable>
          ) : null}

          {onManageTrack ? (
            <Pressable
              onPress={() => onManageTrack(track)}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.manageTrackButton(track.title)}
              style={({ pressed }) => [styles.actionButton, pressed ? styles.rowPressed : null]}
            >
              <Ionicons name="ellipsis-vertical" size={18} color={COLORS.textSecondary} />
            </Pressable>
          ) : onAddToPlaylist ? (
            <Pressable
              onPress={() => onAddToPlaylist(track)}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.addToPlaylistButton(track.title)}
              style={({ pressed }) => [styles.actionButton, pressed ? styles.rowPressed : null]}
            >
              <Ionicons name="list-outline" size={19} color={COLORS.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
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
    minHeight: LAYOUT.minTouchTarget + 16,
    paddingLeft: SPACING.sm + 4,
    paddingRight: SPACING.xs,
  },
  rowActive: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.accent,
  },
  rowSelected: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.accent,
  },
  mainArea: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm + 4,
    paddingVertical: SPACING.sm,
  },
  rowPressed: {
    opacity: 0.84,
  },
  checkboxBox: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 36,
  },
  iconBox: {
    alignItems: 'center',
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.sm,
    height: 44,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 44,
  },
  iconBoxActive: {
    backgroundColor: COLORS.accentMuted,
  },
  artworkImage: {
    height: '100%',
    width: '100%',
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
  badgeRow: {
    flexDirection: 'row',
    marginTop: 2,
  },
  sourcePill: {
    borderRadius: RADII.pill,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  sourcePillLocal: {
    backgroundColor: 'rgba(34, 197, 94, 0.14)',
  },
  sourcePillRemote: {
    backgroundColor: COLORS.accentMuted,
  },
  sourcePillWarning: {
    backgroundColor: 'rgba(245, 158, 11, 0.18)',
  },
  sourcePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  sourcePillTextLocal: {
    color: COLORS.success,
  },
  sourcePillTextRemote: {
    color: COLORS.accent,
  },
  sourcePillTextWarning: {
    color: COLORS.warning,
  },
  actionsRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  actionButton: {
    alignItems: 'center',
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    width: 36,
  },
});
