import { create } from 'zustand';

export type LibraryFilter = 'tracks' | 'artists' | 'albums';

export interface SelectedAlbumFilter {
  readonly title: string;
  readonly artist: string | null;
}

interface AppShellState {
  readonly libraryFilter: LibraryFilter;
  readonly selectedArtist: string | null;
  readonly selectedAlbum: SelectedAlbumFilter | null;
  readonly setLibraryFilter: (filter: LibraryFilter) => void;
  readonly setSelectedArtist: (artist: string | null) => void;
  readonly setSelectedAlbum: (album: SelectedAlbumFilter | null) => void;
}

export const useAppShellStore = create<AppShellState>((set) => ({
  libraryFilter: 'tracks',
  selectedArtist: null,
  selectedAlbum: null,
  setLibraryFilter: (libraryFilter) =>
    set({
      libraryFilter,
      selectedArtist: null,
      selectedAlbum: null,
    }),
  setSelectedArtist: (selectedArtist) => set({ selectedArtist }),
  setSelectedAlbum: (selectedAlbum) => set({ selectedAlbum }),
}));
