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

const mockPlayer = {
  play: jest.fn(),
  pause: jest.fn(),
  replace: jest.fn(),
  seekTo: jest.fn(async () => {}),
  remove: jest.fn(),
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

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => ({
    execAsync: jest.fn(async () => {}),
    runAsync: jest.fn(async () => ({ lastInsertRowId: 1, changes: 1 })),
    getFirstAsync: jest.fn(async (sql: string) => {
      if (sql === 'PRAGMA user_version') {
        return { user_version: 1 };
      }
      return null;
    }),
    getAllAsync: jest.fn(async (sql: string) => {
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
      if (sql.includes('INNER JOIN')) {
        return [];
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
  createAudioPlayer: jest.fn(() => mockPlayer),
}));

describe('OmniMusic Phase 1 local library and playback flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAppShellStore.setState({
      libraryFilter: 'tracks',
      selectedArtist: null,
      selectedAlbum: null,
    });
    useLibraryStore.setState({
      tracks: [],
      artists: [],
      albums: [],
      recentTracks: [],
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
      queue: [],
      currentIndex: -1,
      currentTrack: null,
      isPlaying: false,
      isLoaded: false,
      positionMs: 0,
      durationMs: 0,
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

  it('supports search, artist drill-down, playback, and error dismiss', async () => {
    await render(<App />);

    expect(await screen.findByText(STRINGS.home.librarySummaryStats(2, 2, 2))).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.searchAddTab));
    const searchInput = screen.getByLabelText(STRINGS.accessibility.searchInput);
    await fireEvent.changeText(searchInput, 'baris');
    expect(screen.getByText('Midnight Echo')).toBeTruthy();
    expect(screen.queryByText('Solar Wind')).toBeNull();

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

    const pauseButton = await screen.findByLabelText(STRINGS.accessibility.playPauseButton(true));
    expect(mockPlayer.play).toHaveBeenCalled();

    const nextButton = screen.getByLabelText(STRINGS.accessibility.nextTrackButton);
    await fireEvent.press(nextButton);
    expect(mockPlayer.replace).toHaveBeenCalledWith({ uri: 'content://audio/2' });

    await fireEvent.press(pauseButton);
    expect(mockPlayer.pause).toHaveBeenCalled();

    await act(async () => {
      usePlaybackStore.setState({ errorMessage: STRINGS.player.playbackFailed });
    });
    const errorText = await screen.findByText(STRINGS.player.playbackFailed);
    expect(errorText).toBeTruthy();

    const dismissButton = screen.getByLabelText(STRINGS.accessibility.dismissError);
    await fireEvent.press(dismissButton);
    expect(screen.queryByText(STRINGS.player.playbackFailed)).toBeNull();
  });
});
