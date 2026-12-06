import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { PlaylistPickerModal } from '@/components/PlaylistPickerModal';
import { ScreenContainer } from '@/components/ScreenContainer';
import { SortOrderBar } from '@/components/SortOrderBar';
import { TrackRow } from '@/components/TrackRow';
import { STRINGS } from '@/constants/strings';
import { sortTracks } from '@/database/trackRepository';
import { useAppShellStore } from '@/store/useAppShellStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { Track } from '@/types/music';

export function SearchAddScreen() {
  const [query, setQuery] = useState('');
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);

  const librarySortOrder = useAppShellStore((state) => state.librarySortOrder);
  const setLibrarySortOrder = useAppShellStore((state) => state.setLibrarySortOrder);

  const tracks = useLibraryStore((state) => state.tracks);
  const favoriteTrackIds = useLibraryStore((state) => state.favoriteTrackIds);
  const isScanning = useLibraryStore((state) => state.isScanning);
  const isImporting = useLibraryStore((state) => state.isImporting);
  const statusMessage = useLibraryStore((state) => state.statusMessage);
  const errorMessage = useLibraryStore((state) => state.errorMessage);
  const importLocalFiles = useLibraryStore((state) => state.importLocalFiles);
  const scanDeviceLibrary = useLibraryStore((state) => state.scanDeviceLibrary);
  const toggleFavorite = useLibraryStore((state) => state.toggleFavorite);
  const clearMessages = useLibraryStore((state) => state.clearMessages);

  const currentTrackId = usePlaybackStore((state) => state.currentTrack?.id ?? null);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const playTrack = usePlaybackStore((state) => state.playTrack);
  const addToQueue = usePlaybackStore((state) => state.addToQueue);

  const favoriteSet = useMemo(() => new Set(favoriteTrackIds), [favoriteTrackIds]);
  const normalizedQuery = query.trim().toLocaleLowerCase('tr');

  const filteredTracks = useMemo(() => {
    if (!normalizedQuery) {
      return [];
    }
    const matches = tracks.filter((track) => {
      const titleMatch = track.title.toLocaleLowerCase('tr').includes(normalizedQuery);
      const artistMatch = (track.artist ?? '').toLocaleLowerCase('tr').includes(normalizedQuery);
      const albumMatch = (track.album ?? '').toLocaleLowerCase('tr').includes(normalizedQuery);
      return titleMatch || artistMatch || albumMatch;
    });
    return sortTracks(matches, librarySortOrder);
  }, [librarySortOrder, normalizedQuery, tracks]);

  return (
    <ScreenContainer title={STRINGS.searchAdd.title} subtitle={STRINGS.searchAdd.subtitle}>
      <View style={styles.searchInputRow}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={STRINGS.searchAdd.searchPlaceholder}
          placeholderTextColor={COLORS.textMuted}
          accessibilityLabel={STRINGS.accessibility.searchInput}
          style={styles.searchInput}
          autoCorrect={false}
          returnKeyType="search"
        />
        {query.length > 0 ? (
          <Pressable
            onPress={() => setQuery('')}
            accessibilityRole="button"
            accessibilityLabel={STRINGS.accessibility.clearSearchButton}
            style={({ pressed }) => [styles.clearSearchButton, pressed ? styles.pressed : null]}
          >
            <Ionicons name="close-circle" size={20} color={COLORS.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {errorMessage ? (
        <FeedbackBanner tone="error" message={errorMessage} onDismiss={clearMessages} />
      ) : null}
      {statusMessage ? (
        <FeedbackBanner tone="info" message={statusMessage} onDismiss={clearMessages} />
      ) : null}

      <View style={styles.importCard}>
        <Text style={styles.cardTitle}>{STRINGS.searchAdd.localImportTitle}</Text>
        <Text style={styles.cardDescription}>{STRINGS.searchAdd.localImportDescription}</Text>
        <View style={styles.actionsRow}>
          <View style={styles.actionCell}>
            <ActionButton
              label={
                isImporting
                  ? STRINGS.searchAdd.pickingFilesButton
                  : STRINGS.searchAdd.pickFilesButton
              }
              icon="folder-open-outline"
              onPress={() => void importLocalFiles()}
              loading={isImporting}
              accessibilityLabel={STRINGS.accessibility.pickAudioFilesButton}
            />
          </View>
          <View style={styles.actionCell}>
            <ActionButton
              label={
                isScanning
                  ? STRINGS.searchAdd.scanningMediaButton
                  : STRINGS.searchAdd.scanMediaButton
              }
              icon="scan-outline"
              variant="secondary"
              onPress={() => void scanDeviceLibrary()}
              loading={isScanning}
              accessibilityLabel={STRINGS.accessibility.scanMediaButton}
            />
          </View>
        </View>
      </View>

      {normalizedQuery ? (
        <View style={styles.resultsSection}>
          <Text style={styles.sectionTitle}>
            {filteredTracks.length > 0
              ? STRINGS.searchAdd.searchResultsCount(filteredTracks.length)
              : STRINGS.searchAdd.searchResultsTitle}
          </Text>
          {filteredTracks.length > 0 ? (
            <SortOrderBar value={librarySortOrder} onChange={setLibrarySortOrder} />
          ) : null}
          {filteredTracks.length === 0 ? (
            <EmptyStateCard
              icon="search-outline"
              title={STRINGS.searchAdd.searchEmptyTitle}
              description={STRINGS.searchAdd.searchEmptyDescription}
            />
          ) : (
            filteredTracks.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                isActive={track.id === currentTrackId}
                isPlaying={isPlaying}
                isFavorite={favoriteSet.has(track.id)}
                onPress={(selected) => void playTrack(selected, filteredTracks)}
                onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
                onAddToPlaylist={setPlaylistModalTrack}
                onAddToQueue={(selected) => void addToQueue(selected)}
              />
            ))
          )}
        </View>
      ) : null}

      <EmptyStateCard
        icon="link-outline"
        title={STRINGS.searchAdd.urlPolicyTitle}
        description={STRINGS.searchAdd.urlPolicyDescription}
      />

      <PlaylistPickerModal
        visible={playlistModalTrack !== null}
        track={playlistModalTrack}
        onClose={() => setPlaylistModalTrack(null)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  searchInputRow: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    marginBottom: SPACING.md,
    minHeight: LAYOUT.minTouchTarget,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
  },
  searchInput: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    flex: 1,
    minHeight: LAYOUT.minTouchTarget,
    paddingVertical: SPACING.sm,
  },
  clearSearchButton: {
    alignItems: 'center',
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    width: LAYOUT.minTouchTarget,
  },
  pressed: {
    opacity: 0.75,
  },
  importCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  cardTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  cardDescription: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  actionCell: {
    flex: 1,
  },
  resultsSection: {
    marginBottom: SPACING.md,
  },
  sectionTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
});
