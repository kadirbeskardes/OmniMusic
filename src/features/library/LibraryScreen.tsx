import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { GroupSummaryRow } from '@/components/GroupSummaryRow';
import { PlaylistPickerModal } from '@/components/PlaylistPickerModal';
import { ScreenContainer } from '@/components/ScreenContainer';
import { SortOrderBar } from '@/components/SortOrderBar';
import { TrackManagementModal } from '@/components/TrackManagementModal';
import { TrackRow } from '@/components/TrackRow';
import { STRINGS } from '@/constants/strings';
import { findDuplicateTrackGroups, sortTracks } from '@/database/trackRepository';
import { isAppOwnedLocalFileUri } from '@/services/documentImportService';
import { formatTotalDuration } from '@/services/metadataParser';
import {
  type LibraryFilter,
  type LibrarySourceFilter,
  useAppShellStore,
} from '@/store/useAppShellStore';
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

const BASE_SOURCE_FILTERS: readonly {
  readonly key: LibrarySourceFilter;
  readonly label: string;
}[] = [
  { key: 'all', label: STRINGS.library.sourceFilters.all },
  { key: 'local', label: STRINGS.library.sourceFilters.local },
  { key: 'remote', label: STRINGS.library.sourceFilters.remote },
];

function normalizeArtistName(artist: string | null): string {
  const trimmed = artist?.trim();
  return trimmed ? trimmed : STRINGS.common.unknownArtist;
}

function normalizeAlbumTitle(album: string | null): string {
  const trimmed = album?.trim();
  return trimmed ? trimmed : STRINGS.common.unknownAlbum;
}

function matchesSearchQuery(track: Track, normalizedQuery: string): boolean {
  if (!normalizedQuery) {
    return true;
  }
  return (
    track.title.toLocaleLowerCase('tr').includes(normalizedQuery) ||
    (track.artist ?? '').toLocaleLowerCase('tr').includes(normalizedQuery) ||
    (track.album ?? '').toLocaleLowerCase('tr').includes(normalizedQuery)
  );
}

interface GroupTrackListProps {
  readonly title: string;
  readonly subtitle?: string | null;
  readonly tracks: readonly Track[];
  readonly currentTrackId: string | null;
  readonly isPlaying: boolean;
  readonly favoriteTrackIds: ReadonlySet<string>;
  readonly missingTrackIdSet: ReadonlySet<string>;
  readonly onBack: () => void;
  readonly onSelectTrack: (track: Track, queue: readonly Track[]) => void;
  readonly onShuffleGroup: (tracks: readonly Track[]) => void;
  readonly onToggleFavorite: (track: Track) => void;
  readonly onAddToPlaylist: (track: Track) => void;
  readonly onAddToQueue: (track: Track) => void;
  readonly onManageTrack: (track: Track) => void;
}

function GroupTrackList({
  title,
  subtitle,
  tracks,
  currentTrackId,
  isPlaying,
  favoriteTrackIds,
  missingTrackIdSet,
  onBack,
  onSelectTrack,
  onShuffleGroup,
  onToggleFavorite,
  onAddToPlaylist,
  onAddToQueue,
  onManageTrack,
}: GroupTrackListProps) {
  const totalDurationMs = tracks.reduce((sum, item) => sum + (item.durationMs ?? 0), 0);
  const metaSummary =
    totalDurationMs > 0
      ? STRINGS.playlists.playlistDurationLabel(tracks.length, formatTotalDuration(totalDurationMs))
      : STRINGS.common.trackCount(tracks.length);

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
        <Text style={styles.groupHeaderSubtitle}>{metaSummary}</Text>
        {tracks.length > 0 ? (
          <View style={styles.groupActionRow}>
            <View style={styles.actionCell}>
              <ActionButton
                label={STRINGS.library.groupPlayAllButton}
                icon="play"
                onPress={() => {
                  const first = tracks[0];
                  if (first) {
                    onSelectTrack(first, tracks);
                  }
                }}
                accessibilityLabel={STRINGS.accessibility.playGroupAllButton}
              />
            </View>
            <View style={styles.actionCell}>
              <ActionButton
                label={STRINGS.library.groupShuffleButton}
                icon="shuffle"
                variant="secondary"
                onPress={() => onShuffleGroup(tracks)}
                accessibilityLabel={STRINGS.accessibility.shuffleGroupButton}
              />
            </View>
          </View>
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
            isMissingFile={missingTrackIdSet.has(track.id)}
            onPress={(selected) => onSelectTrack(selected, tracks)}
            onToggleFavorite={onToggleFavorite}
            onAddToPlaylist={onAddToPlaylist}
            onAddToQueue={onAddToQueue}
            onManageTrack={onManageTrack}
          />
        ))
      )}
    </View>
  );
}

export function LibraryScreen() {
  const [libraryQuery, setLibraryQuery] = useState('');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [showBatchDeleteModal, setShowBatchDeleteModal] = useState(false);
  const [deleteBatchAppFiles, setDeleteBatchAppFiles] = useState(true);
  const [showDuplicatesModal, setShowDuplicatesModal] = useState(false);
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);
  const [playlistModalTracks, setPlaylistModalTracks] = useState<readonly Track[]>([]);
  const [managedTrack, setManagedTrack] = useState<Track | null>(null);

  const libraryFilter = useAppShellStore((state) => state.libraryFilter);
  const librarySourceFilter = useAppShellStore((state) => state.librarySourceFilter);
  const librarySortOrder = useAppShellStore((state) => state.librarySortOrder);
  const selectedArtist = useAppShellStore((state) => state.selectedArtist);
  const selectedAlbum = useAppShellStore((state) => state.selectedAlbum);
  const setLibraryFilter = useAppShellStore((state) => state.setLibraryFilter);
  const setLibrarySourceFilter = useAppShellStore((state) => state.setLibrarySourceFilter);
  const setLibrarySortOrder = useAppShellStore((state) => state.setLibrarySortOrder);
  const setSelectedArtist = useAppShellStore((state) => state.setSelectedArtist);
  const setSelectedAlbum = useAppShellStore((state) => state.setSelectedAlbum);

  const tracks = useLibraryStore((state) => state.tracks);
  const artists = useLibraryStore((state) => state.artists);
  const albums = useLibraryStore((state) => state.albums);
  const favoriteTrackIds = useLibraryStore((state) => state.favoriteTrackIds);
  const favoriteTracks = useLibraryStore((state) => state.favoriteTracks);
  const missingTrackIds = useLibraryStore((state) => state.missingTrackIds);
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
  const setFavoritesBatch = useLibraryStore((state) => state.setFavoritesBatch);
  const deleteTracks = useLibraryStore((state) => state.deleteTracks);
  const verifyLocalTracks = useLibraryStore((state) => state.verifyLocalTracks);
  const cleanupMissingTracks = useLibraryStore((state) => state.cleanupMissingTracks);
  const clearMessages = useLibraryStore((state) => state.clearMessages);

  const currentTrackId = usePlaybackStore((state) => state.currentTrack?.id ?? null);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const playTrack = usePlaybackStore((state) => state.playTrack);
  const playShuffled = usePlaybackStore((state) => state.playShuffled);
  const addToQueue = usePlaybackStore((state) => state.addToQueue);

  const favoriteSet = useMemo(() => new Set(favoriteTrackIds), [favoriteTrackIds]);
  const missingTrackIdSet = useMemo(() => new Set(missingTrackIds), [missingTrackIds]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const duplicateGroups = useMemo(
    () => findDuplicateTrackGroups(tracks, favoriteTrackIds),
    [favoriteTrackIds, tracks],
  );
  const allExtraDuplicateIds = useMemo(
    () => duplicateGroups.flatMap((group) => group.tracks.slice(1).map((item) => item.id)),
    [duplicateGroups],
  );
  const normalizedQuery = libraryQuery.trim().toLocaleLowerCase('tr');

  const sourceFilterOptions = useMemo(() => {
    if (missingTrackIds.length > 0) {
      return [
        ...BASE_SOURCE_FILTERS,
        {
          key: 'missing' as const,
          label: `${STRINGS.library.sourceFilters.missing} (${missingTrackIds.length})`,
        },
      ];
    }
    return BASE_SOURCE_FILTERS;
  }, [missingTrackIds.length]);

  const filterBySourceAndQuery = useMemo(
    () => (list: readonly Track[]) =>
      list.filter((track) => {
        if (librarySourceFilter === 'local' && track.playbackMode !== 'local_file') {
          return false;
        }
        if (librarySourceFilter === 'remote' && track.playbackMode === 'local_file') {
          return false;
        }
        if (librarySourceFilter === 'missing' && !missingTrackIdSet.has(track.id)) {
          return false;
        }
        return matchesSearchQuery(track, normalizedQuery);
      }),
    [librarySourceFilter, missingTrackIdSet, normalizedQuery],
  );

  const sortedTracks = useMemo(
    () => sortTracks(filterBySourceAndQuery(tracks), librarySortOrder),
    [filterBySourceAndQuery, librarySortOrder, tracks],
  );
  const sortedFavoriteTracks = useMemo(
    () => sortTracks(filterBySourceAndQuery(favoriteTracks), librarySortOrder),
    [favoriteTracks, filterBySourceAndQuery, librarySortOrder],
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
      tracks.filter((track) => {
        if (normalizeAlbumTitle(track.album) !== selectedAlbum.title) {
          return false;
        }
        if (selectedAlbum.title === STRINGS.common.unknownAlbum) {
          return true;
        }
        if (selectedAlbum.artist) {
          return normalizeArtistName(track.artist) === selectedAlbum.artist;
        }
        return !track.artist?.trim();
      }),
      librarySortOrder,
    );
  }, [librarySortOrder, selectedAlbum, tracks]);

  const filteredArtists = useMemo(() => {
    if (!normalizedQuery) {
      return artists;
    }
    return artists.filter((artist) =>
      artist.name.toLocaleLowerCase('tr').includes(normalizedQuery),
    );
  }, [artists, normalizedQuery]);

  const filteredAlbums = useMemo(() => {
    if (!normalizedQuery) {
      return albums;
    }
    return albums.filter(
      (album) =>
        album.title.toLocaleLowerCase('tr').includes(normalizedQuery) ||
        (album.artist ?? '').toLocaleLowerCase('tr').includes(normalizedQuery),
    );
  }, [albums, normalizedQuery]);

  const visibleSelectableTracks =
    libraryFilter === 'favorites' ? sortedFavoriteTracks : sortedTracks;
  const selectedTracks = useMemo(
    () => tracks.filter((item) => selectedIdSet.has(item.id)),
    [selectedIdSet, tracks],
  );
  const hasAppOwnedInBatch = useMemo(
    () => selectedTracks.some((item) => isAppOwnedLocalFileUri(item.localUri)),
    [selectedTracks],
  );

  const showSearchAndSource =
    tracks.length > 0 &&
    (libraryFilter === 'tracks' ||
      libraryFilter === 'favorites' ||
      (libraryFilter === 'artists' && selectedArtist === null) ||
      (libraryFilter === 'albums' && selectedAlbum === null));

  const showSortBar =
    tracks.length > 0 &&
    ((libraryFilter === 'tracks' && sortedTracks.length > 0) ||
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

  const toggleSelectionMode = () => {
    setSelectionMode((prev) => {
      if (prev) {
        setSelectedIds([]);
      }
      return !prev;
    });
  };

  const toggleTrackSelection = (track: Track) => {
    setSelectedIds((prev) =>
      prev.includes(track.id) ? prev.filter((id) => id !== track.id) : [...prev, track.id],
    );
  };

  const selectAllVisible = () => {
    if (visibleSelectableTracks.length === 0) {
      return;
    }
    const allSelected = visibleSelectableTracks.every((item) => selectedIdSet.has(item.id));
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleSelectableTracks.map((item) => item.id));
    }
  };

  const handleBatchQueue = async () => {
    for (const item of selectedTracks) {
      await addToQueue(item);
    }
    setSelectionMode(false);
    setSelectedIds([]);
  };

  const handleBatchPlaySelected = async () => {
    const first = selectedTracks[0];
    if (!first) {
      return;
    }
    setSelectionMode(false);
    setSelectedIds([]);
    await playTrack(first, selectedTracks);
  };

  const handleOpenDuplicatesCheck = () => {
    if (duplicateGroups.length === 0) {
      setDuplicateNotice(STRINGS.library.duplicatesNoneFoundMessage);
      return;
    }
    setDuplicateNotice(null);
    setShowDuplicatesModal(true);
  };

  const handleCleanDuplicateIds = async (ids: readonly string[]) => {
    if (ids.length === 0) {
      return;
    }
    const removed = await deleteTracks(ids, { deleteAppFiles: false });
    if (removed > 0) {
      setDuplicateNotice(STRINGS.library.duplicatesCleanedMessage(removed));
    }
    if (duplicateGroups.length <= 1) {
      setShowDuplicatesModal(false);
    }
  };

  const handleConfirmBatchDelete = async () => {
    const ids = [...selectedIds];
    setShowBatchDeleteModal(false);
    setSelectionMode(false);
    setSelectedIds([]);
    await deleteTracks(ids, { deleteAppFiles: hasAppOwnedInBatch && deleteBatchAppFiles });
  };

  const headerRight =
    tracks.length > 0 && (libraryFilter === 'tracks' || libraryFilter === 'favorites') ? (
      <Pressable
        onPress={toggleSelectionMode}
        accessibilityRole="button"
        accessibilityLabel={STRINGS.accessibility.toggleBatchSelectButton}
        style={({ pressed }) => [
          styles.headerToggleBtn,
          selectionMode ? styles.headerToggleBtnActive : null,
          pressed ? styles.rowPressed : null,
        ]}
      >
        <Ionicons
          name={selectionMode ? 'close-outline' : 'checkbox-outline'}
          size={18}
          color={selectionMode ? COLORS.accent : COLORS.textPrimary}
        />
        <Text
          style={[styles.headerToggleText, selectionMode ? styles.headerToggleTextActive : null]}
        >
          {selectionMode ? STRINGS.library.batchCancelButton : STRINGS.library.batchSelectButton}
        </Text>
      </Pressable>
    ) : undefined;

  return (
    <ScreenContainer
      title={STRINGS.library.title}
      subtitle={STRINGS.library.subtitle}
      headerRight={headerRight}
    >
      <View style={styles.filterRow} accessibilityRole="tablist">
        {FILTER_OPTIONS.map((option) => {
          const isSelected = option.key === libraryFilter;
          return (
            <Pressable
              key={option.key}
              onPress={() => {
                setSelectionMode(false);
                setSelectedIds([]);
                setLibraryFilter(option.key);
              }}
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

      {duplicateNotice ? (
        <FeedbackBanner
          tone="info"
          message={duplicateNotice}
          onDismiss={() => setDuplicateNotice(null)}
        />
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

      {showSearchAndSource ? (
        <View style={styles.toolsBlock}>
          <View style={styles.searchInputRow}>
            <Ionicons name="search-outline" size={18} color={COLORS.textMuted} />
            <TextInput
              value={libraryQuery}
              onChangeText={setLibraryQuery}
              placeholder={STRINGS.library.searchPlaceholder}
              placeholderTextColor={COLORS.textMuted}
              accessibilityLabel={STRINGS.library.searchPlaceholder}
              style={styles.searchInput}
              autoCorrect={false}
            />
            {libraryQuery.length > 0 ? (
              <Pressable
                onPress={() => setLibraryQuery('')}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.clearSearchButton}
                style={styles.clearIconBtn}
              >
                <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
              </Pressable>
            ) : null}
          </View>

          {libraryFilter === 'tracks' || libraryFilter === 'favorites' ? (
            <View style={styles.sourceRow}>
              {sourceFilterOptions.map((option) => {
                const selected = librarySourceFilter === option.key;
                return (
                  <Pressable
                    key={option.key}
                    onPress={() => setLibrarySourceFilter(option.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={STRINGS.accessibility.librarySourceFilterTab(option.label)}
                    style={[styles.sourceChip, selected ? styles.sourceChipActive : null]}
                  >
                    <Text
                      style={[styles.sourceChipText, selected ? styles.sourceChipTextActive : null]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}

              <Pressable
                onPress={() => verifyLocalTracks()}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.verifyLocalFilesButton}
                style={styles.verifyChip}
              >
                <Ionicons name="checkmark-done-outline" size={14} color={COLORS.textSecondary} />
                <Text style={styles.verifyChipText}>{STRINGS.library.verifyFilesButton}</Text>
              </Pressable>

              <Pressable
                onPress={handleOpenDuplicatesCheck}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.findDuplicatesButton}
                style={styles.verifyChip}
              >
                <Ionicons name="copy-outline" size={14} color={COLORS.textSecondary} />
                <Text style={styles.verifyChipText}>{STRINGS.library.findDuplicatesButton}</Text>
              </Pressable>
            </View>
          ) : null}

          {missingTrackIds.length > 0 ? (
            <ActionButton
              label={STRINGS.library.cleanupMissingButton(missingTrackIds.length)}
              icon="trash-outline"
              variant="secondary"
              onPress={() => void cleanupMissingTracks()}
            />
          ) : null}
        </View>
      ) : null}

      {selectionMode ? (
        <View style={styles.batchBar}>
          <View style={styles.batchTopRow}>
            <Text style={styles.batchCountText}>
              {STRINGS.library.batchSelectedCount(selectedIds.length)}
            </Text>
            <Pressable
              onPress={selectAllVisible}
              accessibilityRole="button"
              style={styles.batchSelectAllBtn}
            >
              <Text style={styles.batchSelectAllText}>{STRINGS.library.batchSelectAllButton}</Text>
            </Pressable>
          </View>
          {selectedIds.length > 0 ? (
            <View style={styles.batchActionsRow}>
              <Pressable
                onPress={() => void handleBatchPlaySelected()}
                accessibilityRole="button"
                style={styles.batchActionChip}
              >
                <Ionicons name="play-outline" size={16} color={COLORS.accent} />
                <Text style={styles.batchActionText}>
                  {STRINGS.library.batchPlaySelectedButton}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void handleBatchQueue()}
                accessibilityRole="button"
                style={styles.batchActionChip}
              >
                <Ionicons name="add-circle-outline" size={16} color={COLORS.textPrimary} />
                <Text style={styles.batchActionText}>{STRINGS.library.batchAddQueueButton}</Text>
              </Pressable>
              <Pressable
                onPress={() => setPlaylistModalTracks(selectedTracks)}
                accessibilityRole="button"
                style={styles.batchActionChip}
              >
                <Ionicons name="list-outline" size={16} color={COLORS.textPrimary} />
                <Text style={styles.batchActionText}>{STRINGS.library.batchAddPlaylistButton}</Text>
              </Pressable>
              <Pressable
                onPress={() => void setFavoritesBatch(selectedIds, true)}
                accessibilityRole="button"
                style={styles.batchActionChip}
              >
                <Ionicons name="heart-outline" size={16} color={COLORS.accent} />
                <Text style={styles.batchActionText}>{STRINGS.library.batchFavoriteButton}</Text>
              </Pressable>
              {selectedTracks.some((item) => favoriteSet.has(item.id)) ? (
                <Pressable
                  onPress={() => void setFavoritesBatch(selectedIds, false)}
                  accessibilityRole="button"
                  style={styles.batchActionChip}
                >
                  <Ionicons name="heart-dislike-outline" size={16} color={COLORS.textSecondary} />
                  <Text style={styles.batchActionText}>
                    {STRINGS.library.batchUnfavoriteButton}
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => setShowBatchDeleteModal(true)}
                accessibilityRole="button"
                style={[styles.batchActionChip, styles.batchDeleteChip]}
              >
                <Ionicons name="trash-outline" size={16} color={COLORS.error} />
                <Text style={[styles.batchActionText, { color: COLORS.error }]}>
                  {STRINGS.library.batchDeleteButton}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {showSortBar ? (
        <SortOrderBar value={librarySortOrder} onChange={setLibrarySortOrder} />
      ) : null}

      {tracks.length === 0 ? (
        <EmptyStateCard
          icon="musical-notes-outline"
          title={STRINGS.library.emptyTitle}
          description={STRINGS.library.emptyDescription}
        />
      ) : libraryFilter === 'tracks' ? (
        sortedTracks.length === 0 ? (
          <EmptyStateCard
            icon="search-outline"
            title={STRINGS.library.filteredEmptyTitle}
            description={STRINGS.library.filteredEmptyDescription}
          />
        ) : (
          <View>
            {sortedTracks.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                isActive={track.id === currentTrackId}
                isPlaying={isPlaying}
                isFavorite={favoriteSet.has(track.id)}
                isMissingFile={missingTrackIdSet.has(track.id)}
                selectionMode={selectionMode}
                isSelected={selectedIdSet.has(track.id)}
                onToggleSelect={toggleTrackSelection}
                onPress={(selected) => void playTrack(selected, sortedTracks)}
                onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
                onAddToPlaylist={(selected) => setPlaylistModalTracks([selected])}
                onAddToQueue={(selected) => void addToQueue(selected)}
                onManageTrack={setManagedTrack}
              />
            ))}
          </View>
        )
      ) : libraryFilter === 'favorites' ? (
        sortedFavoriteTracks.length === 0 ? (
          <EmptyStateCard
            icon="heart-outline"
            title={
              favoriteTracks.length === 0
                ? STRINGS.library.favoritesEmptyTitle
                : STRINGS.library.filteredEmptyTitle
            }
            description={
              favoriteTracks.length === 0
                ? STRINGS.library.favoritesEmptyDescription
                : STRINGS.library.filteredEmptyDescription
            }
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
                isMissingFile={missingTrackIdSet.has(track.id)}
                selectionMode={selectionMode}
                isSelected={selectedIdSet.has(track.id)}
                onToggleSelect={toggleTrackSelection}
                onPress={(selected) => void playTrack(selected, sortedFavoriteTracks)}
                onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
                onAddToPlaylist={(selected) => setPlaylistModalTracks([selected])}
                onAddToQueue={(selected) => void addToQueue(selected)}
                onManageTrack={setManagedTrack}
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
            missingTrackIdSet={missingTrackIdSet}
            onBack={() => setSelectedArtist(null)}
            onSelectTrack={(selected, queue) => void playTrack(selected, queue)}
            onShuffleGroup={(groupTracks) => void playShuffled(groupTracks)}
            onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
            onAddToPlaylist={(selected) => setPlaylistModalTracks([selected])}
            onAddToQueue={(selected) => void addToQueue(selected)}
            onManageTrack={setManagedTrack}
          />
        ) : (
          <View>
            {filteredArtists.map((artist) => (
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
          missingTrackIdSet={missingTrackIdSet}
          onBack={() => setSelectedAlbum(null)}
          onSelectTrack={(selected, queue) => void playTrack(selected, queue)}
          onShuffleGroup={(groupTracks) => void playShuffled(groupTracks)}
          onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
          onAddToPlaylist={(selected) => setPlaylistModalTracks([selected])}
          onAddToQueue={(selected) => void addToQueue(selected)}
          onManageTrack={setManagedTrack}
        />
      ) : (
        <View>
          {filteredAlbums.map((album, idx) => (
            <GroupSummaryRow
              key={`${album.title}:${album.artist ?? 'none'}:${idx}`}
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
        visible={playlistModalTracks.length > 0}
        track={playlistModalTracks.length === 1 ? (playlistModalTracks[0] ?? null) : null}
        tracks={playlistModalTracks}
        onClose={() => {
          setPlaylistModalTracks([]);
          setSelectionMode(false);
          setSelectedIds([]);
        }}
      />

      <TrackManagementModal
        visible={managedTrack !== null}
        track={managedTrack}
        isFavorite={managedTrack ? favoriteSet.has(managedTrack.id) : false}
        isMissingFile={managedTrack ? missingTrackIdSet.has(managedTrack.id) : false}
        onClose={() => setManagedTrack(null)}
        onAddToPlaylist={(target) => setPlaylistModalTracks([target])}
        onPlayTrack={(target) => void playTrack(target, sortedTracks)}
      />

      <Modal
        visible={showBatchDeleteModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowBatchDeleteModal(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setShowBatchDeleteModal(false)}>
          <Pressable style={styles.modalCard} onPress={(event) => event.stopPropagation()}>
            <Text style={styles.modalTitle}>{STRINGS.library.batchDeleteTitle}</Text>
            <Text style={styles.modalBody}>
              {STRINGS.library.batchDeleteDescription(selectedIds.length)}
            </Text>
            {hasAppOwnedInBatch ? (
              <Pressable
                onPress={() => setDeleteBatchAppFiles((prev) => !prev)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: deleteBatchAppFiles }}
                style={styles.checkboxRow}
              >
                <Ionicons
                  name={deleteBatchAppFiles ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={deleteBatchAppFiles ? COLORS.accent : COLORS.textMuted}
                />
                <Text style={styles.checkboxLabel}>
                  {STRINGS.trackManagement.deleteAppFileToggle}
                </Text>
              </Pressable>
            ) : null}
            <View style={styles.actionsRow}>
              <View style={styles.actionCell}>
                <ActionButton
                  label={STRINGS.playlists.cancelButton}
                  variant="secondary"
                  onPress={() => setShowBatchDeleteModal(false)}
                />
              </View>
              <View style={styles.actionCell}>
                <ActionButton
                  label={STRINGS.trackManagement.confirmDeleteButton}
                  icon="trash-outline"
                  onPress={() => void handleConfirmBatchDelete()}
                />
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={showDuplicatesModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDuplicatesModal(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setShowDuplicatesModal(false)}>
          <Pressable style={styles.modalCard} onPress={(event) => event.stopPropagation()}>
            <Text style={styles.modalTitle}>{STRINGS.library.duplicatesModalTitle}</Text>
            <Text style={styles.modalBody}>{STRINGS.library.duplicatesModalDescription}</Text>

            <ScrollView
              style={styles.duplicatesList}
              contentContainerStyle={styles.duplicatesContent}
            >
              {duplicateGroups.map((group) => {
                const primary = group.tracks[0];
                const extras = group.tracks.slice(1);
                return (
                  <View key={group.key} style={styles.duplicateGroupCard}>
                    <Text style={styles.duplicateGroupTitle} numberOfLines={1}>
                      {`${group.title} (${group.tracks.length})`}
                    </Text>
                    <Text style={styles.duplicateGroupArtist} numberOfLines={1}>
                      {group.artist ?? STRINGS.common.unknownArtist}
                    </Text>
                    {primary ? (
                      <Text style={styles.duplicateKeepLabel} numberOfLines={1}>
                        {STRINGS.library.duplicatesKeepFirstLabel(primary.title)}
                      </Text>
                    ) : null}
                    <ActionButton
                      label={STRINGS.library.duplicatesCleanGroupButton}
                      icon="trash-outline"
                      variant="secondary"
                      onPress={() => void handleCleanDuplicateIds(extras.map((item) => item.id))}
                    />
                  </View>
                );
              })}
            </ScrollView>

            {allExtraDuplicateIds.length > 0 ? (
              <ActionButton
                label={STRINGS.library.duplicatesCleanAllButton(allExtraDuplicateIds.length)}
                icon="trash-outline"
                onPress={() => {
                  setShowDuplicatesModal(false);
                  void handleCleanDuplicateIds(allExtraDuplicateIds);
                }}
              />
            ) : null}

            <ActionButton
              label={STRINGS.playlists.closeButton}
              variant="secondary"
              onPress={() => setShowDuplicatesModal(false)}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerToggleBtn: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.xs,
    minHeight: 38,
    paddingHorizontal: SPACING.sm + 4,
  },
  headerToggleBtnActive: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
  },
  headerToggleText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
    fontWeight: '700',
  },
  headerToggleTextActive: {
    color: COLORS.accent,
  },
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
    minHeight: LAYOUT.minTouchTarget - 4,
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
  actionCell: {
    flex: 1,
  },
  toolsBlock: {
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  searchInputRow: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.xs,
    minHeight: LAYOUT.minTouchTarget,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
  },
  searchInput: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    flex: 1,
    minHeight: LAYOUT.minTouchTarget,
    paddingVertical: SPACING.xs,
  },
  clearIconBtn: {
    alignItems: 'center',
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    width: LAYOUT.minTouchTarget,
  },
  sourceRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  sourceChip: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 34,
    paddingHorizontal: SPACING.sm + 4,
    paddingVertical: SPACING.xs,
  },
  sourceChipActive: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
  },
  sourceChipText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  sourceChipTextActive: {
    color: COLORS.accent,
    fontWeight: '700',
  },
  verifyChip: {
    alignItems: 'center',
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 4,
    minHeight: 34,
    paddingHorizontal: SPACING.sm + 4,
    paddingVertical: SPACING.xs,
  },
  verifyChipText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  batchBar: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.accent,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  batchTopRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  batchCountText: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '700',
  },
  batchSelectAllBtn: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  batchSelectAllText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '700',
  },
  batchActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  batchActionChip: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: SPACING.sm + 4,
  },
  batchDeleteChip: {
    borderColor: COLORS.error,
  },
  batchActionText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
    fontWeight: '600',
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
  groupActionRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  duplicatesList: {
    maxHeight: 280,
  },
  duplicatesContent: {
    gap: SPACING.sm,
  },
  duplicateGroupCard: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.xs,
    padding: SPACING.sm + 4,
  },
  duplicateGroupTitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '700',
  },
  duplicateGroupArtist: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  duplicateKeepLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.success,
    marginBottom: SPACING.xs,
  },
  modalBackdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(11, 13, 18, 0.8)',
    flex: 1,
    justifyContent: 'center',
    padding: SPACING.md,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.md,
    padding: SPACING.md,
    width: '100%',
  },
  modalTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  modalBody: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
  },
  checkboxRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: LAYOUT.minTouchTarget,
  },
  checkboxLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
    flex: 1,
  },
  rowPressed: {
    opacity: 0.75,
  },
});
