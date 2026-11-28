import { create } from 'zustand';

export type LibraryFilter = 'tracks' | 'artists' | 'albums';

interface AppShellState {
  readonly libraryFilter: LibraryFilter;
  readonly setLibraryFilter: (filter: LibraryFilter) => void;
}

export const useAppShellStore = create<AppShellState>((set) => ({
  libraryFilter: 'tracks',
  setLibraryFilter: (libraryFilter) => set({ libraryFilter }),
}));
