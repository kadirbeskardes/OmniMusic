import { create } from 'zustand';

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
import type {
  AlbumSummary,
  ArtistSummary,
  DocumentImportResult,
  MediaPermissionState,
  MediaScanResult,
  Track,
} from '@/types/music';

interface LibraryState {
  readonly tracks: readonly Track[];
  readonly artists: readonly ArtistSummary[];
  readonly albums: readonly AlbumSummary[];
  readonly recentTracks: readonly Track[];
  readonly permissionState: MediaPermissionState;
  readonly isInitializing: boolean;
  readonly isScanning: boolean;
  readonly isImporting: boolean;
  readonly initialized: boolean;
  readonly statusMessage: string | null;
  readonly errorMessage: string | null;
  readonly initializeLibrary: () => Promise<void>;
  readonly refreshLibraryData: () => Promise<void>;
  readonly refreshPermissionState: () => Promise<MediaPermissionState>;
  readonly requestPermissionAndScan: () => Promise<void>;
  readonly scanDeviceLibrary: () => Promise<MediaScanResult | null>;
  readonly importLocalFiles: () => Promise<DocumentImportResult | null>;
  readonly clearMessages: () => void;
}

function formatDatabaseErrorMessage(error: unknown): string {
  if (error instanceof DatabaseMigrationError && error.code === 'UNSUPPORTED_SCHEMA_VERSION') {
    return STRINGS.errors.databaseUnsupportedVersion;
  }
  return STRINGS.errors.databaseMigrationFailed;
}

async function loadLibrarySnapshot() {
  return runWithDatabase(async (db) => {
    const [tracks, artists, albums, recentTracks] = await Promise.all([
      getAllTracks(db),
      getArtistsSummary(db, STRINGS.common.unknownArtist),
      getAlbumsSummary(db, STRINGS.common.unknownAlbum),
      getRecentTracks(db, 10),
    ]);
    return { tracks, artists, albums, recentTracks };
  });
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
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

  clearMessages: () => set({ statusMessage: null, errorMessage: null }),

  refreshLibraryData: async () => {
    try {
      const snapshot = await loadLibrarySnapshot();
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
        loadLibrarySnapshot(),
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
      const snapshot = await loadLibrarySnapshot();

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
      const snapshot = await loadLibrarySnapshot();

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
}));
