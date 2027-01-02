import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { STRINGS } from '@/constants/strings';
import type { RootStackParamList } from '@/navigation/types';
import { formatDurationMs } from '@/services/metadataParser';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';

export function MiniPlayerBar() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const currentTrack = usePlaybackStore((state) => state.currentTrack);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const isResolvingStream = usePlaybackStore((state) => state.isResolvingStream);
  const positionMs = usePlaybackStore((state) => state.positionMs);
  const durationMs = usePlaybackStore((state) => state.durationMs);
  const queue = usePlaybackStore((state) => state.queue);
  const currentIndex = usePlaybackStore((state) => state.currentIndex);
  const repeatMode = usePlaybackStore((state) => state.repeatMode);
  const errorMessage = usePlaybackStore((state) => state.errorMessage);
  const togglePlayPause = usePlaybackStore((state) => state.togglePlayPause);
  const playPrevious = usePlaybackStore((state) => state.playPrevious);
  const playNext = usePlaybackStore((state) => state.playNext);
  const clearError = usePlaybackStore((state) => state.clearError);

  if (!currentTrack && !errorMessage) {
    return null;
  }

  const progressRatio = durationMs > 0 ? Math.min(1, Math.max(0, positionMs / durationMs)) : 0;
  const artistText = currentTrack?.artist ?? STRINGS.common.unknownArtist;
  const hasNext =
    (currentIndex >= 0 && currentIndex + 1 < queue.length) ||
    (repeatMode === 'all' && queue.length > 0);
  const timeText = `${formatDurationMs(positionMs)} / ${formatDurationMs(
    durationMs > 0 ? durationMs : (currentTrack?.durationMs ?? null),
  )}`;

  return (
    <View style={styles.container}>
      {errorMessage ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle-outline" size={16} color={COLORS.error} />
          <Text style={styles.errorBanner}>{errorMessage}</Text>
          <Pressable
            onPress={clearError}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={STRINGS.accessibility.dismissError}
            style={styles.dismissErrorButton}
          >
            <Ionicons name="close" size={16} color={COLORS.error} />
          </Pressable>
        </View>
      ) : null}

      {currentTrack ? (
        <>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progressRatio * 100}%` }]} />
          </View>

          <View style={styles.contentRow}>
            <Pressable
              onPress={() => navigation.navigate('Player')}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.openFullPlayer}
              style={({ pressed }) => [styles.infoRow, pressed ? styles.pressed : null]}
            >
              <View style={styles.artworkBadge}>
                {currentTrack.artworkUri ? (
                  <Image source={{ uri: currentTrack.artworkUri }} style={styles.artworkImage} />
                ) : (
                  <Ionicons
                    name={currentTrack.playbackMode === 'local_file' ? 'musical-note' : 'radio'}
                    size={18}
                    color={COLORS.accent}
                  />
                )}
              </View>

              <View style={styles.infoColumn}>
                <Text style={styles.title} numberOfLines={1}>
                  {currentTrack.title}
                </Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {isResolvingStream
                    ? `${artistText} · ${STRINGS.player.resolvingStreamStatus}`
                    : `${artistText} · ${timeText}`}
                </Text>
              </View>
            </Pressable>

            <View style={styles.controlsRow}>
              <Pressable
                onPress={() => void playPrevious()}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.previousTrackButton}
                style={({ pressed }) => [styles.controlButton, pressed ? styles.pressed : null]}
              >
                <Ionicons name="play-skip-back" size={19} color={COLORS.textPrimary} />
              </Pressable>

              <Pressable
                onPress={() => void togglePlayPause()}
                disabled={isResolvingStream}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.playPauseButton(isPlaying)}
                style={({ pressed }) => [
                  styles.controlButton,
                  styles.playButton,
                  pressed ? styles.pressed : null,
                ]}
              >
                {isResolvingStream ? (
                  <ActivityIndicator size="small" color={COLORS.background} />
                ) : (
                  <Ionicons
                    name={isPlaying ? 'pause' : 'play'}
                    size={19}
                    color={COLORS.background}
                  />
                )}
              </Pressable>

              <Pressable
                onPress={() => void playNext()}
                disabled={!hasNext}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.nextTrackButton}
                style={({ pressed }) => [
                  styles.controlButton,
                  !hasNext ? styles.controlDisabled : null,
                  pressed && hasNext ? styles.pressed : null,
                ]}
              >
                <Ionicons name="play-skip-forward" size={19} color={COLORS.textPrimary} />
              </Pressable>
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.surfaceElevated,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
  },
  errorRow: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    flexDirection: 'row',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  errorBanner: {
    ...TYPOGRAPHY.caption,
    color: COLORS.error,
    flex: 1,
  },
  dismissErrorButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 28,
    minWidth: 28,
  },
  progressTrack: {
    backgroundColor: COLORS.border,
    height: 3,
    width: '100%',
  },
  progressFill: {
    backgroundColor: COLORS.accent,
    height: '100%',
  },
  contentRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm + 4,
    paddingVertical: SPACING.xs + 2,
  },
  infoRow: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: LAYOUT.minTouchTarget,
  },
  artworkBadge: {
    alignItems: 'center',
    backgroundColor: COLORS.accentMuted,
    borderRadius: RADII.sm,
    height: 40,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 40,
  },
  artworkImage: {
    height: '100%',
    width: '100%',
  },
  infoColumn: {
    flex: 1,
    gap: 2,
    justifyContent: 'center',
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
  controlsRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 2,
  },
  controlButton: {
    alignItems: 'center',
    borderRadius: RADII.pill,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  playButton: {
    backgroundColor: COLORS.accent,
  },
  controlDisabled: {
    opacity: 0.35,
  },
  pressed: {
    opacity: 0.8,
  },
});
