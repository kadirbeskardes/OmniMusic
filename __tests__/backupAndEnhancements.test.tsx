import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { STRINGS } from '@/constants/strings';
import { migrateDatabase, type SqlBindValue, type SqlExecutor } from '@/database/migrations';
import {
  addTrackToPlaylist,
  createPlaylist,
  getAllPlaylists,
  getPlaylistTracks,
} from '@/database/playlistRepository';
import { getSetting, setSetting } from '@/database/settingsRepository';
import {
  getAllTracks,
  getFavoriteTrackIds,
  toggleFavoriteTrack,
  upsertTracks,
} from '@/database/trackRepository';
import { HomeScreen } from '@/features/home/HomeScreen';
import { PlaylistsScreen } from '@/features/playlists/PlaylistsScreen';
import { SearchAddScreen } from '@/features/search/SearchAddScreen';
import { SettingsScreen } from '@/features/settings/SettingsScreen';
import * as providerRegistry from '@/providers/providerRegistry';
import {
  BACKUP_SCHEMA_VERSION,
  BackupValidationError,
  buildLibraryBackupPayload,
  buildM3uPlaylistContent,
  MAX_BACKUP_JSON_BYTES,
  parseAndValidateLibraryBackup,
  restoreLibraryBackupIntoDatabase,
  serializeLibraryBackup,
} from '@/services/backupService';
import { useAppShellStore } from '@/store/useAppShellStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { useUpdaterStore } from '@/store/useUpdaterStore';
import type { PlaylistSummary, Track } from '@/types/music';

const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: jest.fn(),
  }),
}));

jest.mock('expo-application', () => ({
  applicationId: 'com.omnimusic.app.dev',
  nativeApplicationVersion: '0.1.0',
  nativeBuildVersion: '1',
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '0.1.0' } },
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: null })),
}));

jest.mock('expo-file-system', () => ({
  Paths: {
    document: { uri: 'file:///mock-docs/' },
    cache: { uri: 'file:///mock-cache/' },
  },
  Directory: jest.fn().mockImplementation(() => ({
    exists: true,
    create: jest.fn(),
    createFile: jest.fn(() => ({
      uri: 'file:///picked/export.json',
      write: jest.fn(async () => {}),
    })),
  })),
  File: jest.fn().mockImplementation((...parts: unknown[]) => ({
    uri: String(parts[0] ?? 'file:///mock-docs/file'),
    exists: true,
    create: jest.fn(),
    write: jest.fn(async () => {}),
    text: jest.fn(async () => ''),
  })),
  FileMode: { ReadOnly: 'r' },
}));

jest.mock('@/database/client', () => ({
  runWithDatabase: jest.fn(async (task: (db: unknown) => Promise<unknown>) => task({})),
}));

jest.mock('@/database/settingsRepository', () => {
  const actual = jest.requireActual('@/database/settingsRepository');
  return {
    ...actual,
    getSetting: jest.fn(async (...args: unknown[]) => {
      const [db] = args;
      if (db && typeof (db as { getFirstAsync?: unknown }).getFirstAsync === 'function') {
        return actual.getSetting(...args);
      }
      return null;
    }),
    setSetting: jest.fn(async (...args: unknown[]) => {
      const [db] = args;
      if (db && typeof (db as { runAsync?: unknown }).runAsync === 'function') {
        return actual.setSetting(...args);
      }
    }),
  };
});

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

function createNodeSqliteAdapter(nativeDb: DatabaseSync): SqlExecutor {
  const toParams = (params: SqlBindValue[]): SQLInputValue[] =>
    params.map((value) => {
      if (typeof value === 'boolean') return value ? 1 : 0;
      if (value instanceof ArrayBuffer) return new Uint8Array(value);
      return value;
    });

  return {
    async execAsync(source: string): Promise<void> {
      nativeDb.exec(source);
    },
    async runAsync(source: string, params: SqlBindValue[]) {
      const result = nativeDb.prepare(source).run(...toParams(params));
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    async getFirstAsync<T>(source: string, params: SqlBindValue[]): Promise<T | null> {
      return (nativeDb.prepare(source).get(...toParams(params)) as T | undefined) ?? null;
    },
    async getAllAsync<T>(source: string, params: SqlBindValue[]): Promise<T[]> {
      return nativeDb.prepare(source).all(...toParams(params)) as T[];
    },
    async withTransactionAsync(task: () => Promise<void>): Promise<void> {
      nativeDb.exec('BEGIN IMMEDIATE');
      try {
        await task();
        nativeDb.exec('COMMIT');
      } catch (error) {
        nativeDb.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

const LOCAL_TRACK: Track = {
  id: 'trk_home_1',
  providerId: 'local_file',
  providerContentId: 'song1.mp3',
  title: 'Deniz Yıldızı',
  artist: 'Sezen Aksu',
  album: 'Bahane',
  durationMs: 240_000,
  artworkUri: null,
  localUri: 'file:///docs/song1.mp3',
  playbackMode: 'local_file',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
};

const REMOTE_TRACK: Track = {
  id: 'trk_yt_2',
  providerId: 'youtube_official',
  providerContentId: 'dQw4w9WgXcQ',
  title: 'Akustik Performans',
  artist: 'Live Band',
  album: 'YouTube',
  durationMs: 180_000,
  artworkUri: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  localUri: null,
  streamUrl: 'https://ephemeral-signed.example.com/audio.m4a?token=secret123',
  expiresAt: '2026-12-01T16:00:00Z',
  playbackMode: 'extracted_stream',
  createdAt: '2026-12-02T10:00:00Z',
  updatedAt: '2026-12-02T10:00:00Z',
};

const SAMPLE_PLAYLIST: PlaylistSummary = {
  id: 'pl_1',
  name: 'Akşam Modu',
  description: 'Sakin şarkılar',
  trackCount: 2,
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
};

describe('Backup/Restore, M3U Export, and Functional Enhancements', () => {
  const initialLibraryState = useLibraryStore.getState();
  const initialPlaybackState = usePlaybackStore.getState();

  beforeEach(() => {
    jest.clearAllMocks();
    useAppShellStore.setState({
      libraryFilter: 'tracks',
      librarySourceFilter: 'all',
      librarySortOrder: 'title_asc',
      selectedArtist: null,
      selectedAlbum: null,
      recentCatalogSearches: [],
    });
    useLibraryStore.setState(initialLibraryState);
    usePlaybackStore.setState(initialPlaybackState);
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

  it('exports and restores library backups via real SQLite while excluding ephemeral stream URLs and rejecting malicious payloads', async () => {
    const sourceDbRaw = new DatabaseSync(':memory:');
    const targetDbRaw = new DatabaseSync(':memory:');
    try {
      const sourceDb = createNodeSqliteAdapter(sourceDbRaw);
      const targetDb = createNodeSqliteAdapter(targetDbRaw);
      await migrateDatabase(sourceDb);
      await migrateDatabase(targetDb);

      const saved = await upsertTracks(
        sourceDb,
        [
          {
            providerId: 'local_file',
            providerContentId: 'song1.mp3',
            title: 'Deniz Yıldızı',
            artist: 'Sezen Aksu',
            album: 'Bahane',
            durationMs: 240_000,
            artworkUri: null,
            localUri: 'file:///docs/song1.mp3',
            playbackMode: 'local_file',
          },
          {
            providerId: 'youtube_official',
            providerContentId: 'dQw4w9WgXcQ',
            title: 'Akustik Performans',
            artist: 'Live Band',
            album: 'YouTube',
            durationMs: 180_000,
            artworkUri: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
            localUri: null,
            playbackMode: 'extracted_stream',
          },
        ],
        '2026-12-06T09:00:00Z',
      );
      await toggleFavoriteTrack(sourceDb, saved[0]!.id, '2026-12-06T09:01:00Z');
      const pl = await createPlaylist(sourceDb, 'Yedek Listesi', 'Test', '2026-12-06T09:02:00Z');
      await addTrackToPlaylist(sourceDb, pl.id, saved[0]!.id, '2026-12-06T09:03:00Z');
      await addTrackToPlaylist(sourceDb, pl.id, saved[1]!.id, '2026-12-06T09:04:00Z');
      await setSetting(sourceDb, 'library.sortOrder', 'recent_added');
      await setSetting(sourceDb, 'playback.rate', '1.25');

      const payload = await buildLibraryBackupPayload(sourceDb, '2026-12-06T10:00:00Z');
      expect(payload.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
      expect(payload.tracks).toHaveLength(2);
      expect(payload.favorites).toEqual([saved[0]!.id]);
      expect(payload.playlists).toEqual([
        {
          name: 'Yedek Listesi',
          description: 'Test',
          trackIds: [saved[0]!.id, saved[1]!.id],
        },
      ]);
      expect(payload.preferences).toEqual({
        sortOrder: 'recent_added',
        playbackRate: 1.25,
      });

      const serialized = serializeLibraryBackup(payload);
      expect(serialized).not.toContain('streamUrl');
      expect(serialized).not.toContain('expiresAt');

      const restoreResult = await restoreLibraryBackupIntoDatabase(
        targetDb,
        serialized,
        '2026-12-06T11:00:00Z',
      );
      expect(restoreResult).toEqual({
        canceled: false,
        importedTracks: 2,
        restoredPlaylists: 1,
        restoredFavorites: 1,
        skippedItems: 0,
      });

      expect(await getAllTracks(targetDb)).toHaveLength(2);
      expect(await getFavoriteTrackIds(targetDb)).toEqual([saved[0]!.id]);
      const restoredPlaylists = await getAllPlaylists(targetDb);
      expect(restoredPlaylists[0]?.name).toBe('Yedek Listesi');
      expect(await getPlaylistTracks(targetDb, restoredPlaylists[0]!.id)).toHaveLength(2);
      expect(await getSetting(targetDb, 'library.sortOrder')).toBe('recent_added');
      expect(await getSetting(targetDb, 'playback.rate')).toBe('1.25');

      // Security checks on backup parser
      expect(() => parseAndValidateLibraryBackup('')).toThrow(BackupValidationError);
      expect(() => parseAndValidateLibraryBackup('x'.repeat(MAX_BACKUP_JSON_BYTES + 1))).toThrow(
        BackupValidationError,
      );
      expect(() =>
        parseAndValidateLibraryBackup('{"__proto__":{"pwned":true},"schemaVersion":1,"tracks":[]}'),
      ).toThrow(BackupValidationError);
      expect(() => parseAndValidateLibraryBackup('{"schemaVersion":99,"tracks":[]}')).toThrow(
        BackupValidationError,
      );

      // Unsafe track URIs inside backup are skipped without crashing
      const withUnsafeTracks = parseAndValidateLibraryBackup(
        JSON.stringify({
          schemaVersion: 1,
          exportedAt: '2026-12-06T10:00:00Z',
          tracks: [
            {
              id: 'bad_1',
              providerId: 'local_file',
              providerContentId: 'evil',
              title: 'Traversal',
              artist: null,
              album: null,
              durationMs: null,
              artworkUri: null,
              localUri: 'file:///../../etc/passwd',
              playbackMode: 'local_file',
            },
            {
              id: 'bad_2',
              providerId: 'rss_audio_feed',
              providerContentId: 'https://cdn.example.com/ep.mp3?token=secret',
              title: 'Signed RSS',
              artist: null,
              album: null,
              durationMs: null,
              artworkUri: null,
              localUri: null,
              playbackMode: 'authorized_stream',
            },
          ],
          favorites: [],
          playlists: [],
          preferences: {},
        }),
      );
      expect(withUnsafeTracks.payload.tracks).toHaveLength(0);
      expect(withUnsafeTracks.skippedItems).toBe(2);
    } finally {
      sourceDbRaw.close();
      targetDbRaw.close();
    }
  });

  it('builds safe M3U playlist content without leaking ephemeral stream URLs', () => {
    const m3u = buildM3uPlaylistContent('Yolculuk', [LOCAL_TRACK, REMOTE_TRACK]);
    expect(m3u).toContain('#EXTM3U');
    expect(m3u).toContain('#PLAYLIST:Yolculuk');
    expect(m3u).toContain('#EXTINF:240,Sezen Aksu - Deniz Yıldızı');
    expect(m3u).toContain('file:///docs/song1.mp3');
    expect(m3u).toContain('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(m3u).not.toContain('ephemeral-signed.example.com');
    expect(m3u).not.toContain('token=secret123');
  });

  it('renders HomeScreen resume card, shuffle all, and most played section', async () => {
    const playShuffledMock = jest.fn(async () => {});
    const restoreSessionMock = jest.fn(async () => true);
    const dismissSessionMock = jest.fn();
    const playTrackMock = jest.fn(async () => {});

    useLibraryStore.setState({
      tracks: [LOCAL_TRACK, REMOTE_TRACK],
      artists: [{ name: 'Sezen Aksu', trackCount: 1 }],
      albums: [{ title: 'Bahane', artist: 'Sezen Aksu', trackCount: 1 }],
      mostPlayedTracks: [
        { track: LOCAL_TRACK, playCount: 7, lastPlayedAt: '2026-12-06T10:00:00Z' },
      ],
      listeningStats: { totalPlays: 12, uniqueTracksPlayed: 2 },
    });
    usePlaybackStore.setState({
      currentTrack: null,
      savedSession: {
        trackId: LOCAL_TRACK.id,
        queueTrackIds: [LOCAL_TRACK.id, REMOTE_TRACK.id],
        positionMs: 75_000,
        savedAt: '2026-12-06T09:55:00Z',
      },
      playShuffled: playShuffledMock,
      restoreSavedSession: restoreSessionMock,
      dismissSavedSession: dismissSessionMock,
      playTrack: playTrackMock,
    });

    await render(<HomeScreen />);

    expect(screen.getByText(STRINGS.home.resumeTitle)).toBeTruthy();
    expect(screen.getByText(STRINGS.home.mostPlayedTitle)).toBeTruthy();
    expect(screen.getByText(STRINGS.home.playCountBadge(7))).toBeTruthy();
    expect(screen.getByText(STRINGS.home.listeningStatsSummary(12, '7 dk'))).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.shuffleAllLibraryButton));
    expect(playShuffledMock).toHaveBeenCalledWith([LOCAL_TRACK, REMOTE_TRACK]);

    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.resumePlaybackButton(LOCAL_TRACK.title)),
    );
    expect(restoreSessionMock).toHaveBeenCalledWith([LOCAL_TRACK, REMOTE_TRACK], true);

    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.mostPlayedTrackRow(LOCAL_TRACK.title, 7)),
    );
    expect(playTrackMock).toHaveBeenCalledWith(LOCAL_TRACK, [LOCAL_TRACK]);
  });

  it('supports PlaylistsScreen search filter, shuffle play, duplicate, and M3U export', async () => {
    const duplicateMock = jest.fn(async () => null);
    const exportM3uMock = jest.fn(async () => true);
    const playShuffledMock = jest.fn(async () => {});

    useLibraryStore.setState({
      playlists: [
        SAMPLE_PLAYLIST,
        { ...SAMPLE_PLAYLIST, id: 'pl_2', name: 'Spor' },
        { ...SAMPLE_PLAYLIST, id: 'pl_3', name: 'Gece' },
        { ...SAMPLE_PLAYLIST, id: 'pl_4', name: 'Sabah' },
      ],
      activePlaylistId: null,
      activePlaylistTracks: [],
      duplicatePlaylist: duplicateMock,
      exportPlaylistM3u: exportM3uMock,
    });
    usePlaybackStore.setState({ playShuffled: playShuffledMock });

    const { rerender } = await render(<PlaylistsScreen />);

    // Playlist search filter appears when > 3 playlists exist
    const searchInput = screen.getByLabelText(STRINGS.playlists.searchPlaylistsPlaceholder);
    await fireEvent.changeText(searchInput, 'Spor');
    expect(screen.getByText('Spor')).toBeTruthy();
    expect(screen.queryByText('Akşam Modu')).toBeNull();

    // Detail view actions
    await act(async () => {
      useLibraryStore.setState({
        activePlaylistId: SAMPLE_PLAYLIST.id,
        activePlaylistTracks: [LOCAL_TRACK, REMOTE_TRACK],
      });
    });
    await rerender(<PlaylistsScreen />);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.shufflePlaylistButton));
    expect(playShuffledMock).toHaveBeenCalledWith([LOCAL_TRACK, REMOTE_TRACK]);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.duplicatePlaylistButton));
    expect(duplicateMock).toHaveBeenCalledWith(SAMPLE_PLAYLIST.id);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.exportPlaylistM3uButton));
    expect(exportM3uMock).toHaveBeenCalledWith(SAMPLE_PLAYLIST.id);
  });

  it('supports SearchAddScreen recent catalog search chips, queue adding, and Play All', async () => {
    const addToQueueMock = jest.fn(async () => {});
    const playTrackMock = jest.fn(async () => {});
    usePlaybackStore.setState({ addToQueue: addToQueueMock, playTrack: playTrackMock });

    const searchSpy = jest.spyOn(providerRegistry, 'searchOpenMusicCatalogs').mockResolvedValue({
      query: 'anadolu',
      source: 'all',
      errors: [],
      items: [
        {
          ok: true,
          providerId: 'audius_official',
          providerName: 'Audius',
          providerContentId: 'aud_1',
          normalizedUrl: 'https://audius.co/tracks/aud_1',
          title: 'Anadolu Ezgisi',
          artist: 'Gezgin',
          thumbnailUrl: null,
          durationMs: 150_000,
          playbackMode: 'authorized_stream',
          officialExternalUrl: 'https://audius.co/tracks/aud_1',
          streamUrl: 'https://api.audius.co/v1/tracks/aud_1/stream?app_name=OmniMusic',
          expiresAt: null,
          policySummary: '',
          reason: null,
          errorCode: null,
          httpStatus: 200,
          capabilities: {
            canResolveMetadata: true,
            canUseOfficialPlayback: false,
            canPlayDirectStream: true,
            canDownloadAuthorizedMedia: false,
            requiresUserAuthentication: false,
          },
        },
      ],
    });

    await render(<SearchAddScreen />);

    await fireEvent.changeText(
      screen.getByLabelText(STRINGS.accessibility.openCatalogSearchInput),
      'anadolu',
    );
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.openCatalogSearchButton));

    expect(await screen.findByText('Anadolu Ezgisi')).toBeTruthy();
    expect(
      screen.getByLabelText(STRINGS.accessibility.recentCatalogSearchChip('anadolu')),
    ).toBeTruthy();

    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.addToQueueButton('Anadolu Ezgisi')),
    );
    expect(addToQueueMock).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(STRINGS.searchAdd.addedToQueueStatus('Anadolu Ezgisi')),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.playAllCatalogResultsButton));
    expect(playTrackMock).toHaveBeenCalledTimes(1);

    searchSpy.mockRestore();
  });

  it('supports SettingsScreen playback rate, active sleep timer cancel, backup export/import, and clear history', async () => {
    const exportMock = jest.fn(async () => ({
      canceled: false,
      fileName: 'omnimusic-backup-2026-12-06.json',
      fileUri: 'file:///backup.json',
      trackCount: 3,
      playlistCount: 1,
      favoriteCount: 2,
    }));
    const importMock = jest.fn(async () => ({
      canceled: false,
      importedTracks: 3,
      restoredPlaylists: 1,
      restoredFavorites: 2,
      skippedItems: 0,
    }));
    const clearHistoryMock = jest.fn(async () => {});
    const setRateMock = jest.fn();
    const cancelSleepMock = jest.fn();

    useLibraryStore.setState({
      exportLibraryBackup: exportMock,
      importLibraryBackup: importMock,
      clearHistory: clearHistoryMock,
    });
    usePlaybackStore.setState({
      playbackRate: 1,
      sleepTimerMode: 'duration',
      sleepTimerRemainingMs: 125_000,
      setPlaybackRate: setRateMock,
      cancelSleepTimer: cancelSleepMock,
    });

    await render(<SettingsScreen />);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.playbackSpeedOption(1.25)));
    expect(setRateMock).toHaveBeenCalledWith(1.25);

    expect(screen.getByText('2:05')).toBeTruthy();
    await fireEvent.press(screen.getByText(STRINGS.settings.sleepTimerCancelButton));
    expect(cancelSleepMock).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.exportBackupButton));
    expect(exportMock).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.importBackupButton));
    expect(importMock).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.clearHistoryButton));
    expect(clearHistoryMock).toHaveBeenCalledTimes(1);
  });
});
