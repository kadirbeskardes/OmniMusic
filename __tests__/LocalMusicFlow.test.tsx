import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { App } from '@/app/App';
import { STRINGS } from '@/constants/strings';
import { useAppShellStore } from '@/store/useAppShellStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { useUpdaterStore } from '@/store/useUpdaterStore';

const MOCK_TRACK_ROWS = [
  {
    id: 'trk_1',
    provider_id: 'local_file',
    provider_content_id: 'one.mp3',
    title: 'Midnight Echo',
    artist: 'Baris Manco',
    album: 'Dönence',
    duration_ms: 195_000,
    artwork_uri: null,
    local_uri: 'file:///mock-docs/one.mp3',
    playback_mode: 'local_file',
    created_at: '2026-11-28T10:00:00Z',
    updated_at: '2026-11-28T10:00:00Z',
  },
  {
    id: 'trk_2',
    provider_id: 'local_mediastore',
    provider_content_id: 'content://audio/2',
    title: 'Solar Wind',
    artist: null,
    album: null,
    duration_ms: 120_000,
    artwork_uri: null,
    local_uri: 'content://audio/2',
    playback_mode: 'local_file',
    created_at: '2026-11-28T10:05:00Z',
    updated_at: '2026-11-28T10:05:00Z',
  },
];

const mockPlaylist = {
  loop: 'none',
  play: jest.fn(),
  pause: jest.fn(),
  skipTo: jest.fn(),
  seekTo: jest.fn(async () => {}),
  add: jest.fn(),
  insert: jest.fn(),
  remove: jest.fn(),
  clear: jest.fn(),
  destroy: jest.fn(),
  setActiveForLockScreen: jest.fn(),
  updateLockScreenMetadata: jest.fn(),
  clearLockScreenControls: jest.fn(),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
};

jest.mock('expo-application', () => ({
  applicationId: 'com.omnimusic.app.dev',
  nativeApplicationVersion: '0.1.0',
  nativeBuildVersion: '1',
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: {
      version: '0.1.0',
    },
  },
}));

const flowFavorites: { track_id: string; created_at: string }[] = [];
const flowPlaylists: {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}[] = [];
const flowPlaylistTracks: { playlist_id: string; track_id: string; position: number }[] = [];
const flowHistory: {
  id: string;
  track_id: string;
  played_at: string;
  position_ms: number | null;
}[] = [];
const mockFlowSettings = new Map<string, string>();

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => ({
    execAsync: jest.fn(async () => {}),
    runAsync: jest.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.startsWith('INSERT INTO favorites')) {
        flowFavorites.push({ track_id: String(params[0]), created_at: String(params[1]) });
      } else if (sql.startsWith('DELETE FROM favorites WHERE track_id = ?')) {
        const idx = flowFavorites.findIndex((item) => item.track_id === params[0]);
        if (idx >= 0) flowFavorites.splice(idx, 1);
      } else if (sql.startsWith('INSERT INTO playlists')) {
        flowPlaylists.push({
          id: String(params[0]),
          name: String(params[1]),
          description: (params[2] as string | null) ?? null,
          created_at: String(params[3]),
          updated_at: String(params[4]),
        });
      } else if (sql.startsWith('UPDATE playlists') && sql.includes('SET name = ?')) {
        const target = flowPlaylists.find((p) => p.id === params[3]);
        if (target) {
          target.name = String(params[0]);
          target.description = (params[1] as string | null) ?? null;
          target.updated_at = String(params[2]);
        }
      } else if (sql.startsWith('UPDATE playlists SET updated_at = ?')) {
        const target = flowPlaylists.find((p) => p.id === params[1]);
        if (target) target.updated_at = String(params[0]);
      } else if (sql.startsWith('DELETE FROM playlists WHERE id = ?')) {
        const id = String(params[0]);
        for (let i = flowPlaylists.length - 1; i >= 0; i -= 1) {
          if (flowPlaylists[i]?.id === id) flowPlaylists.splice(i, 1);
        }
        for (let i = flowPlaylistTracks.length - 1; i >= 0; i -= 1) {
          if (flowPlaylistTracks[i]?.playlist_id === id) flowPlaylistTracks.splice(i, 1);
        }
      } else if (sql.startsWith('INSERT INTO playlist_tracks')) {
        flowPlaylistTracks.push({
          playlist_id: String(params[0]),
          track_id: String(params[1]),
          position: Number(params[2]),
        });
      } else if (
        sql.startsWith('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?')
      ) {
        const idx = flowPlaylistTracks.findIndex(
          (item) => item.playlist_id === params[0] && item.track_id === params[1],
        );
        if (idx >= 0) flowPlaylistTracks.splice(idx, 1);
      } else if (sql.startsWith('UPDATE playlist_tracks SET position = ?')) {
        const item = flowPlaylistTracks.find(
          (pt) => pt.playlist_id === params[1] && pt.track_id === params[2],
        );
        if (item) item.position = Number(params[0]);
      } else if (sql.startsWith('INSERT INTO play_history')) {
        flowHistory.push({
          id: String(params[0]),
          track_id: String(params[1]),
          played_at: String(params[2]),
          position_ms: (params[3] as number | null) ?? null,
        });
      } else if (sql.startsWith('DELETE FROM play_history')) {
        flowHistory.length = 0;
      } else if (sql.startsWith('INSERT INTO app_settings')) {
        mockFlowSettings.set(String(params[0]), String(params[1]));
      }
      return { lastInsertRowId: 1, changes: 1 };
    }),
    getFirstAsync: jest.fn(async (sql: string, params: unknown[] = []) => {
      if (sql === 'PRAGMA user_version') {
        return { user_version: 2 };
      }
      if (sql.includes('SELECT value FROM app_settings WHERE key = ?')) {
        const value = mockFlowSettings.get(String(params[0]));
        return value !== undefined ? { value } : null;
      }
      if (sql.includes('SELECT track_id FROM favorites WHERE track_id = ?')) {
        const found = flowFavorites.find((f) => f.track_id === params[0]);
        return found ? { track_id: found.track_id } : null;
      }
      if (sql.includes('SELECT track_id FROM playlist_tracks WHERE playlist_id = ?')) {
        const found = flowPlaylistTracks.find(
          (pt) => pt.playlist_id === params[0] && pt.track_id === params[1],
        );
        return found ? { track_id: found.track_id } : null;
      }
      if (sql.includes('SELECT MAX(position) AS max_pos FROM playlist_tracks')) {
        const matching = flowPlaylistTracks.filter((pt) => pt.playlist_id === params[0]);
        return {
          max_pos: matching.length > 0 ? Math.max(...matching.map((m) => m.position)) : null,
        };
      }
      return null;
    }),
    getAllAsync: jest.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('AS artist_name')) {
        return [
          { artist_name: 'Baris Manco', track_count: 1 },
          { artist_name: null, track_count: 1 },
        ];
      }
      if (sql.includes('AS album_title')) {
        return [
          { album_title: 'Dönence', artist_name: 'Baris Manco', track_count: 1 },
          { album_title: null, artist_name: null, track_count: 1 },
        ];
      }
      if (sql.startsWith('SELECT track_id FROM favorites')) {
        return [...flowFavorites]
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((f) => ({ track_id: f.track_id }));
      }
      if (sql.includes('INNER JOIN favorites f')) {
        return [...flowFavorites]
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((f) => MOCK_TRACK_ROWS.find((t) => t.id === f.track_id))
          .filter(Boolean);
      }
      if (sql.includes('FROM playlists p')) {
        return [...flowPlaylists]
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
          .map((p) => ({
            ...p,
            track_count: flowPlaylistTracks.filter((pt) => pt.playlist_id === p.id).length,
          }));
      }
      if (sql.includes('FROM playlist_tracks pt') && sql.includes('INNER JOIN tracks t')) {
        return flowPlaylistTracks
          .filter((pt) => pt.playlist_id === params[0])
          .sort((a, b) => a.position - b.position)
          .map((pt) => MOCK_TRACK_ROWS.find((t) => t.id === pt.track_id))
          .filter(Boolean);
      }
      if (sql.startsWith('SELECT track_id FROM playlist_tracks WHERE playlist_id = ?')) {
        return flowPlaylistTracks
          .filter((pt) => pt.playlist_id === params[0])
          .sort((a, b) => a.position - b.position)
          .map((pt) => ({ track_id: pt.track_id }));
      }
      if (sql.includes('FROM play_history h') && sql.includes('h.id AS history_id')) {
        return [...flowHistory]
          .sort((a, b) => b.played_at.localeCompare(a.played_at))
          .map((entry) => {
            const track = MOCK_TRACK_ROWS.find((t) => t.id === entry.track_id);
            return track
              ? {
                  ...track,
                  history_id: entry.id,
                  played_at: entry.played_at,
                  position_ms: entry.position_ms,
                }
              : null;
          })
          .filter(Boolean);
      }
      if (sql.includes('INNER JOIN') && sql.includes('play_history')) {
        const latestByTrack = new Map<string, string>();
        for (const entry of flowHistory) {
          const prev = latestByTrack.get(entry.track_id);
          if (!prev || entry.played_at > prev) {
            latestByTrack.set(entry.track_id, entry.played_at);
          }
        }
        return MOCK_TRACK_ROWS.filter((t) => latestByTrack.has(t.id)).sort((a, b) =>
          (latestByTrack.get(b.id) ?? '').localeCompare(latestByTrack.get(a.id) ?? ''),
        );
      }
      if (sql.startsWith('SELECT * FROM tracks')) {
        return MOCK_TRACK_ROWS;
      }
      return [];
    }),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => task()),
    closeAsync: jest.fn(async () => {}),
  })),
}));

jest.mock('expo-media-library', () => ({
  Asset: jest.fn(),
  AssetField: {
    MEDIA_TYPE: 'mediaType',
    MODIFICATION_TIME: 'modificationTime',
  },
  MediaType: {
    AUDIO: 'audio',
  },
  PermissionStatus: {
    GRANTED: 'granted',
    DENIED: 'denied',
    UNDETERMINED: 'undetermined',
  },
  Query: jest.fn(),
  getPermissionsAsync: jest.fn(async () => ({
    granted: true,
    status: 'granted',
    canAskAgain: true,
    expires: 'never',
  })),
  requestPermissionsAsync: jest.fn(),
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: null })),
}));

jest.mock('expo-file-system', () => ({
  Paths: {
    document: { uri: 'file:///mock-documents/' },
    cache: { uri: 'file:///mock-cache/' },
  },
  Directory: jest.fn(),
  File: jest.fn(),
  FileMode: { ReadOnly: 'r' },
}));

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(async () => {}),
  createAudioPlaylist: jest.fn(() => mockPlaylist),
}));

describe('OmniMusic local library, full player, and playlist flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    flowFavorites.length = 0;
    flowPlaylists.length = 0;
    flowPlaylistTracks.length = 0;
    flowHistory.length = 0;
    mockFlowSettings.clear();

    useAppShellStore.setState({
      libraryFilter: 'tracks',
      librarySortOrder: 'title_asc',
      selectedArtist: null,
      selectedAlbum: null,
    });
    useLibraryStore.setState({
      tracks: [],
      artists: [],
      albums: [],
      recentTracks: [],
      playHistory: [],
      favoriteTrackIds: [],
      favoriteTracks: [],
      playlists: [],
      activePlaylistId: null,
      activePlaylistTracks: [],
      permissionState: 'unknown',
      isInitializing: false,
      isScanning: false,
      isImporting: false,
      initialized: false,
      statusMessage: null,
      errorMessage: null,
    });
    usePlaybackStore.getState().disposePlayback();
    usePlaybackStore.setState({
      originalQueue: [],
      queue: [],
      currentIndex: -1,
      currentTrack: null,
      isPlaying: false,
      isLoaded: false,
      positionMs: 0,
      durationMs: 0,
      isShuffleEnabled: false,
      repeatMode: 'off',
      errorMessage: null,
    });
    useUpdaterStore.setState({
      status: 'idle',
      lastCheckedAt: null,
      availableManifest: null,
      isMandatory: false,
      progress: null,
      stagedApk: null,
      requiresInstallPermission: false,
      errorCode: null,
      errorMessage: null,
      isModalVisible: false,
    });
  });

  it('supports search, artist drill-down, full player controls, queue management, and error dismiss', async () => {
    await render(<App />);

    expect(await screen.findByText(STRINGS.home.librarySummaryStats(2, 2, 2))).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.searchAddTab));
    const searchInput = screen.getByLabelText(STRINGS.accessibility.searchInput);
    await fireEvent.changeText(searchInput, 'baris');
    expect(screen.getByText(STRINGS.searchAdd.searchResultsCount(1))).toBeTruthy();
    expect(screen.getByText('Midnight Echo')).toBeTruthy();
    expect(screen.queryByText('Solar Wind')).toBeNull();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.clearSearchButton));
    expect(screen.queryByText(STRINGS.searchAdd.searchResultsCount(1))).toBeNull();

    // Test Phase 5 URL resolver for direct authorized HTTPS stream and unsupported URL
    const sourceUrlInput = screen.getByLabelText(STRINGS.accessibility.sourceUrlInput);
    await fireEvent.changeText(
      sourceUrlInput,
      'https://cdn.example.org/tracks/Demo%20Artist%20-%20Live%20Mix.mp3',
    );
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.resolveSourceUrlButton));
    expect(await screen.findByText(STRINGS.providers.modeBadges.authorized_stream)).toBeTruthy();
    expect(screen.getByText('Live Mix')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.clearSourceUrlButton));

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.libraryTab));
    const artistsFilterLabel = STRINGS.accessibility.libraryFilterTab(
      STRINGS.library.filters.artists,
    );
    await fireEvent.press(screen.getByLabelText(artistsFilterLabel));
    await fireEvent.press(screen.getByText('Baris Manco'));

    expect(screen.getByText('Midnight Echo')).toBeTruthy();
    expect(screen.queryByText('Solar Wind')).toBeNull();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.backToGroupList));
    expect(screen.getByText(STRINGS.common.unknownArtist)).toBeTruthy();

    const tracksFilterLabel = STRINGS.accessibility.libraryFilterTab(
      STRINGS.library.filters.tracks,
    );
    await fireEvent.press(screen.getByLabelText(tracksFilterLabel));
    const trackRow = screen.getByLabelText(
      STRINGS.accessibility.trackRow('Midnight Echo', 'Baris Manco'),
    );
    await fireEvent.press(trackRow);

    await screen.findByLabelText(STRINGS.accessibility.playPauseButton(true));
    expect(mockPlaylist.play).toHaveBeenCalled();
    expect(mockPlaylist.setActiveForLockScreen).toHaveBeenCalled();

    // Open full player modal from MiniPlayerBar
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.openFullPlayer));
    expect(await screen.findByText(STRINGS.player.nowPlayingTitle)).toBeTruthy();
    expect(screen.getByText('Dönence')).toBeTruthy();

    // Test shuffle & repeat controls
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.shuffleButton(false)));
    expect(usePlaybackStore.getState().isShuffleEnabled).toBe(true);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.repeatButton('off')));
    expect(usePlaybackStore.getState().repeatMode).toBe('all');
    expect(mockPlaylist.loop).toBe('all');

    // Seek via accessibility action on SeekBar
    const seekBar = screen.getByLabelText(STRINGS.accessibility.seekBar);
    await fireEvent(seekBar, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(mockPlaylist.seekTo).toHaveBeenCalledWith(10);

    // Open queue view and switch track from queue
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.toggleQueueView));
    expect(await screen.findByText(STRINGS.player.queueTitle)).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.playQueueTrack('Solar Wind')),
    );
    expect(mockPlaylist.skipTo).toHaveBeenCalledWith(1);

    // Close full player back to tabs
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.closeFullPlayer));

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.playPauseButton(true)));
    expect(mockPlaylist.pause).toHaveBeenCalled();

    // Add to queue button on TrackRow
    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.addToQueueButton('Solar Wind')),
    );
    expect(mockPlaylist.add).toHaveBeenCalled();

    await act(async () => {
      usePlaybackStore.setState({ errorMessage: STRINGS.player.playbackFailed });
    });
    const errorText = await screen.findByText(STRINGS.player.playbackFailed);
    expect(errorText).toBeTruthy();

    const dismissButton = screen.getByLabelText(STRINGS.accessibility.dismissError);
    await fireEvent.press(dismissButton);
    expect(screen.queryByText(STRINGS.player.playbackFailed)).toBeNull();
  });

  it('supports Phase 3 favorites, sort modes, playlists CRUD/reorder, and history clearing', async () => {
    await render(<App />);
    expect(await screen.findByText(STRINGS.home.librarySummaryStats(2, 2, 2))).toBeTruthy();

    // Open Library tab and switch sort order
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.libraryTab));
    await fireEvent.press(
      screen.getByLabelText(
        STRINGS.accessibility.sortOrderOption(STRINGS.library.sortOptions.duration_desc),
      ),
    );
    expect(useAppShellStore.getState().librarySortOrder).toBe('duration_desc');

    // Favorite Midnight Echo and verify in Favorites tab
    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.toggleFavoriteButton('Midnight Echo', false)),
    );
    await screen.findByLabelText(STRINGS.accessibility.toggleFavoriteButton('Midnight Echo', true));

    await fireEvent.press(
      screen.getByLabelText(
        STRINGS.accessibility.libraryFilterTab(STRINGS.library.filters.favorites),
      ),
    );
    expect(screen.getByText('Midnight Echo')).toBeTruthy();
    expect(screen.queryByText('Solar Wind')).toBeNull();

    // Play favorite track twice so play_history contains multiple entries for the same track
    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.trackRow('Midnight Echo', 'Baris Manco')),
    );
    await screen.findByLabelText(STRINGS.accessibility.playPauseButton(true));
    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.trackRow('Midnight Echo', 'Baris Manco')),
    );

    // Verify Home tab deduplicates repeated history entries, shows favorites, and clears history
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.homeTab));
    expect(await screen.findByLabelText(STRINGS.accessibility.clearHistoryButton)).toBeTruthy();
    expect(
      screen.getAllByLabelText(STRINGS.accessibility.trackRow('Midnight Echo', 'Baris Manco')),
    ).toHaveLength(2);
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.clearHistoryButton));
    expect(await screen.findByText(STRINGS.home.historyClearedMessage)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.dismissBanner));
    expect(screen.queryByText(STRINGS.home.historyClearedMessage)).toBeNull();

    // Switch to Playlists tab and create, populate, reorder, rename, play all, and delete a playlist
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.playlistsTab));
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.createPlaylistButton));
    await fireEvent.changeText(
      screen.getByLabelText(STRINGS.playlists.namePlaceholder),
      'Test Listesi',
    );
    await fireEvent.press(screen.getByText(STRINGS.playlists.createButton));

    const playlistCard = await screen.findByLabelText('Test Listesi');
    await fireEvent.press(playlistCard);
    expect(await screen.findByText(STRINGS.playlists.emptyTracksTitle)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.addTracksToPlaylistButton));
    await fireEvent.press(
      await screen.findByLabelText(STRINGS.accessibility.trackRow('Midnight Echo', 'Baris Manco')),
    );
    await fireEvent.press(
      screen.getByLabelText(
        STRINGS.accessibility.trackRow('Solar Wind', STRINGS.common.unknownArtist),
      ),
    );
    await fireEvent.press(screen.getByLabelText(STRINGS.playlists.closeButton));

    expect(
      await screen.findByLabelText(STRINGS.accessibility.movePlaylistTrackUp('Solar Wind')),
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.movePlaylistTrackUp('Solar Wind')),
    );

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.renamePlaylistButton));
    await fireEvent.changeText(
      screen.getByLabelText(STRINGS.playlists.namePlaceholder),
      'Güncel Liste',
    );
    await fireEvent.press(screen.getByText(STRINGS.playlists.saveButton));
    expect(await screen.findByText(STRINGS.playlists.playlistRenamed('Güncel Liste'))).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.playAllPlaylistButton));
    expect(mockPlaylist.play).toHaveBeenCalled();

    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.removeTrackFromPlaylistButton('Midnight Echo')),
    );
    expect(
      screen.queryByLabelText(STRINGS.accessibility.removeTrackFromPlaylistButton('Midnight Echo')),
    ).toBeNull();

    // Cancel playlist delete confirmation first, then confirm deletion
    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.deletePlaylistButton('Güncel Liste')),
    );
    expect(await screen.findByText(STRINGS.playlists.deleteConfirmTitle)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.cancelDeletePlaylistButton));
    expect(screen.queryByText(STRINGS.playlists.deleteConfirmTitle)).toBeNull();

    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.deletePlaylistButton('Güncel Liste')),
    );
    await fireEvent.press(
      await screen.findByLabelText(STRINGS.accessibility.confirmDeletePlaylistButton),
    );
    expect(await screen.findByText(STRINGS.playlists.playlistDeleted)).toBeTruthy();
  });
});
