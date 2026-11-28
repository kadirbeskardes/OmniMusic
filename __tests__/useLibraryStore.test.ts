import { STRINGS } from '@/constants/strings';
import { runWithDatabase } from '@/database/client';
import { DatabaseMigrationError } from '@/database/migrations';
import {
  getAlbumsSummary,
  getAllTracks,
  getArtistsSummary,
  getRecentTracks,
  upsertTracks,
} from '@/database/trackRepository';
import { pickAndStageLocalAudioFiles } from '@/services/documentImportService';
import {
  checkAudioMediaPermission,
  requestAudioMediaPermission,
  scanLocalMediaStoreAudio,
} from '@/services/mediaLibraryService';
import { useLibraryStore } from '@/store/useLibraryStore';
import type { Track } from '@/types/music';

jest.mock('@/database/client', () => ({
  runWithDatabase: jest.fn(async (task: (db: unknown) => Promise<unknown>) => task({})),
}));

jest.mock('@/database/trackRepository', () => ({
  getAllTracks: jest.fn(async () => []),
  getArtistsSummary: jest.fn(async () => []),
  getAlbumsSummary: jest.fn(async () => []),
  getRecentTracks: jest.fn(async () => []),
  upsertTracks: jest.fn(async () => []),
}));

jest.mock('@/services/mediaLibraryService', () => ({
  checkAudioMediaPermission: jest.fn(async () => 'unknown'),
  requestAudioMediaPermission: jest.fn(async () => 'denied'),
  scanLocalMediaStoreAudio: jest.fn(async () => []),
}));

jest.mock('@/services/documentImportService', () => ({
  pickAndStageLocalAudioFiles: jest.fn(async () => ({
    canceled: true,
    tracks: [],
    skippedCount: 0,
  })),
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
    expect(useLibraryStore.getState().errorMessage).toBe(
      STRINGS.errors.databaseUnsupportedVersion,
    );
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
});
