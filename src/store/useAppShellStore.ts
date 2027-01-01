import { create } from 'zustand';

import { runWithDatabase } from '@/database/client';
import { getSetting, setSetting } from '@/database/settingsRepository';
import type { TrackSortOrder } from '@/types/music';

export const LIBRARY_SORT_ORDER_KEY = 'library.sortOrder';

export type LibraryFilter = 'tracks' | 'favorites' | 'artists' | 'albums';
export type LibrarySourceFilter = 'all' | 'local' | 'remote' | 'missing';

export interface SelectedAlbumFilter {
  readonly title: string;
  readonly artist: string | null;
}

interface AppShellState {
  readonly libraryFilter: LibraryFilter;
  readonly librarySourceFilter: LibrarySourceFilter;
  readonly librarySortOrder: TrackSortOrder;
  readonly selectedArtist: string | null;
  readonly selectedAlbum: SelectedAlbumFilter | null;
  readonly loadLibrarySettings: () => Promise<void>;
  readonly setLibraryFilter: (filter: LibraryFilter) => void;
  readonly setLibrarySourceFilter: (sourceFilter: LibrarySourceFilter) => void;
  readonly setLibrarySortOrder: (sortOrder: TrackSortOrder) => void;
  readonly setSelectedArtist: (artist: string | null) => void;
  readonly setSelectedAlbum: (album: SelectedAlbumFilter | null) => void;
}

let sortOrderRevision = 0;

function parseTrackSortOrder(raw: string | null): TrackSortOrder | null {
  if (
    raw === 'title_asc' ||
    raw === 'artist_asc' ||
    raw === 'recent_added' ||
    raw === 'duration_desc'
  ) {
    return raw;
  }
  return null;
}

async function persistSortOrder(sortOrder: TrackSortOrder): Promise<void> {
  try {
    await runWithDatabase((db) => setSetting(db, LIBRARY_SORT_ORDER_KEY, sortOrder));
  } catch {
    // Settings write failure must not block library interaction.
  }
}

export const useAppShellStore = create<AppShellState>((set) => ({
  libraryFilter: 'tracks',
  librarySourceFilter: 'all',
  librarySortOrder: 'title_asc',
  selectedArtist: null,
  selectedAlbum: null,

  loadLibrarySettings: async () => {
    const startRevision = sortOrderRevision;
    try {
      const saved = await runWithDatabase((db) => getSetting(db, LIBRARY_SORT_ORDER_KEY));
      if (sortOrderRevision !== startRevision) {
        return;
      }
      const parsed = parseTrackSortOrder(saved);
      if (parsed) {
        set({ librarySortOrder: parsed });
      }
    } catch {
      // Non-fatal library settings read failure.
    }
  },

  setLibraryFilter: (libraryFilter) =>
    set({
      libraryFilter,
      selectedArtist: null,
      selectedAlbum: null,
    }),

  setLibrarySourceFilter: (librarySourceFilter) => set({ librarySourceFilter }),

  setLibrarySortOrder: (librarySortOrder) => {
    sortOrderRevision += 1;
    set({ librarySortOrder });
    void persistSortOrder(librarySortOrder);
  },

  setSelectedArtist: (selectedArtist) => set({ selectedArtist }),
  setSelectedAlbum: (selectedAlbum) => set({ selectedAlbum }),
}));
