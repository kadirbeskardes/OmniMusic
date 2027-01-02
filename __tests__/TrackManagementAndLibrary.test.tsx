import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { SeekBar } from '@/components/SeekBar';
import { TrackManagementModal } from '@/components/TrackManagementModal';
import { STRINGS } from '@/constants/strings';
import { HomeScreen } from '@/features/home/HomeScreen';
import { LibraryScreen } from '@/features/library/LibraryScreen';
import { PlayerScreen } from '@/features/player/PlayerScreen';
import { useAppShellStore } from '@/store/useAppShellStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import type { AlbumSummary, ArtistSummary, PlaylistSummary, Track } from '@/types/music';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
  }),
}));

jest.mock('expo-file-system', () => ({
  Directory: jest.fn(),
  File: jest.fn(),
  Paths: {
    document: { uri: 'file:///app-docs/' },
    cache: { uri: 'file:///app-cache/' },
  },
}));

jest.mock('@/database/client', () => ({
  runWithDatabase: jest.fn(async (task: (db: unknown) => Promise<unknown>) => task({})),
}));

jest.mock('@/database/settingsRepository', () => ({
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
}));

jest.mock('@/services/playbackService', () => ({
  localPlaybackService: {
    setStatusListener: jest.fn(),
    setTrackChangedListener: jest.fn(),
    loadQueueAndPlay: jest.fn(async () => {}),
    loadAndPlay: jest.fn(async () => {}),
    skipToIndex: jest.fn(),
    syncQueueOrder: jest.fn(),
    appendToQueue: jest.fn(),
    insertInQueue: jest.fn(),
    removeFromQueue: jest.fn(),
    setRepeatMode: jest.fn(),
    setPlaybackRate: jest.fn(),
    updateLockScreenMetadata: jest.fn(),
    play: jest.fn(),
    pause: jest.fn(),
    seekToSeconds: jest.fn(async () => {}),
    dispose: jest.fn(),
  },
}));

const TRACK_DEVICE: Track = {
  id: 'trk_dev_1',
  providerId: 'local_mediastore',
  providerContentId: 'media_1',
  title: 'Yıldızların Altında',
  artist: 'Deniz',
  album: 'Gece Albümü',
  durationMs: 180_000,
  artworkUri: null,
  localUri: 'file:///storage/emulated/0/Music/yildiz.mp3',
  playbackMode: 'local_file',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
};

const TRACK_IMPORTED: Track = {
  id: 'trk_imp_2',
  providerId: 'local_file',
  providerContentId: 'imported.mp3',
  title: 'Sabah Rüzgarı',
  artist: 'Ayşe',
  album: 'Sabah',
  durationMs: 210_000,
  artworkUri: null,
  localUri: 'file:///app-docs/imported-audio/sabah.mp3',
  playbackMode: 'local_file',
  createdAt: '2026-12-02T10:00:00Z',
  updatedAt: '2026-12-02T10:00:00Z',
};

const TRACK_REMOTE: Track = {
  id: 'trk_rem_3',
  providerId: 'audius_official',
  providerContentId: 'aud_99',
  title: 'Akustik Akış',
  artist: 'Mert',
  album: null,
  durationMs: 150_000,
  artworkUri: 'https://example.com/art.jpg',
  localUri: null,
  streamUrl: 'https://example.com/stream.mp3',
  playbackMode: 'extracted_stream',
  createdAt: '2026-12-03T10:00:00Z',
  updatedAt: '2026-12-03T10:00:00Z',
};

const ARTISTS: readonly ArtistSummary[] = [
  { name: 'Ayşe', trackCount: 1 },
  { name: 'Deniz', trackCount: 1 },
  { name: 'Mert', trackCount: 1 },
];

const ALBUMS: readonly AlbumSummary[] = [
  { title: 'Gece Albümü', artist: 'Deniz', trackCount: 1 },
  { title: 'Sabah', artist: 'Ayşe', trackCount: 1 },
];

const PLAYLISTS: readonly PlaylistSummary[] = [
  {
    id: 'pl_1',
    name: 'Yolculuk',
    description: null,
    trackCount: 2,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
  },
];

describe('TrackManagement, redesigned Library/Home/Player, and SeekBar', () => {
  const initialLibraryActions = {
    initializeLibrary: useLibraryStore.getState().initializeLibrary,
    toggleFavorite: useLibraryStore.getState().toggleFavorite,
    setFavoritesBatch: useLibraryStore.getState().setFavoritesBatch,
    updateTrackInfo: useLibraryStore.getState().updateTrackInfo,
    deleteTracks: useLibraryStore.getState().deleteTracks,
    verifyLocalTracks: useLibraryStore.getState().verifyLocalTracks,
    cleanupMissingTracks: useLibraryStore.getState().cleanupMissingTracks,
    openPlaylist: useLibraryStore.getState().openPlaylist,
    scanDeviceLibrary: useLibraryStore.getState().scanDeviceLibrary,
    importLocalFiles: useLibraryStore.getState().importLocalFiles,
    requestPermissionAndScan: useLibraryStore.getState().requestPermissionAndScan,
    clearHistory: useLibraryStore.getState().clearHistory,
    clearMessages: useLibraryStore.getState().clearMessages,
  };

  const initialPlaybackActions = {
    playTrack: usePlaybackStore.getState().playTrack,
    playNextInQueue: usePlaybackStore.getState().playNextInQueue,
    addToQueue: usePlaybackStore.getState().addToQueue,
    clearQueue: usePlaybackStore.getState().clearQueue,
  };

  const mockUpdateTrackInfo = jest.fn(async () => TRACK_IMPORTED);
  const mockDeleteTracks = jest.fn(async () => 1);
  const mockSetFavoritesBatch = jest.fn(async () => {});
  const mockVerifyLocalTracks = jest.fn(() => [] as readonly string[]);
  const mockCleanupMissingTracks = jest.fn(async () => 1);
  const mockOpenPlaylist = jest.fn(async () => {});
  const mockPlayTrack = jest.fn(async () => {});
  const mockPlayNextInQueue = jest.fn(async () => {});
  const mockAddToQueue = jest.fn(async () => {});
  const mockClearQueue = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    useAppShellStore.setState({
      libraryFilter: 'tracks',
      librarySourceFilter: 'all',
      librarySortOrder: 'title_asc',
      selectedArtist: null,
      selectedAlbum: null,
    });
    useLibraryStore.setState({
      ...initialLibraryActions,
      tracks: [TRACK_DEVICE, TRACK_IMPORTED, TRACK_REMOTE],
      artists: ARTISTS,
      albums: ALBUMS,
      recentTracks: [TRACK_DEVICE],
      playHistory: [],
      favoriteTrackIds: [TRACK_DEVICE.id],
      favoriteTracks: [TRACK_DEVICE],
      playlists: PLAYLISTS,
      activePlaylistId: null,
      activePlaylistTracks: [],
      missingTrackIds: [],
      permissionState: 'granted',
      isInitializing: false,
      isScanning: false,
      isImporting: false,
      initialized: true,
      statusMessage: null,
      errorMessage: null,
      updateTrackInfo: mockUpdateTrackInfo,
      deleteTracks: mockDeleteTracks,
      setFavoritesBatch: mockSetFavoritesBatch,
      verifyLocalTracks: mockVerifyLocalTracks,
      cleanupMissingTracks: mockCleanupMissingTracks,
      openPlaylist: mockOpenPlaylist,
    });
    usePlaybackStore.setState({
      ...initialPlaybackActions,
      originalQueue: [TRACK_DEVICE, TRACK_IMPORTED],
      queue: [TRACK_DEVICE, TRACK_IMPORTED],
      currentIndex: 0,
      currentTrack: TRACK_DEVICE,
      isPlaying: true,
      isLoaded: true,
      isResolvingStream: false,
      positionMs: 30_000,
      durationMs: 180_000,
      isShuffleEnabled: false,
      repeatMode: 'off',
      errorMessage: null,
      playTrack: mockPlayTrack,
      playNextInQueue: mockPlayNextInQueue,
      addToQueue: mockAddToQueue,
      clearQueue: mockClearQueue,
    });
  });

  it('prevents ScrollView from stealing SeekBar gestures and clamps scrubbed positions', async () => {
    const onSeek = jest.fn();
    await render(<SeekBar positionMs={60_000} durationMs={180_000} onSeek={onSeek} />);

    const slider = screen.getByLabelText(STRINGS.accessibility.seekBar);
    expect(slider.props.onResponderTerminationRequest()).toBe(false);

    await fireEvent(slider, 'layout', {
      nativeEvent: { layout: { width: 200, height: 32, x: 0, y: 0 } },
    });
    await fireEvent(slider, 'responderGrant', { nativeEvent: { locationX: 250 } });
    await fireEvent(slider, 'responderRelease', { nativeEvent: { locationX: 250 } });
    expect(onSeek).toHaveBeenCalledWith(180_000);

    await fireEvent(slider, 'responderGrant', { nativeEvent: { locationX: 100 } });
    await fireEvent(slider, 'responderRelease', { nativeEvent: { locationX: 100 } });
    expect(onSeek).toHaveBeenLastCalledWith(90_000);
  });

  it('edits track metadata and confirms app-owned file deletion in TrackManagementModal', async () => {
    const onClose = jest.fn();
    const onAddToPlaylist = jest.fn();

    await render(
      <TrackManagementModal
        visible
        track={TRACK_IMPORTED}
        isFavorite={false}
        onClose={onClose}
        onAddToPlaylist={onAddToPlaylist}
      />,
    );

    expect(screen.getByText(STRINGS.trackManagement.sourceImportedApp)).toBeTruthy();

    // Enter edit mode, verify blank title validation, then save updated fields
    await fireEvent.press(screen.getByLabelText(STRINGS.trackManagement.editMetadataAction));
    await fireEvent.changeText(
      screen.getByLabelText(STRINGS.trackManagement.editTitleLabel),
      '   ',
    );
    await fireEvent.press(screen.getByText(STRINGS.trackManagement.saveMetadataButton));
    expect(screen.getByText(STRINGS.trackManagement.emptyTitleError)).toBeTruthy();
    expect(mockUpdateTrackInfo).not.toHaveBeenCalled();

    await fireEvent.changeText(
      screen.getByLabelText(STRINGS.trackManagement.editTitleLabel),
      'Sabah Düzenlendi',
    );
    await fireEvent.changeText(
      screen.getByLabelText(STRINGS.trackManagement.editArtistLabel),
      'Yeni',
    );
    await fireEvent.changeText(screen.getByLabelText(STRINGS.trackManagement.editAlbumLabel), '');
    await fireEvent.press(screen.getByText(STRINGS.trackManagement.saveMetadataButton));

    expect(mockUpdateTrackInfo).toHaveBeenCalledWith(TRACK_IMPORTED.id, {
      title: 'Sabah Düzenlendi',
      artist: 'Yeni',
      album: null,
    });

    // Return to menu and open delete confirmation with app-file checkbox pre-checked
    await fireEvent.press(screen.getByText(STRINGS.trackManagement.cancelEditButton));
    await fireEvent.press(screen.getByLabelText(STRINGS.trackManagement.deleteFromLibraryAction));
    const appFileToggle = screen.getByText(STRINGS.trackManagement.deleteAppFileToggle);
    expect(appFileToggle).toBeTruthy();

    await fireEvent.press(screen.getByText(STRINGS.trackManagement.confirmDeleteButton));
    expect(mockDeleteTracks).toHaveBeenCalledWith([TRACK_IMPORTED.id], {
      deleteAppFiles: true,
    });

    // Navigate directly to Artist / Album from TrackManagementModal
    await fireEvent.press(screen.getByText(STRINGS.trackManagement.cancelEditButton));
    await fireEvent.press(screen.getByLabelText(STRINGS.trackManagement.goToArtistAction));
    expect(useAppShellStore.getState().libraryFilter).toBe('artists');
    expect(useAppShellStore.getState().selectedArtist).toBe('Ayşe');
    expect(mockNavigate).toHaveBeenCalledWith('MainTabs', { screen: 'Library' });
  });

  it('supports in-library search, source filtering, missing file cleanup, and batch operations', async () => {
    await render(<LibraryScreen />);

    // In-library search filter + clear
    const searchInput = screen.getByLabelText(STRINGS.library.searchPlaceholder);
    await fireEvent.changeText(searchInput, 'Akustik');
    expect(screen.getByText('Akustik Akış')).toBeTruthy();
    expect(screen.queryByText('Yıldızların Altında')).toBeNull();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.clearSearchButton));
    expect(screen.getByText('Yıldızların Altında')).toBeTruthy();

    // Source filter chip for saved remote streams
    await fireEvent.press(
      screen.getByLabelText(
        STRINGS.accessibility.librarySourceFilterTab(STRINGS.library.sourceFilters.remote),
      ),
    );
    expect(screen.getByText('Akustik Akış')).toBeTruthy();
    expect(screen.getByText(STRINGS.library.sourceBadges.remoteSaved)).toBeTruthy();
    expect(screen.queryByText('Sabah Rüzgarı')).toBeNull();

    // Switch back to all and verify files + missing cleanup button
    await fireEvent.press(
      screen.getByLabelText(
        STRINGS.accessibility.librarySourceFilterTab(STRINGS.library.sourceFilters.all),
      ),
    );
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.verifyLocalFilesButton));
    expect(mockVerifyLocalTracks).toHaveBeenCalledTimes(1);

    await act(async () => {
      useLibraryStore.setState({ missingTrackIds: [TRACK_IMPORTED.id] });
    });
    await fireEvent.press(screen.getByText(STRINGS.library.cleanupMissingButton(1)));
    expect(mockCleanupMissingTracks).toHaveBeenCalledTimes(1);

    // Batch selection mode -> select all -> favorite + batch delete modal
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.toggleBatchSelectButton));
    await fireEvent.press(screen.getByText(STRINGS.library.batchSelectAllButton));
    expect(screen.getByText(STRINGS.library.batchSelectedCount(3))).toBeTruthy();

    await fireEvent.press(screen.getByText(STRINGS.library.batchFavoriteButton));
    expect(mockSetFavoritesBatch).toHaveBeenCalledWith(
      expect.arrayContaining([TRACK_DEVICE.id, TRACK_IMPORTED.id, TRACK_REMOTE.id]),
      true,
    );

    await fireEvent.press(screen.getByText(STRINGS.library.batchDeleteButton));
    expect(screen.getByText(STRINGS.library.batchDeleteTitle)).toBeTruthy();
    await fireEvent.press(screen.getByText(STRINGS.trackManagement.confirmDeleteButton));
    expect(mockDeleteTracks).toHaveBeenCalledWith(
      expect.arrayContaining([TRACK_DEVICE.id, TRACK_IMPORTED.id, TRACK_REMOTE.id]),
      { deleteAppFiles: true },
    );
  });

  it('displays local/remote breakdown and navigates to selected playlist from HomeScreen', async () => {
    await render(<HomeScreen />);

    expect(screen.getByText(STRINGS.home.statTracksLabel)).toBeTruthy();
    expect(screen.getByText(STRINGS.home.statLocalLabel)).toBeTruthy();
    expect(screen.getByText(STRINGS.home.statPlaylistsLabel)).toBeTruthy();
    expect(screen.getByText(STRINGS.home.offlineReadySummary(2, 1))).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Yolculuk'));
    expect(mockOpenPlaylist).toHaveBeenCalledWith('pl_1');
    expect(mockNavigate).toHaveBeenCalledWith('Playlists');
  });

  it('clears the playback queue from the PlayerScreen queue view', async () => {
    await render(<PlayerScreen />);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.toggleQueueView));
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.clearQueueButton));

    expect(mockClearQueue).toHaveBeenCalledTimes(1);
  });

  it('supports artist/album play & shuffle, batch play & unfavorite, duplicate cleanup, and artist navigation', async () => {
    const duplicateTrack: Track = {
      ...TRACK_DEVICE,
      id: 'trk_dup_4',
      title: 'Yıldızların Altında!',
      localUri: 'file:///storage/emulated/0/Music/yildiz_copy.mp3',
    };
    const mockPlayShuffled = jest.fn(async () => {});
    useLibraryStore.setState({
      tracks: [TRACK_DEVICE, duplicateTrack, TRACK_IMPORTED, TRACK_REMOTE],
      favoriteTrackIds: [TRACK_DEVICE.id],
    });
    usePlaybackStore.setState({
      playShuffled: mockPlayShuffled,
    });

    await render(<LibraryScreen />);

    // Open Duplicate Finder modal and clean extra duplicate copy
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.findDuplicatesButton));
    expect(await screen.findByText(STRINGS.library.duplicatesModalTitle)).toBeTruthy();
    await fireEvent.press(screen.getByText(STRINGS.library.duplicatesCleanAllButton(1)));
    expect(mockDeleteTracks).toHaveBeenCalledWith(['trk_dup_4'], { deleteAppFiles: false });

    // Batch selection -> Play Selected & Unfavorite
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.toggleBatchSelectButton));
    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.selectTrackButton(TRACK_DEVICE.title)),
    );
    await fireEvent.press(screen.getByText(STRINGS.library.batchUnfavoriteButton));
    expect(mockSetFavoritesBatch).toHaveBeenCalledWith([TRACK_DEVICE.id], false);
    await fireEvent.press(screen.getByText(STRINGS.library.batchPlaySelectedButton));
    expect(mockPlayTrack).toHaveBeenCalledWith(TRACK_DEVICE, [TRACK_DEVICE]);

    // Artist drill-down -> Play All & Shuffle Group
    await fireEvent.press(
      screen.getByLabelText(
        STRINGS.accessibility.libraryFilterTab(STRINGS.library.filters.artists),
      ),
    );
    await fireEvent.press(screen.getByText('Deniz'));
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.playGroupAllButton));
    expect(mockPlayTrack).toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.shuffleGroupButton));
    expect(mockPlayShuffled).toHaveBeenCalled();
  });
});
