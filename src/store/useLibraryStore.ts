import { create } from 'zustand';

import { STRINGS } from '@/constants/strings';
import { runWithDatabase } from '@/database/client';
import { DatabaseMigrationError } from '@/database/migrations';
import {
  addTrackToPlaylist as addTrackToPlaylistRow,
  createPlaylist as createPlaylistRow,
  deletePlaylist as deletePlaylistRow,
  duplicatePlaylist as duplicatePlaylistRow,
  getAllPlaylists,
  getPlaylistTracks,
  moveTrackInPlaylist as moveTrackInPlaylistRow,
  removeTrackFromPlaylist as removeTrackFromPlaylistRow,
  updatePlaylistMetadata,
} from '@/database/playlistRepository';
import {
  clearPlayHistory as clearPlayHistoryRows,
  deleteTracksByIds,
  getAlbumsSummary,
  getAllTracks,
  getArtistsSummary,
  getFavoriteTrackIds,
  getFavoriteTracks,
  getListeningStats,
  getMostPlayedTracks,
  getPlayHistoryItems,
  getRecentTracks,
  toggleFavoriteTrack,
  updateTrackMetadata,
  type UpdateTrackMetadataInput,
  upsertTracks,
} from '@/database/trackRepository';
import { providerResultToUpsertTrackInput } from '@/providers/catalogTrackMapper';
import type { ProviderResult } from '@/providers/types';
import {
  BackupValidationError,
  exportLibraryBackupToDevice,
  exportPlaylistAsM3u,
  pickAndReadBackupJson,
  restoreLibraryBackupIntoDatabase,
} from '@/services/backupService';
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
import type {
  AlbumSummary,
  ArtistSummary,
  BackupExportResult,
  BackupImportResult,
  DocumentImportResult,
  ListeningStats,
  MediaPermissionState,
  MediaScanResult,
  MostPlayedTrackItem,
  PlayHistoryTrackItem,
  PlaylistSummary,
  Track,
} from '@/types/music';

interface LibraryState {
  readonly tracks: readonly Track[];
  readonly artists: readonly ArtistSummary[];
  readonly albums: readonly AlbumSummary[];
  readonly recentTracks: readonly Track[];
  readonly playHistory: readonly PlayHistoryTrackItem[];
  readonly mostPlayedTracks: readonly MostPlayedTrackItem[];
  readonly listeningStats: ListeningStats;
  readonly favoriteTrackIds: readonly string[];
  readonly favoriteTracks: readonly Track[];
  readonly playlists: readonly PlaylistSummary[];
  readonly activePlaylistId: string | null;
  readonly activePlaylistTracks: readonly Track[];
  readonly missingTrackIds: readonly string[];
  readonly permissionState: MediaPermissionState;
  readonly isInitializing: boolean;
  readonly isScanning: boolean;
  readonly isImporting: boolean;
  readonly isBackingUp: boolean;
  readonly isRestoring: boolean;
  readonly initialized: boolean;
  readonly statusMessage: string | null;
  readonly errorMessage: string | null;
  readonly initializeLibrary: () => Promise<void>;
  readonly refreshLibraryData: () => Promise<void>;
  readonly refreshPermissionState: () => Promise<MediaPermissionState>;
  readonly requestPermissionAndScan: () => Promise<void>;
  readonly scanDeviceLibrary: () => Promise<MediaScanResult | null>;
  readonly importLocalFiles: () => Promise<DocumentImportResult | null>;
  readonly saveCatalogTracks: (results: readonly ProviderResult[]) => Promise<readonly Track[]>;
  readonly toggleFavorite: (trackId: string) => Promise<boolean>;
  readonly setFavoritesBatch: (trackIds: readonly string[], favorite: boolean) => Promise<void>;
  readonly updateTrackInfo: (
    trackId: string,
    metadata: UpdateTrackMetadataInput,
  ) => Promise<Track | null>;
  readonly deleteTracks: (
    trackIds: readonly string[],
    options?: { readonly deleteAppFiles?: boolean },
  ) => Promise<number>;
  readonly verifyLocalTracks: () => readonly string[];
  readonly cleanupMissingTracks: () => Promise<number>;
  readonly clearHistory: () => Promise<void>;
  readonly createPlaylist: (
    name: string,
    description?: string | null,
  ) => Promise<PlaylistSummary | null>;
  readonly renamePlaylist: (
    playlistId: string,
    name: string,
    description?: string | null,
  ) => Promise<void>;
  readonly deletePlaylist: (playlistId: string) => Promise<void>;
  readonly openPlaylist: (playlistId: string) => Promise<void>;
  readonly closePlaylist: () => void;
  readonly addTrackToPlaylist: (playlistId: string, trackId: string) => Promise<boolean>;
  readonly addTracksToPlaylist: (
    playlistId: string,
    trackIds: readonly string[],
  ) => Promise<number>;
  readonly removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  readonly movePlaylistTrack: (
    playlistId: string,
    fromIndex: number,
    toIndex: number,
  ) => Promise<void>;
  readonly duplicatePlaylist: (playlistId: string) => Promise<PlaylistSummary | null>;
  readonly exportPlaylistM3u: (playlistId: string) => Promise<boolean>;
  readonly exportLibraryBackup: () => Promise<BackupExportResult | null>;
  readonly importLibraryBackup: () => Promise<BackupImportResult | null>;
  readonly clearMessages: () => void;
}

let playlistOpenRequestId = 0;

function formatDatabaseErrorMessage(error: unknown): string {
  if (error instanceof DatabaseMigrationError && error.code === 'UNSUPPORTED_SCHEMA_VERSION') {
    return STRINGS.errors.databaseUnsupportedVersion;
  }
  return STRINGS.errors.databaseMigrationFailed;
}

async function loadLibrarySnapshot(activePlaylistId: string | null) {
  return runWithDatabase(async (db) => {
    const [
      tracks,
      artists,
      albums,
      recentTracks,
      playHistory,
      mostPlayedTracks,
      listeningStats,
      favoriteTrackIds,
      favoriteTracks,
      playlists,
      activePlaylistTracks,
    ] = await Promise.all([
      getAllTracks(db),
      getArtistsSummary(db, STRINGS.common.unknownArtist),
      getAlbumsSummary(db, STRINGS.common.unknownAlbum),
      getRecentTracks(db, 10),
      getPlayHistoryItems(db, 50),
      getMostPlayedTracks(db, 10),
      getListeningStats(db),
      getFavoriteTrackIds(db),
      getFavoriteTracks(db),
      getAllPlaylists(db),
      activePlaylistId ? getPlaylistTracks(db, activePlaylistId) : Promise.resolve([]),
    ]);
    const hasActivePlaylist =
      activePlaylistId !== null && playlists.some((item) => item.id === activePlaylistId);
    return {
      tracks,
      artists,
      albums,
      recentTracks,
      playHistory,
      mostPlayedTracks,
      listeningStats,
      favoriteTrackIds,
      favoriteTracks,
      playlists,
      activePlaylistId: hasActivePlaylist ? activePlaylistId : null,
      activePlaylistTracks: hasActivePlaylist ? activePlaylistTracks : [],
    };
  });
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  tracks: [],
  artists: [],
  albums: [],
  recentTracks: [],
  playHistory: [],
  mostPlayedTracks: [],
  listeningStats: { totalPlays: 0, uniqueTracksPlayed: 0 },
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
  isBackingUp: false,
  isRestoring: false,
  initialized: false,
  statusMessage: null,
  errorMessage: null,

  clearMessages: () => set({ statusMessage: null, errorMessage: null }),

  refreshLibraryData: async () => {
    try {
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        initialized: true,
        errorMessage: null,
      });
    } catch (error) {
      set({
        initialized: true,
        errorMessage: formatDatabaseErrorMessage(error),
      });
    }
  },

  refreshPermissionState: async () => {
    try {
      const permissionState = await checkAudioMediaPermission();
      set({ permissionState });
      return permissionState;
    } catch {
      return get().permissionState;
    }
  },

  initializeLibrary: async () => {
    if (get().isInitializing) {
      return;
    }
    set({ isInitializing: true, errorMessage: null });

    try {
      const [snapshot, permissionState] = await Promise.all([
        loadLibrarySnapshot(get().activePlaylistId),
        checkAudioMediaPermission().catch(() => 'unknown' as const),
      ]);
      set({
        ...snapshot,
        permissionState,
        initialized: true,
        isInitializing: false,
      });
    } catch (error) {
      set({
        initialized: true,
        isInitializing: false,
        errorMessage: formatDatabaseErrorMessage(error),
      });
    }
  },

  requestPermissionAndScan: async () => {
    try {
      const permissionState = await requestAudioMediaPermission();
      set({ permissionState, errorMessage: null });
      if (permissionState === 'granted') {
        await get().scanDeviceLibrary();
      }
    } catch {
      set({ errorMessage: STRINGS.errors.mediaScanFailed });
    }
  },

  scanDeviceLibrary: async () => {
    if (get().isScanning) {
      return null;
    }
    set({ isScanning: true, errorMessage: null, statusMessage: null });

    try {
      let permissionState = await checkAudioMediaPermission();
      if (permissionState !== 'granted') {
        permissionState = await requestAudioMediaPermission();
      }
      set({ permissionState });

      if (permissionState !== 'granted') {
        set({ isScanning: false });
        return null;
      }

      const inputs = await scanLocalMediaStoreAudio();
      const saved = await runWithDatabase((db) => upsertTracks(db, inputs));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);

      set({
        ...snapshot,
        isScanning: false,
        statusMessage: STRINGS.searchAdd.scanSuccess(saved.length),
      });

      return {
        scannedCount: inputs.length,
        savedCount: saved.length,
      };
    } catch {
      set({
        isScanning: false,
        errorMessage: STRINGS.errors.mediaScanFailed,
      });
      return null;
    }
  },

  importLocalFiles: async () => {
    if (get().isImporting) {
      return null;
    }
    set({ isImporting: true, errorMessage: null, statusMessage: null });

    try {
      const outcome = await pickAndStageLocalAudioFiles();
      if (outcome.canceled) {
        set({ isImporting: false });
        return {
          importedCount: 0,
          skippedCount: 0,
          canceled: true,
          importedTracks: [],
        };
      }

      const savedTracks = await runWithDatabase((db) => upsertTracks(db, outcome.tracks));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);

      const statusMessage =
        savedTracks.length > 0
          ? STRINGS.searchAdd.importSuccess(savedTracks.length, outcome.skippedCount)
          : STRINGS.searchAdd.importNone;

      set({
        ...snapshot,
        isImporting: false,
        statusMessage,
      });

      return {
        importedCount: savedTracks.length,
        skippedCount: outcome.skippedCount,
        canceled: false,
        importedTracks: savedTracks,
      };
    } catch {
      set({
        isImporting: false,
        errorMessage: STRINGS.errors.documentImportFailed,
      });
      return null;
    }
  },

  saveCatalogTracks: async (results) => {
    const inputs = results
      .map(providerResultToUpsertTrackInput)
      .filter((item): item is NonNullable<typeof item> => item !== null);
    if (inputs.length === 0) {
      return [];
    }

    try {
      const savedTracks = await runWithDatabase((db) => upsertTracks(db, inputs));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        statusMessage:
          savedTracks.length === 1 && savedTracks[0]
            ? STRINGS.searchAdd.catalogTrackSaved(savedTracks[0].title)
            : STRINGS.searchAdd.catalogTracksSaved(savedTracks.length),
        errorMessage: null,
      });
      return savedTracks;
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
      return [];
    }
  },

  toggleFavorite: async (trackId) => {
    try {
      const isFavorite = await runWithDatabase((db) => toggleFavoriteTrack(db, trackId));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        statusMessage: null,
        errorMessage: null,
      });
      return isFavorite;
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
      return get().favoriteTrackIds.includes(trackId);
    }
  },

  setFavoritesBatch: async (trackIds, favorite) => {
    const uniqueIds = Array.from(new Set(trackIds));
    if (uniqueIds.length === 0) {
      return;
    }
    try {
      const currentFavs = new Set(get().favoriteTrackIds);
      await runWithDatabase(async (db) => {
        for (const id of uniqueIds) {
          const isFav = currentFavs.has(id);
          if (favorite && !isFav) {
            await toggleFavoriteTrack(db, id);
          } else if (!favorite && isFav) {
            await toggleFavoriteTrack(db, id);
          }
        }
      });
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        statusMessage: favorite
          ? STRINGS.library.batchFavoritedMessage(uniqueIds.length)
          : STRINGS.library.batchUnfavoritedMessage(uniqueIds.length),
        errorMessage: null,
      });
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
    }
  },

  updateTrackInfo: async (trackId, metadata) => {
    if (!metadata.title.trim()) {
      set({ errorMessage: STRINGS.trackManagement.emptyTitleError });
      return null;
    }
    try {
      const updated = await runWithDatabase((db) => updateTrackMetadata(db, trackId, metadata));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      if (updated) {
        notifyPlaybackTrackUpdated(updated);
      }
      set({
        ...snapshot,
        statusMessage: STRINGS.trackManagement.metadataSavedMessage,
        errorMessage: null,
      });
      return updated;
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
      return null;
    }
  },

  deleteTracks: async (trackIds, options) => {
    const uniqueIds = Array.from(new Set(trackIds));
    if (uniqueIds.length === 0) {
      return 0;
    }
    const existingById = new Map(get().tracks.map((item) => [item.id, item]));
    try {
      const deletedCount = await runWithDatabase((db) => deleteTracksByIds(db, uniqueIds));
      if (options?.deleteAppFiles) {
        for (const id of uniqueIds) {
          const target = existingById.get(id);
          if (target?.localUri) {
            removeAppOwnedLocalFile(target.localUri);
          }
        }
      }
      await notifyPlaybackTracksRemoved(uniqueIds);
      const removedSet = new Set(uniqueIds);
      const nextMissingIds = get().missingTrackIds.filter((id) => !removedSet.has(id));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        missingTrackIds: nextMissingIds,
        statusMessage: STRINGS.trackManagement.deletedTracksMessage(deletedCount),
        errorMessage: null,
      });
      return deletedCount;
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
      return 0;
    }
  },

  verifyLocalTracks: () => {
    const missing = findMissingAppLocalTrackIds(get().tracks);
    set({
      missingTrackIds: missing,
      statusMessage:
        missing.length > 0
          ? STRINGS.library.missingTracksFoundMessage(missing.length)
          : STRINGS.library.allLocalTracksValidMessage,
      errorMessage: null,
    });
    return missing;
  },

  cleanupMissingTracks: async () => {
    const missing = findMissingAppLocalTrackIds(get().tracks);
    if (missing.length === 0) {
      set({
        missingTrackIds: [],
        statusMessage: STRINGS.library.allLocalTracksValidMessage,
        errorMessage: null,
      });
      return 0;
    }
    return get().deleteTracks(missing, { deleteAppFiles: false });
  },

  clearHistory: async () => {
    try {
      await runWithDatabase((db) => clearPlayHistoryRows(db));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        statusMessage: STRINGS.home.historyClearedMessage,
        errorMessage: null,
      });
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
    }
  },

  createPlaylist: async (name, description = null) => {
    if (!name.trim()) {
      set({ errorMessage: STRINGS.playlists.emptyNameError });
      return null;
    }
    try {
      const created = await runWithDatabase((db) => createPlaylistRow(db, name, description));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        statusMessage: STRINGS.playlists.playlistCreated(created.name),
        errorMessage: null,
      });
      return created;
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
      return null;
    }
  },

  renamePlaylist: async (playlistId, name, description = null) => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      set({ errorMessage: STRINGS.playlists.emptyNameError });
      return;
    }
    try {
      await runWithDatabase((db) =>
        updatePlaylistMetadata(db, playlistId, trimmedName, description),
      );
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        statusMessage: STRINGS.playlists.playlistRenamed(trimmedName),
        errorMessage: null,
      });
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
    }
  },

  deletePlaylist: async (playlistId) => {
    try {
      if (get().activePlaylistId === playlistId) {
        playlistOpenRequestId += 1;
      }
      await runWithDatabase((db) => deletePlaylistRow(db, playlistId));
      const nextActiveId = get().activePlaylistId === playlistId ? null : get().activePlaylistId;
      const snapshot = await loadLibrarySnapshot(nextActiveId);
      set({
        ...snapshot,
        activePlaylistId: nextActiveId,
        statusMessage: STRINGS.playlists.playlistDeleted,
        errorMessage: null,
      });
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
    }
  },

  openPlaylist: async (playlistId) => {
    const requestId = ++playlistOpenRequestId;
    try {
      const tracks = await runWithDatabase((db) => getPlaylistTracks(db, playlistId));
      if (requestId !== playlistOpenRequestId) {
        return;
      }
      set({
        activePlaylistId: playlistId,
        activePlaylistTracks: tracks,
        errorMessage: null,
      });
    } catch {
      if (requestId !== playlistOpenRequestId) {
        return;
      }
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
    }
  },

  closePlaylist: () => {
    playlistOpenRequestId += 1;
    set({ activePlaylistId: null, activePlaylistTracks: [] });
  },

  addTrackToPlaylist: async (playlistId, trackId) => {
    try {
      const added = await runWithDatabase((db) => addTrackToPlaylistRow(db, playlistId, trackId));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      const playlistName = snapshot.playlists.find((item) => item.id === playlistId)?.name ?? '';
      set({
        ...snapshot,
        statusMessage: playlistName
          ? added
            ? STRINGS.playlists.addedToPlaylist(playlistName)
            : STRINGS.playlists.alreadyInPlaylist(playlistName)
          : null,
        errorMessage: null,
      });
      return added;
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
      return false;
    }
  },

  addTracksToPlaylist: async (playlistId, trackIds) => {
    const uniqueIds = Array.from(new Set(trackIds));
    if (uniqueIds.length === 0) {
      return 0;
    }
    try {
      let addedCount = 0;
      await runWithDatabase(async (db) => {
        for (const id of uniqueIds) {
          const added = await addTrackToPlaylistRow(db, playlistId, id);
          if (added) {
            addedCount += 1;
          }
        }
      });
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      const playlistName = snapshot.playlists.find((item) => item.id === playlistId)?.name ?? '';
      set({
        ...snapshot,
        statusMessage: playlistName
          ? STRINGS.playlists.addedBatchToPlaylist(playlistName, addedCount)
          : null,
        errorMessage: null,
      });
      return addedCount;
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
      return 0;
    }
  },

  removeTrackFromPlaylist: async (playlistId, trackId) => {
    try {
      await runWithDatabase((db) => removeTrackFromPlaylistRow(db, playlistId, trackId));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        statusMessage: null,
        errorMessage: null,
      });
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
    }
  },

  movePlaylistTrack: async (playlistId, fromIndex, toIndex) => {
    try {
      await runWithDatabase((db) => moveTrackInPlaylistRow(db, playlistId, fromIndex, toIndex));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        statusMessage: null,
        errorMessage: null,
      });
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
    }
  },

  duplicatePlaylist: async (playlistId) => {
    const source = get().playlists.find((item) => item.id === playlistId);
    if (!source) {
      return null;
    }
    const copyName = `${source.name} (${STRINGS.playlists.playlistDuplicateSuffix})`;
    try {
      const created = await runWithDatabase((db) => duplicatePlaylistRow(db, playlistId, copyName));
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        statusMessage: created ? STRINGS.playlists.playlistDuplicated(created.name) : null,
        errorMessage: null,
      });
      return created;
    } catch {
      set({ errorMessage: STRINGS.errors.libraryActionFailed });
      return null;
    }
  },

  exportPlaylistM3u: async (playlistId) => {
    const target = get().playlists.find((item) => item.id === playlistId);
    if (!target) {
      return false;
    }
    try {
      const playlistTracks = await runWithDatabase((db) => getPlaylistTracks(db, playlistId));
      if (playlistTracks.length === 0) {
        set({ errorMessage: STRINGS.playlists.m3uExportEmptyError });
        return false;
      }
      const outcome = await exportPlaylistAsM3u(target.name, playlistTracks);
      if (outcome.canceled || !outcome.fileName) {
        return false;
      }
      set({
        statusMessage: STRINGS.playlists.m3uExportedMessage(outcome.fileName),
        errorMessage: null,
      });
      return true;
    } catch {
      set({ errorMessage: STRINGS.playlists.m3uExportFailedError });
      return false;
    }
  },

  exportLibraryBackup: async () => {
    if (get().isBackingUp) {
      return null;
    }
    set({ isBackingUp: true, errorMessage: null, statusMessage: null });
    try {
      const result = await runWithDatabase((db) => exportLibraryBackupToDevice(db));
      if (result.canceled || !result.fileName) {
        set({ isBackingUp: false });
        return result;
      }
      set({
        isBackingUp: false,
        statusMessage: STRINGS.settings.exportSuccessMessage(
          result.trackCount,
          result.playlistCount,
          result.fileName,
        ),
      });
      return result;
    } catch {
      set({
        isBackingUp: false,
        errorMessage: STRINGS.settings.backupFailedError,
      });
      return null;
    }
  },

  importLibraryBackup: async () => {
    if (get().isRestoring) {
      return null;
    }
    set({ isRestoring: true, errorMessage: null, statusMessage: null });
    try {
      const picked = await pickAndReadBackupJson();
      if (picked.canceled || picked.text === null) {
        set({ isRestoring: false });
        return {
          canceled: true,
          importedTracks: 0,
          restoredPlaylists: 0,
          restoredFavorites: 0,
          skippedItems: 0,
        };
      }
      const result = await runWithDatabase((db) =>
        restoreLibraryBackupIntoDatabase(db, picked.text ?? ''),
      );
      const snapshot = await loadLibrarySnapshot(get().activePlaylistId);
      set({
        ...snapshot,
        isRestoring: false,
        statusMessage: STRINGS.settings.importSuccessMessage(
          result.importedTracks,
          result.restoredPlaylists,
          result.restoredFavorites,
        ),
        errorMessage: null,
      });
      return result;
    } catch (error) {
      set({
        isRestoring: false,
        errorMessage:
          error instanceof BackupValidationError
            ? STRINGS.settings.backupInvalidError
            : STRINGS.settings.backupFailedError,
      });
      return null;
    }
  },
}));
