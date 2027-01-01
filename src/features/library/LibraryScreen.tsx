import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { GroupSummaryRow } from '@/components/GroupSummaryRow';
import { PlaylistPickerModal } from '@/components/PlaylistPickerModal';
import { ScreenContainer } from '@/components/ScreenContainer';
import { SortOrderBar } from '@/components/SortOrderBar';
import { TrackRow } from '@/components/TrackRow';
import { STRINGS } from '@/constants/strings';
import { sortTracks } from '@/database/trackRepository';
import type { RootStackParamList } from '@/navigation/types';
import { type LibraryFilter, useAppShellStore } from '@/store/useAppShellStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { Track } from '@/types/music';

const FILTER_OPTIONS: readonly { readonly key: LibraryFilter; readonly label: string }[] = [
  { key: 'tracks', label: STRINGS.library.filters.tracks },
  { key: 'favorites', label: STRINGS.library.filters.favorites },
  { key: 'artists', label: STRINGS.library.filters.artists },
  { key: 'albums', label: STRINGS.library.filters.albums },
];

function normalizeArtistName(artist: string | null): string {
  const trimmed = artist?.trim();
  return trimmed ? trimmed : STRINGS.common.unknownArtist;
}

function normalizeAlbumTitle(album: string | null): string {
  const trimmed = album?.trim();
  return trimmed ? trimmed : STRINGS.common.unknownAlbum;
}

interface GroupTrackListProps {
  readonly title: string;
  readonly subtitle?: string | null;
  readonly tracks: readonly Track[];
  readonly currentTrackId: string | null;
  readonly isPlaying: boolean;
  readonly favoriteTrackIds: ReadonlySet<string>;
  readonly onBack: () => void;
  readonly onSelectTrack: (track: Track, queue: readonly Track[]) => void;
  readonly onToggleFavorite: (track: Track) => void;
  readonly onAddToPlaylist: (track: Track) => void;
  readonly onAddToQueue: (track: Track) => void;
}

function GroupTrackList({
  title,
  subtitle,
  tracks,
  currentTrackId,
  isPlaying,
  favoriteTrackIds,
  onBack,
  onSelectTrack,
  onToggleFavorite,
  onAddToPlaylist,
  onAddToQueue,
}: GroupTrackListProps) {
  return (
    <View>
      <View style={styles.groupHeaderCard}>
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={STRINGS.accessibility.backToGroupList}
          style={({ pressed }) => [styles.backButton, pressed ? styles.rowPressed : null]}
        >
          <Ionicons name="arrow-back" size={18} color={COLORS.accent} />
          <Text style={styles.backButtonText}>{STRINGS.library.backToGroupList}</Text>
        </Pressable>
        <Text style={styles.groupHeaderTitle} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.groupHeaderSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {tracks.length === 0 ? (
        <EmptyStateCard
          icon="musical-notes-outline"
          title={title}
          description={STRINGS.library.groupEmptyDescription}
        />
      ) : (
        tracks.map((track) => (
          <TrackRow
            key={track.id}
            track={track}
            isActive={track.id === currentTrackId}
            isPlaying={isPlaying}
            isFavorite={favoriteTrackIds.has(track.id)}
            onPress={(selected) => onSelectTrack(selected, tracks)}
            onToggleFavorite={onToggleFavorite}
            onAddToPlaylist={onAddToPlaylist}
            onAddToQueue={onAddToQueue}
          />
        ))
      )}
    </View>
  );
}

export function LibraryScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);

  const libraryFilter = useAppShellStore((state) => state.libraryFilter);
  const librarySortOrder = useAppShellStore((state) => state.librarySortOrder);
  const selectedArtist = useAppShellStore((state) => state.selectedArtist);
  const selectedAlbum = useAppShellStore((state) => state.selectedAlbum);
  const setLibraryFilter = useAppShellStore((state) => state.setLibraryFilter);
  const setLibrarySortOrder = useAppShellStore((state) => state.setLibrarySortOrder);
  const setSelectedArtist = useAppShellStore((state) => state.setSelectedArtist);
  const setSelectedAlbum = useAppShellStore((state) => state.setSelectedAlbum);

  const tracks = useLibraryStore((state) => state.tracks);
  const artists = useLibraryStore((state) => state.artists);
  const albums = useLibraryStore((state) => state.albums);
  const favoriteTrackIds = useLibraryStore((state) => state.favoriteTrackIds);
  const favoriteTracks = useLibraryStore((state) => state.favoriteTracks);
  const permissionState = useLibraryStore((state) => state.permissionState);
  const isScanning = useLibraryStore((state) => state.isScanning);
  const isImporting = useLibraryStore((state) => state.isImporting);
  const statusMessage = useLibraryStore((state) => state.statusMessage);
  const errorMessage = useLibraryStore((state) => state.errorMessage);
  const initializeLibrary = useLibraryStore((state) => state.initializeLibrary);
  const requestPermissionAndScan = useLibraryStore((state) => state.requestPermissionAndScan);
  const scanDeviceLibrary = useLibraryStore((state) => state.scanDeviceLibrary);
  const importLocalFiles = useLibraryStore((state) => state.importLocalFiles);
  const toggleFavorite = useLibraryStore((state) => state.toggleFavorite);
  const clearMessages = useLibraryStore((state) => state.clearMessages);

  const currentTrackId = usePlaybackStore((state) => state.currentTrack?.id ?? null);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const playTrack = usePlaybackStore((state) => state.playTrack);
  const addToQueue = usePlaybackStore((state) => state.addToQueue);

  const favoriteSet = useMemo(() => new Set(favoriteTrackIds), [favoriteTrackIds]);
  const sortedTracks = useMemo(
    () => sortTracks(tracks, librarySortOrder),
    [librarySortOrder, tracks],
  );
  const sortedFavoriteTracks = useMemo(
    () => sortTracks(favoriteTracks, librarySortOrder),
    [favoriteTracks, librarySortOrder],
  );
  const artistGroupTracks = useMemo(() => {
    if (selectedArtist === null) {
      return [];
    }
    return sortTracks(
      tracks.filter((track) => normalizeArtistName(track.artist) === selectedArtist),
      librarySortOrder,
    );
  }, [librarySortOrder, selectedArtist, tracks]);
  const albumGroupTracks = useMemo(() => {
    if (selectedAlbum === null) {
      return [];
    }
    return sortTracks(
      tracks.filter((track) => normalizeAlbumTitle(track.album) === selectedAlbum.title),
      librarySortOrder,
    );
  }, [librarySortOrder, selectedAlbum, tracks]);

  const showSortBar =
    tracks.length > 0 &&
    (libraryFilter === 'tracks' ||
      (libraryFilter === 'favorites' && sortedFavoriteTracks.length > 0) ||
      (libraryFilter === 'artists' && selectedArtist !== null) ||
      (libraryFilter === 'albums' && selectedAlbum !== null));

  const permissionDescription =
    permissionState === 'blocked'
      ? STRINGS.library.permissionBlockedDescription
      : permissionState === 'denied'
        ? STRINGS.library.permissionDeniedDescription
        : STRINGS.library.permissionPendingDescription;

  const handlePermissionAction = () => {
    if (permissionState === 'blocked') {
      void Linking.openSettings();
      return;
    }
    void requestPermissionAndScan();
  };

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

      {errorMessage ? (
        <FeedbackBanner
          tone="error"
          message={errorMessage}
          actionLabel={STRINGS.common.retry}
          onAction={() => void initializeLibrary()}
          onDismiss={clearMessages}
        />
      ) : null}

      {statusMessage ? (
        <FeedbackBanner tone="info" message={statusMessage} onDismiss={clearMessages} />
      ) : null}

      {permissionState !== 'granted' ? (
        <View style={styles.permissionCard}>
          <Text style={styles.permissionTitle}>{STRINGS.library.permissionTitle}</Text>
          <Text style={styles.permissionDescription}>{permissionDescription}</Text>
          <View style={styles.actionsRow}>
            <View style={styles.actionCell}>
              <ActionButton
                label={STRINGS.library.permissionGrantButton}
                icon="shield-checkmark-outline"
                onPress={handlePermissionAction}
                loading={isScanning}
                accessibilityLabel={STRINGS.accessibility.requestPermissionButton}
              />
            </View>
            <View style={styles.actionCell}>
              <ActionButton
                label={STRINGS.library.importButton}
                icon="folder-open-outline"
                variant="secondary"
                onPress={() => void importLocalFiles()}
                loading={isImporting}
                accessibilityLabel={STRINGS.accessibility.pickAudioFilesButton}
              />
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.actionsRow}>
          <View style={styles.actionCell}>
            <ActionButton
              label={isScanning ? STRINGS.library.scanningButton : STRINGS.library.scanButton}
              icon="refresh-outline"
              onPress={() => void scanDeviceLibrary()}
              loading={isScanning}
              accessibilityLabel={STRINGS.accessibility.scanMediaButton}
            />
          </View>
          <View style={styles.actionCell}>
            <ActionButton
              label={STRINGS.library.importButton}
              icon="folder-open-outline"
              variant="secondary"
              onPress={() => void importLocalFiles()}
              loading={isImporting}
              accessibilityLabel={STRINGS.accessibility.pickAudioFilesButton}
            />
          </View>
        </View>
      )}

      {showSortBar ? (
        <SortOrderBar value={librarySortOrder} onChange={setLibrarySortOrder} />
      ) : null}

      {tracks.some((item) => item.playbackMode === 'local_file') ? (
        <View style={styles.converterShortcutRow}>
          <ActionButton
            label={STRINGS.library.convertButton}
            icon="swap-horizontal-outline"
            variant="secondary"
            onPress={() => navigation.navigate('Converter')}
            accessibilityLabel={STRINGS.accessibility.openConverterButton}
          />
        </View>
      ) : null}

      {tracks.length === 0 ? (
        <EmptyStateCard
          icon="musical-notes-outline"
          title={STRINGS.library.emptyTitle}
          description={STRINGS.library.emptyDescription}
        />
      ) : libraryFilter === 'tracks' ? (
        <View>
          {sortedTracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              isActive={track.id === currentTrackId}
              isPlaying={isPlaying}
              isFavorite={favoriteSet.has(track.id)}
              onPress={(selected) => void playTrack(selected, sortedTracks)}
              onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
              onAddToPlaylist={setPlaylistModalTrack}
              onAddToQueue={(selected) => void addToQueue(selected)}
            />
          ))}
        </View>
      ) : libraryFilter === 'favorites' ? (
        sortedFavoriteTracks.length === 0 ? (
          <EmptyStateCard
            icon="heart-outline"
            title={STRINGS.library.favoritesEmptyTitle}
            description={STRINGS.library.favoritesEmptyDescription}
          />
        ) : (
          <View>
            {sortedFavoriteTracks.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                isActive={track.id === currentTrackId}
                isPlaying={isPlaying}
                isFavorite
                onPress={(selected) => void playTrack(selected, sortedFavoriteTracks)}
                onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
                onAddToPlaylist={setPlaylistModalTrack}
                onAddToQueue={(selected) => void addToQueue(selected)}
              />
            ))}
          </View>
        )
      ) : libraryFilter === 'artists' ? (
        selectedArtist !== null ? (
          <GroupTrackList
            title={selectedArtist}
            tracks={artistGroupTracks}
            currentTrackId={currentTrackId}
            isPlaying={isPlaying}
            favoriteTrackIds={favoriteSet}
            onBack={() => setSelectedArtist(null)}
            onSelectTrack={(selected, queue) => void playTrack(selected, queue)}
            onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
            onAddToPlaylist={setPlaylistModalTrack}
            onAddToQueue={(selected) => void addToQueue(selected)}
          />
        ) : (
          <View>
            {artists.map((artist) => (
              <GroupSummaryRow
                key={artist.name}
                icon="person-outline"
                title={artist.name}
                trackCount={artist.trackCount}
                onPress={() => setSelectedArtist(artist.name)}
              />
            ))}
          </View>
        )
      ) : selectedAlbum !== null ? (
        <GroupTrackList
          title={selectedAlbum.title}
          subtitle={selectedAlbum.artist}
          tracks={albumGroupTracks}
          currentTrackId={currentTrackId}
          isPlaying={isPlaying}
          favoriteTrackIds={favoriteSet}
          onBack={() => setSelectedAlbum(null)}
          onSelectTrack={(selected, queue) => void playTrack(selected, queue)}
          onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
          onAddToPlaylist={setPlaylistModalTrack}
          onAddToQueue={(selected) => void addToQueue(selected)}
        />
      ) : (
        <View>
          {albums.map((album) => (
            <GroupSummaryRow
              key={`${album.title}:${album.artist ?? ''}`}
              icon="disc-outline"
              title={album.title}
              subtitle={album.artist}
              trackCount={album.trackCount}
              onPress={() => setSelectedAlbum({ title: album.title, artist: album.artist })}
            />
          ))}
        </View>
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
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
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
  permissionCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  permissionTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  permissionDescription: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  converterShortcutRow: {
    marginBottom: SPACING.md,
  },
  actionCell: {
    flex: 1,
  },
  groupHeaderCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.xs,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  backButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: SPACING.xs,
    minHeight: 36,
    paddingVertical: SPACING.xs,
  },
  backButtonText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '700',
  },
  groupHeaderTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  groupHeaderSubtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  rowPressed: {
    opacity: 0.75,
  },
});
