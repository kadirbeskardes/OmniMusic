import { StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { ScreenContainer } from '@/components/ScreenContainer';
import { TrackRow } from '@/components/TrackRow';
import { STRINGS } from '@/constants/strings';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, RADII, SPACING, TYPOGRAPHY } from '@/theme';

export function HomeScreen() {
  const tracks = useLibraryStore((state) => state.tracks);
  const artists = useLibraryStore((state) => state.artists);
  const albums = useLibraryStore((state) => state.albums);
  const recentTracks = useLibraryStore((state) => state.recentTracks);
  const isScanning = useLibraryStore((state) => state.isScanning);
  const scanDeviceLibrary = useLibraryStore((state) => state.scanDeviceLibrary);

  const currentTrackId = usePlaybackStore((state) => state.currentTrack?.id ?? null);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const playTrack = usePlaybackStore((state) => state.playTrack);

  return (
    <ScreenContainer title={STRINGS.home.title} subtitle={STRINGS.home.subtitle}>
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

      {recentTracks.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{STRINGS.home.recentTitle}</Text>
          {recentTracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              isActive={track.id === currentTrackId}
              isPlaying={isPlaying}
              onPress={(selected) => void playTrack(selected, recentTracks)}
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

      <EmptyStateCard
        icon="heart-outline"
        title={STRINGS.home.favoritesTitle}
        description={STRINGS.home.favoritesDescription}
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
  sectionTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
});
