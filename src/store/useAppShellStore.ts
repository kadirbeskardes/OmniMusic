import { create } from 'zustand';

import type { TrackSortOrder } from '@/types/music';

export type LibraryFilter = 'tracks' | 'favorites' | 'artists' | 'albums';

export interface SelectedAlbumFilter {
  readonly title: string;
  readonly artist: string | null;
}

interface AppShellState {
  readonly libraryFilter: LibraryFilter;
  readonly librarySortOrder: TrackSortOrder;
  readonly selectedArtist: string | null;
  readonly selectedAlbum: SelectedAlbumFilter | null;
  readonly setLibraryFilter: (filter: LibraryFilter) => void;
  readonly setLibrarySortOrder: (sortOrder: TrackSortOrder) => void;
  readonly setSelectedArtist: (artist: string | null) => void;
  readonly setSelectedAlbum: (album: SelectedAlbumFilter | null) => void;
}

export const useAppShellStore = create<AppShellState>((set) => ({
  libraryFilter: 'tracks',
  librarySortOrder: 'title_asc',
  selectedArtist: null,
  selectedAlbum: null,
  setLibraryFilter: (libraryFilter) =>
    set({
      libraryFilter,
      selectedArtist: null,
      selectedAlbum: null,
    }),
  setLibrarySortOrder: (librarySortOrder) => set({ librarySortOrder }),
  setSelectedArtist: (selectedArtist) => set({ selectedArtist }),
  setSelectedAlbum: (selectedAlbum) => set({ selectedAlbum }),
}));
