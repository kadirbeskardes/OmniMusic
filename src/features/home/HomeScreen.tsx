import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { PlaylistPickerModal } from '@/components/PlaylistPickerModal';
import { ScreenContainer } from '@/components/ScreenContainer';
import { TrackRow } from '@/components/TrackRow';
import { STRINGS } from '@/constants/strings';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { Track } from '@/types/music';

export function HomeScreen() {
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);

  const tracks = useLibraryStore((state) => state.tracks);
  const artists = useLibraryStore((state) => state.artists);
  const albums = useLibraryStore((state) => state.albums);
  const recentTracks = useLibraryStore((state) => state.recentTracks);
  const playHistory = useLibraryStore((state) => state.playHistory);
  const favoriteTrackIds = useLibraryStore((state) => state.favoriteTrackIds);
  const favoriteTracks = useLibraryStore((state) => state.favoriteTracks);
  const isScanning = useLibraryStore((state) => state.isScanning);
  const statusMessage = useLibraryStore((state) => state.statusMessage);
  const errorMessage = useLibraryStore((state) => state.errorMessage);
  const scanDeviceLibrary = useLibraryStore((state) => state.scanDeviceLibrary);
  const toggleFavorite = useLibraryStore((state) => state.toggleFavorite);
  const clearHistory = useLibraryStore((state) => state.clearHistory);
  const clearMessages = useLibraryStore((state) => state.clearMessages);

  const currentTrackId = usePlaybackStore((state) => state.currentTrack?.id ?? null);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const playTrack = usePlaybackStore((state) => state.playTrack);
  const addToQueue = usePlaybackStore((state) => state.addToQueue);

  const favoriteSet = useMemo(() => new Set(favoriteTrackIds), [favoriteTrackIds]);
  const historyTracks = useMemo(() => {
    const sourceTracks =
      playHistory.length > 0 ? playHistory.map((item) => item.track) : recentTracks;
    const seenIds = new Set<string>();
    const unique: Track[] = [];
    for (const track of sourceTracks) {
      if (!seenIds.has(track.id)) {
        seenIds.add(track.id);
        unique.push(track);
      }
      if (unique.length >= 20) {
        break;
      }
    }
    return unique;
  }, [playHistory, recentTracks]);

  return (
    <ScreenContainer title={STRINGS.home.title} subtitle={STRINGS.home.subtitle}>
      {errorMessage ? (
        <FeedbackBanner tone="error" message={errorMessage} onDismiss={clearMessages} />
      ) : null}
      {statusMessage ? (
        <FeedbackBanner tone="info" message={statusMessage} onDismiss={clearMessages} />
      ) : null}

      <View style={styles.summaryCard}>
        <Text style={styles.summaryTitle}>{STRINGS.home.librarySummaryTitle}</Text>
        <Text style={styles.summaryStats}>
          {STRINGS.home.librarySummaryStats(tracks.length, artists.length, albums.length)}
        </Text>
        <ActionButton
          label={STRINGS.home.librarySummaryAction}
          icon="musical-notes-outline"
          variant="secondary"
          loading={isScanning}
          onPress={() => void scanDeviceLibrary()}
          accessibilityLabel={STRINGS.accessibility.scanMediaButton}
        />
      </View>

      {historyTracks.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>{STRINGS.home.recentTitle}</Text>
            <Pressable
              onPress={() => void clearHistory()}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.clearHistoryButton}
              style={({ pressed }) => [styles.inlineAction, pressed ? styles.pressed : null]}
            >
              <Text style={styles.inlineActionText}>{STRINGS.home.historyClearButton}</Text>
            </Pressable>
          </View>
          {historyTracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              isActive={track.id === currentTrackId}
              isPlaying={isPlaying}
              isFavorite={favoriteSet.has(track.id)}
              onPress={(selected) => void playTrack(selected, historyTracks)}
              onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
              onAddToPlaylist={setPlaylistModalTrack}
              onAddToQueue={(selected) => void addToQueue(selected)}
            />
          ))}
        </View>
      ) : (
        <EmptyStateCard
          icon="time-outline"
          title={STRINGS.home.recentTitle}
          description={STRINGS.home.recentDescription}
        />
      )}

      {favoriteTracks.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>{STRINGS.home.favoritesTitle}</Text>
            <Pressable
              onPress={() => {
                const firstFavorite = favoriteTracks[0];
                if (firstFavorite) {
                  void playTrack(firstFavorite, favoriteTracks);
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.home.favoritesPlayAll}
              style={({ pressed }) => [styles.inlineAction, pressed ? styles.pressed : null]}
            >
              <Text style={styles.inlineActionText}>{STRINGS.home.favoritesPlayAll}</Text>
            </Pressable>
          </View>
          {favoriteTracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              isActive={track.id === currentTrackId}
              isPlaying={isPlaying}
              isFavorite={favoriteSet.has(track.id)}
              onPress={(selected) => void playTrack(selected, favoriteTracks)}
              onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
              onAddToPlaylist={setPlaylistModalTrack}
              onAddToQueue={(selected) => void addToQueue(selected)}
            />
          ))}
        </View>
      ) : (
        <EmptyStateCard
          icon="heart-outline"
          title={STRINGS.home.favoritesTitle}
          description={STRINGS.home.favoritesEmptyDescription}
        />
      )}

      <PlaylistPickerModal
        visible={playlistModalTrack !== null}
        track={playlistModalTrack}
        onClose={() => setPlaylistModalTrack(null)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  summaryCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  summaryTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  summaryStats: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
  },
  section: {
    marginBottom: SPACING.md,
  },
  sectionHeaderRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  sectionTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  inlineAction: {
    justifyContent: 'center',
    minHeight: LAYOUT.minTouchTarget - 12,
    paddingHorizontal: SPACING.sm,
  },
  inlineActionText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.75,
  },
});
