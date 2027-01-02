import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { STRINGS } from '@/constants/strings';
import { PlayerScreen } from '@/features/player/PlayerScreen';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import type { Track } from '@/types/music';

const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    goBack: mockGoBack,
  }),
}));

jest.mock('@/database/client', () => ({
  runWithDatabase: jest.fn(async (task: (db: unknown) => Promise<unknown>) => task({})),
}));

jest.mock('@/database/settingsRepository', () => ({
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
}));

jest.mock('@/database/trackRepository', () => ({
  recordPlayHistory: jest.fn(async () => {}),
  updateTrackDurationIfMissing: jest.fn(async () => {}),
}));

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

const TRACK_1: Track = {
  id: 'trk_1',
  providerId: 'local_file',
  providerContentId: '1.mp3',
  title: 'First Song',
  artist: 'Artist One',
  album: 'Album One',
  durationMs: 180_000,
  artworkUri: null,
  localUri: 'file:///docs/1.mp3',
  playbackMode: 'local_file',
  createdAt: '2026-11-29T00:00:00Z',
  updatedAt: '2026-11-29T00:00:00Z',
};

const TRACK_2: Track = {
  id: 'trk_2',
  providerId: 'local_file',
  providerContentId: '2.mp3',
  title: 'Second Song',
  artist: 'Artist Two',
  album: 'Album Two',
  durationMs: 240_000,
  artworkUri: null,
  localUri: 'file:///docs/2.mp3',
  playbackMode: 'local_file',
  createdAt: '2026-11-29T00:00:00Z',
  updatedAt: '2026-11-29T00:00:00Z',
};

describe('PlayerScreen', () => {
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
      statusMessage: null,
      errorMessage: null,
    });
    usePlaybackStore.getState().disposePlayback();
    usePlaybackStore.setState({
      originalQueue: [],
      queue: [],
      currentIndex: -1,
      currentTrack: null,
      isPlaying: false,
      isLoaded: false,
      positionMs: 0,
      durationMs: 0,
      isShuffleEnabled: false,
      repeatMode: 'off',
      errorMessage: null,
    });
  });

  it('renders empty queue state when nothing is selected', async () => {
    await render(<PlayerScreen />);

    expect(screen.getByText(STRINGS.player.queueEmptyTitle)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.closeFullPlayer));
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('supports transport, shuffle/repeat modes, seeking, and queue reordering/removal', async () => {
    await usePlaybackStore.getState().playTrack(TRACK_1, [TRACK_1, TRACK_2]);
    usePlaybackStore.setState({ positionMs: 30_000, durationMs: 180_000 });

    await render(<PlayerScreen />);

    expect(screen.getByText('First Song')).toBeTruthy();
    expect(screen.getByText('Artist One')).toBeTruthy();
    expect(screen.getByText('Album One')).toBeTruthy();
    expect(screen.getByText('0:30')).toBeTruthy();
    expect(screen.getByText('3:00')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.repeatButton('off')));
    expect(
      screen.getByText(`${STRINGS.player.shuffleOffLabel} · ${STRINGS.player.repeatAllLabel}`),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.repeatButton('all')));
    expect(
      screen.getByText(`${STRINGS.player.shuffleOffLabel} · ${STRINGS.player.repeatOneLabel}`),
    ).toBeTruthy();

    // Seek via SeekBar layout + responder touch
    const seekBar = screen.getByLabelText(STRINGS.accessibility.seekBar);
    await fireEvent(seekBar, 'layout', { nativeEvent: { layout: { width: 200 } } });
    await fireEvent(seekBar, 'responderGrant', { nativeEvent: { locationX: 100 } });
    await fireEvent(seekBar, 'responderRelease');
    expect(usePlaybackStore.getState().positionMs).toBe(90_000);

    // Toggle to queue view
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.toggleQueueView));
    expect(screen.getByText(STRINGS.player.queueTitle)).toBeTruthy();

    // Move Second Song up to index 0
    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.moveQueueTrackUp('Second Song')),
    );
    expect(usePlaybackStore.getState().queue.map((t) => t.id)).toEqual(['trk_2', 'trk_1']);
    expect(usePlaybackStore.getState().currentIndex).toBe(1);

    // Remove Second Song from queue
    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.removeQueueTrack('Second Song')),
    );
    expect(usePlaybackStore.getState().queue.map((t) => t.id)).toEqual(['trk_1']);
    expect(usePlaybackStore.getState().currentIndex).toBe(0);
  });

  it('toggles favorite, opens playlist picker, and shows dismissible library feedback', async () => {
    const toggleFavoriteSpy = jest.fn(async () => true);
    const addTrackSpy = jest.fn(async () => {
      useLibraryStore.setState({ statusMessage: STRINGS.playlists.addedToPlaylist('Yolculuk') });
      return true;
    });
    useLibraryStore.setState({
      playlists: [
        {
          id: 'pl_1',
          name: 'Yolculuk',
          description: null,
          trackCount: 0,
          createdAt: '2026-12-06T00:00:00Z',
          updatedAt: '2026-12-06T00:00:00Z',
        },
      ],
      toggleFavorite: toggleFavoriteSpy,
      addTrackToPlaylist: addTrackSpy,
    });

    await usePlaybackStore.getState().playTrack(TRACK_1, [TRACK_1]);
    await render(<PlayerScreen />);

    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.toggleFavoriteButton('First Song', false)),
    );
    expect(toggleFavoriteSpy).toHaveBeenCalledWith('trk_1');

    await fireEvent.press(
      screen.getByLabelText(STRINGS.accessibility.addToPlaylistButton('First Song')),
    );
    expect(await screen.findByText(STRINGS.playlists.pickerTitle)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Yolculuk'));
    expect(addTrackSpy).toHaveBeenCalledWith('pl_1', 'trk_1');
    expect(await screen.findByText(STRINGS.playlists.addedToPlaylist('Yolculuk'))).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.dismissBanner));
    expect(screen.queryByText(STRINGS.playlists.addedToPlaylist('Yolculuk'))).toBeNull();
  });

  it('supports quick skip -10s/+10s, playback speed modal, sleep timer modal, and saving queue to playlist', async () => {
    await usePlaybackStore.getState().playTrack(TRACK_1, [TRACK_1, TRACK_2]);
    usePlaybackStore.setState({ positionMs: 30_000, durationMs: 180_000 });

    await render(<PlayerScreen />);

    // Next-up preview
    expect(screen.getByText(STRINGS.player.upNextLabel('Second Song'))).toBeTruthy();

    // Quick skip +10s / -10s
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.seekForwardButton));
    expect(usePlaybackStore.getState().positionMs).toBe(40_000);
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.seekBackwardButton));
    expect(usePlaybackStore.getState().positionMs).toBe(30_000);

    // Playback speed modal -> select 1.5x
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.playbackSpeedButton(1)));
    expect(screen.getByText(STRINGS.player.speedModalTitle)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.playbackSpeedOption(1.5)));
    expect(usePlaybackStore.getState().playbackRate).toBe(1.5);

    // Sleep timer modal -> select end of track
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.sleepTimerButton));
    expect(screen.getByText(STRINGS.player.sleepTimerModalTitle)).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText(
        STRINGS.accessibility.sleepTimerOption(STRINGS.player.sleepTimerEndOfTrackOption),
      ),
    );
    expect(usePlaybackStore.getState().sleepTimerMode).toBe('end_of_track');
    expect(screen.getByText(STRINGS.player.sleepTimerEndOfTrackBadge)).toBeTruthy();

    // Save queue to playlist from queue view
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.toggleQueueView));
    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.saveQueueAsPlaylistButton));
    expect(await screen.findByText(STRINGS.playlists.pickerTitle)).toBeTruthy();
    expect(screen.getByText('2 parça')).toBeTruthy();

    await act(async () => {
      usePlaybackStore.getState().cancelSleepTimer();
    });
  });
});
