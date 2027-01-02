import { STRINGS } from '@/constants/strings';
import { runWithDatabase } from '@/database/client';
import { DatabaseMigrationError } from '@/database/migrations';
import {
  addTrackToPlaylist as addTrackToPlaylistRow,
  createPlaylist as createPlaylistRow,
  deletePlaylist as deletePlaylistRow,
  getAllPlaylists,
  getPlaylistTracks,
  moveTrackInPlaylist as moveTrackInPlaylistRow,
  removeTrackFromPlaylist as removeTrackFromPlaylistRow,
  updatePlaylistMetadata,
} from '@/database/playlistRepository';
import { getSetting, setSetting } from '@/database/settingsRepository';
import {
  clearPlayHistory as clearPlayHistoryRows,
  deleteTracksByIds,
  getAlbumsSummary,
  getAllTracks,
  getArtistsSummary,
  getFavoriteTrackIds,
  getFavoriteTracks,
  getPlayHistoryItems,
  getRecentTracks,
  toggleFavoriteTrack,
  updateTrackMetadata,
  upsertTracks,
} from '@/database/trackRepository';
import {
  findMissingAppLocalTrackIds,
  pickAndStageLocalAudioFiles,
  removeAppOwnedLocalFile,
} from '@/services/documentImportService';
import {
  checkAudioMediaPermission,
  requestAudioMediaPermission,
  scanLocalMediaStoreAudio,
} from '@/services/mediaLibraryService';
import { notifyPlaybackTracksRemoved, notifyPlaybackTrackUpdated } from '@/store/trackSyncBridge';
import { LIBRARY_SORT_ORDER_KEY, useAppShellStore } from '@/store/useAppShellStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import type { PlaylistSummary, Track } from '@/types/music';

jest.mock('@/database/client', () => ({
  runWithDatabase: jest.fn(async (task: (db: unknown) => Promise<unknown>) => task({})),
}));

jest.mock('@/database/settingsRepository', () => ({
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
}));

jest.mock('@/database/trackRepository', () => ({
  getAllTracks: jest.fn(async () => []),
  getArtistsSummary: jest.fn(async () => []),
  getAlbumsSummary: jest.fn(async () => []),
  getRecentTracks: jest.fn(async () => []),
  getFavoriteTrackIds: jest.fn(async () => []),
  getFavoriteTracks: jest.fn(async () => []),
  getPlayHistoryItems: jest.fn(async () => []),
  getMostPlayedTracks: jest.fn(async () => []),
  getListeningStats: jest.fn(async () => ({ totalPlays: 0, uniqueTracksPlayed: 0 })),
  toggleFavoriteTrack: jest.fn(async () => true),
  clearPlayHistory: jest.fn(async () => {}),
  updateTrackMetadata: jest.fn(async () => null),
  deleteTracksByIds: jest.fn(async () => 0),
  upsertTracks: jest.fn(async () => []),
}));

jest.mock('@/database/playlistRepository', () => ({
  getAllPlaylists: jest.fn(async () => []),
  getPlaylistTracks: jest.fn(async () => []),
  createPlaylist: jest.fn(async () => ({
    id: 'pl_1',
    name: 'Favorilerim',
    description: null,
    trackCount: 0,
    createdAt: '2026-11-29T00:00:00Z',
    updatedAt: '2026-11-29T00:00:00Z',
  })),
  updatePlaylistMetadata: jest.fn(async () => {}),
  deletePlaylist: jest.fn(async () => {}),
  duplicatePlaylist: jest.fn(async () => null),
  addTrackToPlaylist: jest.fn(async () => true),
  removeTrackFromPlaylist: jest.fn(async () => {}),
  moveTrackInPlaylist: jest.fn(async () => {}),
}));

jest.mock('@/services/mediaLibraryService', () => ({
  checkAudioMediaPermission: jest.fn(async () => 'unknown'),
  requestAudioMediaPermission: jest.fn(async () => 'denied'),
  scanLocalMediaStoreAudio: jest.fn(async () => []),
}));

jest.mock('@/services/backupService', () => ({
  BackupValidationError: class BackupValidationError extends Error {},
  exportLibraryBackupToDevice: jest.fn(async () => ({
    canceled: true,
    fileName: null,
    fileUri: null,
    trackCount: 0,
    playlistCount: 0,
    favoriteCount: 0,
  })),
  exportPlaylistAsM3u: jest.fn(async () => ({ canceled: true, fileName: null })),
  pickAndReadBackupJson: jest.fn(async () => ({ canceled: true, text: null })),
  restoreLibraryBackupIntoDatabase: jest.fn(async () => ({
    canceled: false,
    importedTracks: 0,
    restoredPlaylists: 0,
    restoredFavorites: 0,
    skippedItems: 0,
  })),
}));

jest.mock('@/services/documentImportService', () => ({
  pickAndStageLocalAudioFiles: jest.fn(async () => ({
    canceled: true,
    tracks: [],
    skippedCount: 0,
  })),
  findMissingAppLocalTrackIds: jest.fn(() => []),
  removeAppOwnedLocalFile: jest.fn(),
}));

jest.mock('@/store/trackSyncBridge', () => ({
  notifyPlaybackTrackUpdated: jest.fn(),
  notifyPlaybackTracksRemoved: jest.fn(async () => {}),
}));

const SAMPLE_TRACK: Track = {
  id: 'trk_1',
  providerId: 'local_file',
  providerContentId: 'song.mp3',
  title: 'Song One',
  artist: 'Artist One',
  album: 'Album One',
  durationMs: 120_000,
  artworkUri: null,
  localUri: 'file:///docs/song.mp3',
  playbackMode: 'local_file',
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:00:00Z',
};

describe('useLibraryStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
      missingTrackIds: [],
      permissionState: 'unknown',
      isInitializing: false,
      isScanning: false,
      isImporting: false,
      initialized: false,
      statusMessage: null,
      errorMessage: null,
    });
  });

  it('initializes library snapshot and maps schema migration errors', async () => {
    (getAllTracks as jest.Mock).mockResolvedValueOnce([SAMPLE_TRACK]);
    (getArtistsSummary as jest.Mock).mockResolvedValueOnce([{ name: 'Artist One', trackCount: 1 }]);
    (getAlbumsSummary as jest.Mock).mockResolvedValueOnce([
      { title: 'Album One', artist: 'Artist One', trackCount: 1 },
    ]);
    (getRecentTracks as jest.Mock).mockResolvedValueOnce([SAMPLE_TRACK]);
    (checkAudioMediaPermission as jest.Mock).mockResolvedValueOnce('granted');

    await useLibraryStore.getState().initializeLibrary();

    expect(useLibraryStore.getState()).toMatchObject({
      tracks: [SAMPLE_TRACK],
      permissionState: 'granted',
      initialized: true,
      isInitializing: false,
      errorMessage: null,
    });

    (runWithDatabase as jest.Mock).mockRejectedValueOnce(
      new DatabaseMigrationError('UNSUPPORTED_SCHEMA_VERSION', 'Too new', 3, 1),
    );
    await useLibraryStore.getState().initializeLibrary();
    expect(useLibraryStore.getState().errorMessage).toBe(STRINGS.errors.databaseUnsupportedVersion);
  });

  it('scans MediaStore only when audio permission is granted', async () => {
    (checkAudioMediaPermission as jest.Mock).mockResolvedValueOnce('unknown');
    (requestAudioMediaPermission as jest.Mock).mockResolvedValueOnce('denied');

    const deniedResult = await useLibraryStore.getState().scanDeviceLibrary();
    expect(deniedResult).toBeNull();
    expect(scanLocalMediaStoreAudio).not.toHaveBeenCalled();

    (checkAudioMediaPermission as jest.Mock).mockResolvedValueOnce('granted');
    (scanLocalMediaStoreAudio as jest.Mock).mockResolvedValueOnce([
      {
        providerId: 'local_mediastore',
        providerContentId: 'c1',
        title: 'Scanned',
        artist: null,
        album: null,
        durationMs: 90_000,
        artworkUri: null,
        localUri: 'content://1',
        playbackMode: 'local_file',
      },
    ]);
    (upsertTracks as jest.Mock).mockResolvedValueOnce([SAMPLE_TRACK]);
    (getAllTracks as jest.Mock).mockResolvedValueOnce([SAMPLE_TRACK]);

    const scanResult = await useLibraryStore.getState().scanDeviceLibrary();

    expect(scanResult).toEqual({ scannedCount: 1, savedCount: 1 });
    expect(useLibraryStore.getState().statusMessage).toBe(STRINGS.searchAdd.scanSuccess(1));
  });

  it('imports local files and formats status or error messages', async () => {
    (pickAndStageLocalAudioFiles as jest.Mock).mockResolvedValueOnce({
      canceled: true,
      tracks: [],
      skippedCount: 0,
    });

    const canceled = await useLibraryStore.getState().importLocalFiles();
    expect(canceled).toEqual({
      importedCount: 0,
      skippedCount: 0,
      canceled: true,
      importedTracks: [],
    });

    (pickAndStageLocalAudioFiles as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      tracks: [
        {
          providerId: 'local_file',
          providerContentId: 'song.mp3',
          title: 'Song One',
          artist: 'Artist One',
          album: 'Album One',
          durationMs: null,
          artworkUri: null,
          localUri: 'file:///docs/song.mp3',
          playbackMode: 'local_file',
        },
      ],
      skippedCount: 1,
    });
    (upsertTracks as jest.Mock).mockResolvedValueOnce([SAMPLE_TRACK]);

    const imported = await useLibraryStore.getState().importLocalFiles();
    expect(imported?.importedCount).toBe(1);
    expect(imported?.skippedCount).toBe(1);
    expect(useLibraryStore.getState().statusMessage).toBe(STRINGS.searchAdd.importSuccess(1, 1));

    (pickAndStageLocalAudioFiles as jest.Mock).mockRejectedValueOnce(new Error('Disk error'));
    const failed = await useLibraryStore.getState().importLocalFiles();
    expect(failed).toBeNull();
    expect(useLibraryStore.getState().errorMessage).toBe(STRINGS.errors.documentImportFailed);
  });

  it('manages favorites, history clearing, and playlist CRUD actions', async () => {
    const mockPlaylist: PlaylistSummary = {
      id: 'pl_1',
      name: 'Yolculuk',
      description: 'Uzun yol',
      trackCount: 1,
      createdAt: '2026-11-29T00:00:00Z',
      updatedAt: '2026-11-29T00:00:00Z',
    };

    (toggleFavoriteTrack as jest.Mock).mockResolvedValueOnce(true);
    (getFavoriteTrackIds as jest.Mock).mockResolvedValueOnce([SAMPLE_TRACK.id]);
    (getFavoriteTracks as jest.Mock).mockResolvedValueOnce([SAMPLE_TRACK]);

    const toggled = await useLibraryStore.getState().toggleFavorite(SAMPLE_TRACK.id);
    expect(toggled).toBe(true);
    expect(useLibraryStore.getState().favoriteTrackIds).toEqual([SAMPLE_TRACK.id]);
    expect(useLibraryStore.getState().favoriteTracks).toEqual([SAMPLE_TRACK]);

    await useLibraryStore.getState().clearHistory();
    expect(clearPlayHistoryRows).toHaveBeenCalledTimes(1);
    expect(useLibraryStore.getState().statusMessage).toBe(STRINGS.home.historyClearedMessage);

    const invalidCreate = await useLibraryStore.getState().createPlaylist('   ');
    expect(invalidCreate).toBeNull();
    expect(useLibraryStore.getState().errorMessage).toBe(STRINGS.playlists.emptyNameError);

    (createPlaylistRow as jest.Mock).mockResolvedValueOnce(mockPlaylist);
    (getAllPlaylists as jest.Mock).mockResolvedValue([mockPlaylist]);
    const created = await useLibraryStore.getState().createPlaylist('Yolculuk', 'Uzun yol');
    expect(created).toEqual(mockPlaylist);
    expect(useLibraryStore.getState().playlists).toEqual([mockPlaylist]);

    (getPlaylistTracks as jest.Mock).mockResolvedValue([SAMPLE_TRACK]);
    await useLibraryStore.getState().openPlaylist(mockPlaylist.id);
    expect(useLibraryStore.getState().activePlaylistId).toBe(mockPlaylist.id);
    expect(useLibraryStore.getState().activePlaylistTracks).toEqual([SAMPLE_TRACK]);

    (addTrackToPlaylistRow as jest.Mock).mockResolvedValueOnce(true);
    const added = await useLibraryStore
      .getState()
      .addTrackToPlaylist(mockPlaylist.id, SAMPLE_TRACK.id);
    expect(added).toBe(true);
    expect(useLibraryStore.getState().statusMessage).toBe(
      STRINGS.playlists.addedToPlaylist(mockPlaylist.name),
    );

    await useLibraryStore.getState().renamePlaylist(mockPlaylist.id, 'Gece Listesi', null);
    expect(updatePlaylistMetadata).toHaveBeenCalledWith({}, mockPlaylist.id, 'Gece Listesi', null);
    expect(useLibraryStore.getState().statusMessage).toBe(
      STRINGS.playlists.playlistRenamed('Gece Listesi'),
    );

    await useLibraryStore.getState().movePlaylistTrack(mockPlaylist.id, 1, 0);
    expect(moveTrackInPlaylistRow).toHaveBeenCalledWith({}, mockPlaylist.id, 1, 0);

    await useLibraryStore.getState().removeTrackFromPlaylist(mockPlaylist.id, SAMPLE_TRACK.id);
    expect(removeTrackFromPlaylistRow).toHaveBeenCalledWith({}, mockPlaylist.id, SAMPLE_TRACK.id);

    (getPlayHistoryItems as jest.Mock).mockResolvedValue([]);
    (getAllPlaylists as jest.Mock).mockResolvedValue([]);
    await useLibraryStore.getState().deletePlaylist(mockPlaylist.id);
    expect(deletePlaylistRow).toHaveBeenCalledWith({}, mockPlaylist.id);
    expect(useLibraryStore.getState().activePlaylistId).toBeNull();
    expect(useLibraryStore.getState().statusMessage).toBe(STRINGS.playlists.playlistDeleted);

    useLibraryStore.getState().clearMessages();
    expect(useLibraryStore.getState().statusMessage).toBeNull();
    expect(useLibraryStore.getState().errorMessage).toBeNull();
  });

  it('ignores stale openPlaylist results when closed before resolution', async () => {
    let resolvePendingTracks!: (tracks: Track[]) => void;
    (getPlaylistTracks as jest.Mock).mockImplementationOnce(
      () =>
        new Promise<Track[]>((resolve) => {
          resolvePendingTracks = resolve;
        }),
    );

    const openPromise = useLibraryStore.getState().openPlaylist('pl_stale');
    useLibraryStore.getState().closePlaylist();
    resolvePendingTracks([SAMPLE_TRACK]);
    await openPromise;

    expect(useLibraryStore.getState().activePlaylistId).toBeNull();
    expect(useLibraryStore.getState().activePlaylistTracks).toEqual([]);
  });

  it('loads and persists library sort order via useAppShellStore without overwriting newer user changes', async () => {
    useAppShellStore.setState({
      libraryFilter: 'tracks',
      librarySortOrder: 'title_asc',
      selectedArtist: null,
      selectedAlbum: null,
    });

    (getSetting as jest.Mock).mockResolvedValueOnce('recent_added');
    await useAppShellStore.getState().loadLibrarySettings();
    expect(useAppShellStore.getState().librarySortOrder).toBe('recent_added');

    let resolveSlowRead!: (value: string | null) => void;
    (getSetting as jest.Mock).mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          resolveSlowRead = resolve;
        }),
    );
    const loadPromise = useAppShellStore.getState().loadLibrarySettings();
    useAppShellStore.getState().setLibrarySortOrder('duration_desc');
    resolveSlowRead('artist_asc');
    await loadPromise;

    expect(useAppShellStore.getState().librarySortOrder).toBe('duration_desc');
    expect(setSetting).toHaveBeenCalledWith({}, LIBRARY_SORT_ORDER_KEY, 'duration_desc');
  });

  it('supports batch favorites, metadata editing, deletion with optional app file cleanup, and missing file verification', async () => {
    const secondTrack: Track = {
      ...SAMPLE_TRACK,
      id: 'trk_2',
      title: 'Song Two',
      localUri: 'file:///app/imported/song2.mp3',
    };
    useLibraryStore.setState({
      tracks: [SAMPLE_TRACK, secondTrack],
      favoriteTrackIds: ['trk_1'],
      missingTrackIds: [],
    });

    (getAllTracks as jest.Mock).mockResolvedValue([SAMPLE_TRACK, secondTrack]);
    (getFavoriteTrackIds as jest.Mock).mockResolvedValue(['trk_1', 'trk_2']);
    await useLibraryStore.getState().setFavoritesBatch(['trk_1', 'trk_2'], true);
    expect(toggleFavoriteTrack).toHaveBeenCalledTimes(1);
    expect(toggleFavoriteTrack).toHaveBeenCalledWith({}, 'trk_2');
    expect(useLibraryStore.getState().statusMessage).toBe(STRINGS.library.batchFavoritedMessage(2));

    const rejected = await useLibraryStore.getState().updateTrackInfo('trk_1', {
      title: '   ',
      artist: null,
      album: null,
    });
    expect(rejected).toBeNull();
    expect(useLibraryStore.getState().errorMessage).toBe(STRINGS.trackManagement.emptyTitleError);

    const updatedTrack: Track = {
      ...SAMPLE_TRACK,
      title: 'Song One Edited',
      artist: 'Edited Artist',
    };
    (updateTrackMetadata as jest.Mock).mockResolvedValueOnce(updatedTrack);
    (getAllTracks as jest.Mock).mockResolvedValue([updatedTrack, secondTrack]);

    const result = await useLibraryStore.getState().updateTrackInfo('trk_1', {
      title: 'Song One Edited',
      artist: 'Edited Artist',
      album: 'Album One',
    });
    expect(result).toEqual(updatedTrack);
    expect(notifyPlaybackTrackUpdated).toHaveBeenCalledWith(updatedTrack);
    expect(useLibraryStore.getState().statusMessage).toBe(
      STRINGS.trackManagement.metadataSavedMessage,
    );

    (findMissingAppLocalTrackIds as jest.Mock).mockReturnValueOnce(['trk_2']);
    const missing = useLibraryStore.getState().verifyLocalTracks();
    expect(missing).toEqual(['trk_2']);
    expect(useLibraryStore.getState().missingTrackIds).toEqual(['trk_2']);
    expect(useLibraryStore.getState().statusMessage).toBe(
      STRINGS.library.missingTracksFoundMessage(1),
    );

    (findMissingAppLocalTrackIds as jest.Mock).mockReturnValueOnce(['trk_2']);
    (deleteTracksByIds as jest.Mock).mockResolvedValueOnce(1);
    (getAllTracks as jest.Mock).mockResolvedValue([updatedTrack]);
    const cleanedCount = await useLibraryStore.getState().cleanupMissingTracks();
    expect(cleanedCount).toBe(1);
    expect(deleteTracksByIds).toHaveBeenCalledWith({}, ['trk_2']);
    expect(removeAppOwnedLocalFile).not.toHaveBeenCalled();
    expect(notifyPlaybackTracksRemoved).toHaveBeenCalledWith(['trk_2']);
    expect(useLibraryStore.getState().missingTrackIds).toEqual([]);

    (deleteTracksByIds as jest.Mock).mockResolvedValueOnce(1);
    (getAllTracks as jest.Mock).mockResolvedValue([]);
    await useLibraryStore.getState().deleteTracks(['trk_1'], { deleteAppFiles: true });
    expect(removeAppOwnedLocalFile).toHaveBeenCalledWith('file:///docs/song.mp3');
    expect(useLibraryStore.getState().statusMessage).toBe(
      STRINGS.trackManagement.deletedTracksMessage(1),
    );
  });
});
