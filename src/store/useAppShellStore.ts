import { create } from 'zustand';

import { runWithDatabase } from '@/database/client';
import { getSetting, setSetting } from '@/database/settingsRepository';
import type { TrackSortOrder } from '@/types/music';

export const LIBRARY_SORT_ORDER_KEY = 'library.sortOrder';
export const RECENT_CATALOG_SEARCHES_KEY = 'search.recentCatalogQueries';
const MAX_RECENT_SEARCHES = 5;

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
  readonly recentCatalogSearches: readonly string[];
  readonly loadLibrarySettings: () => Promise<void>;
  readonly setLibraryFilter: (filter: LibraryFilter) => void;
  readonly setLibrarySourceFilter: (sourceFilter: LibrarySourceFilter) => void;
  readonly setLibrarySortOrder: (sortOrder: TrackSortOrder) => void;
  readonly setSelectedArtist: (artist: string | null) => void;
  readonly setSelectedAlbum: (album: SelectedAlbumFilter | null) => void;
  readonly addRecentCatalogSearch: (query: string) => void;
  readonly removeRecentCatalogSearch: (query: string) => void;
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

function parseRecentSearches(raw: string | null): string[] {
  if (!raw || !raw.trim()) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

async function persistSetting(key: string, value: string): Promise<void> {
  try {
    await runWithDatabase((db) => setSetting(db, key, value));
  } catch {
    // Settings write failure must not block library interaction.
  }
}

export const useAppShellStore = create<AppShellState>((set, get) => ({
  libraryFilter: 'tracks',
  librarySourceFilter: 'all',
  librarySortOrder: 'title_asc',
  selectedArtist: null,
  selectedAlbum: null,
  recentCatalogSearches: [],

  loadLibrarySettings: async () => {
    const startRevision = sortOrderRevision;
    try {
      const [savedSort, savedSearches] = await runWithDatabase(async (db) => {
        const sort = await getSetting(db, LIBRARY_SORT_ORDER_KEY);
        const searches = await getSetting(db, RECENT_CATALOG_SEARCHES_KEY);
        return [sort, searches] as const;
      });
      if (sortOrderRevision !== startRevision) {
        return;
      }
      const parsed = parseTrackSortOrder(savedSort);
      const parsedSearches = parseRecentSearches(savedSearches);
      set({
        ...(parsed ? { librarySortOrder: parsed } : {}),
        recentCatalogSearches: parsedSearches,
      });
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
    void persistSetting(LIBRARY_SORT_ORDER_KEY, librarySortOrder);
  },

  setSelectedArtist: (selectedArtist) => set({ selectedArtist }),
  setSelectedAlbum: (selectedAlbum) => set({ selectedAlbum }),

  addRecentCatalogSearch: (query) => {
    const trimmed = query.trim();
    if (!trimmed) {
      return;
    }
    const next = [
      trimmed,
      ...get().recentCatalogSearches.filter(
        (item) => item.toLocaleLowerCase('tr') !== trimmed.toLocaleLowerCase('tr'),
      ),
    ].slice(0, MAX_RECENT_SEARCHES);
    set({ recentCatalogSearches: next });
    void persistSetting(RECENT_CATALOG_SEARCHES_KEY, JSON.stringify(next));
  },

  removeRecentCatalogSearch: (query) => {
    const next = get().recentCatalogSearches.filter((item) => item !== query);
    set({ recentCatalogSearches: next });
    void persistSetting(RECENT_CATALOG_SEARCHES_KEY, JSON.stringify(next));
  },
}));
