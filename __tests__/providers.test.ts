import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { Linking } from 'react-native';

import { STRINGS } from '@/constants/strings';
import { migrateDatabase, type SqlBindValue, type SqlExecutor } from '@/database/migrations';
import {
  addTrackToPlaylist,
  createPlaylist,
  getPlaylistTracks,
} from '@/database/playlistRepository';
import {
  getAllTracks,
  recordPlayHistory,
  toggleFavoriteTrack,
  upsertTracks,
} from '@/database/trackRepository';
import {
  canSaveProviderResultToLibrary,
  providerResultToPlayableTrack,
  providerResultToUpsertTrackInput,
  resolveTrackOfficialExternalUrl,
  resolveTrackStreamUrl,
} from '@/providers/catalogTrackMapper';
import { createEphemeralStreamTrack } from '@/providers/directAudioUrlProvider';
import {
  clearProviderDiagnostics,
  getRecentProviderDiagnostics,
  listMediaProviders,
  resolveMediaSourceUrl,
  searchOpenMusicCatalogs,
} from '@/providers/providerRegistry';
import { redactSensitiveUrl } from '@/providers/urlSecurity';
import { localPlaybackService } from '@/services/playbackService';
import { usePlaybackStore } from '@/store/usePlaybackStore';

jest.mock('@/database/client', () => ({
  runWithDatabase: jest.fn(async (task: (db: unknown) => Promise<unknown>) => task({})),
}));

jest.mock('@/database/settingsRepository', () => ({
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(async () => {}),
}));

jest.mock('@/database/trackRepository', () => {
  const actual = jest.requireActual('@/database/trackRepository');
  return {
    ...actual,
    recordPlayHistory: jest.fn(async () => {}),
    updateTrackDurationIfMissing: jest.fn(async () => {}),
  };
});

jest.mock('@/services/playbackService', () => ({
  localPlaybackService: {
    setStatusListener: jest.fn(),
    setTrackChangedListener: jest.fn(),
    loadQueueAndPlay: jest.fn(async () => {}),
    skipToIndex: jest.fn(),
    syncQueueOrder: jest.fn(),
    appendToQueue: jest.fn(),
    insertInQueue: jest.fn(),
    removeFromQueue: jest.fn(),
    setRepeatMode: jest.fn(),
    updateLockScreenMetadata: jest.fn(),
    play: jest.fn(),
    pause: jest.fn(),
    seekToSeconds: jest.fn(async () => {}),
    dispose: jest.fn(),
  },
}));

function createNodeSqliteAdapter(nativeDb: DatabaseSync): SqlExecutor {
  const toSqliteParams = (params: SqlBindValue[]): SQLInputValue[] =>
    params.map((value) => {
      if (typeof value === 'boolean') {
        return value ? 1 : 0;
      }
      if (value instanceof ArrayBuffer) {
        return new Uint8Array(value);
      }
      return value;
    });

  return {
    async execAsync(source: string): Promise<void> {
      nativeDb.exec(source);
    },
    async runAsync(source: string, params: SqlBindValue[]) {
      const result = nativeDb.prepare(source).run(...toSqliteParams(params));
      return {
        lastInsertRowId: Number(result.lastInsertRowid),
        changes: Number(result.changes),
      };
    },
    async getFirstAsync<T>(source: string, params: SqlBindValue[]): Promise<T | null> {
      const row = nativeDb.prepare(source).get(...toSqliteParams(params));
      return (row as T | undefined) ?? null;
    },
    async getAllAsync<T>(source: string, params: SqlBindValue[]): Promise<T[]> {
      return nativeDb.prepare(source).all(...toSqliteParams(params)) as T[];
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

describe('Phase 5 unified multi-provider adapters and open music catalogs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearProviderDiagnostics();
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

  it('registers all 8 compliant providers with accurate non-downloading capability declarations', () => {
    const providers = listMediaProviders();
    expect(providers.map((p) => p.id)).toEqual([
      'youtube_official',
      'soundcloud_official',
      'dailymotion_official',
      'audius_official',
      'internet_archive',
      'direct_audio_url',
      'rss_audio_feed',
      'oembed_catalog',
    ]);
    for (const provider of providers) {
      expect(provider.getCapabilities().canDownloadAuthorizedMedia).toBe(false);
    }
  });

  it('resolves YouTube, SoundCloud, Dailymotion, and generic oEmbed/OpenGraph pages as saveable official_external catalog entries', async () => {
    const ytFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://www.youtube.com/oembed?format=json',
      text: async () =>
        JSON.stringify({
          title: 'Baris Manco - Donence',
          author_name: 'Baris Manco Official',
          thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        }),
    })) as unknown as typeof fetch;

    const yt = await resolveMediaSourceUrl('https://youtu.be/dQw4w9WgXcQ?t=42', {
      fetchFn: ytFetch,
    });
    expect(yt).toMatchObject({
      ok: true,
      providerId: 'youtube_official',
      providerContentId: 'dQw4w9WgXcQ',
      playbackMode: 'official_external',
      officialExternalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      streamUrl: null,
      title: 'Baris Manco - Donence',
      artist: 'Baris Manco Official',
    });
    expect(canSaveProviderResultToLibrary(yt)).toBe(true);

    // Redirect hijack on YouTube oEmbed must be blocked
    const hijackedFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://evil.example.org/fake-oembed.json',
      text: async () => JSON.stringify({ title: 'Spoofed Title' }),
    })) as unknown as typeof fetch;
    const hijacked = await resolveMediaSourceUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ', {
      fetchFn: hijackedFetch,
    });
    expect(hijacked.title).not.toBe('Spoofed Title');
    expect(hijacked.errorCode).toBe('BLOCKED_HOST');

    // SoundCloud
    const scFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://soundcloud.com/oembed?format=json',
      text: async () =>
        JSON.stringify({
          title: 'Anadolu Synth',
          author_name: 'Demo Artist',
          thumbnail_url: 'https://i1.sndcdn.com/artworks-demo.jpg',
        }),
    })) as unknown as typeof fetch;
    const sc = await resolveMediaSourceUrl('https://m.soundcloud.com/demo-artist/anadolu', {
      fetchFn: scFetch,
    });
    expect(sc).toMatchObject({
      ok: true,
      providerId: 'soundcloud_official',
      providerContentId: 'demo-artist/anadolu',
      playbackMode: 'official_external',
      streamUrl: null,
    });

    // Dailymotion
    const dmFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://www.dailymotion.com/services/oembed?format=json',
      text: async () =>
        JSON.stringify({
          title: 'Acoustic Live Session',
          author_name: 'Studio Channel',
          thumbnail_url: 'https://s1.dmcdn.net/v/demo/x480',
        }),
    })) as unknown as typeof fetch;
    const dm = await resolveMediaSourceUrl('https://dai.ly/x8abc12', { fetchFn: dmFetch });
    expect(dm).toMatchObject({
      ok: true,
      providerId: 'dailymotion_official',
      providerContentId: 'x8abc12',
      playbackMode: 'official_external',
      officialExternalUrl: 'https://www.dailymotion.com/video/x8abc12',
      streamUrl: null,
    });

    // Generic oEmbed + OpenGraph fallback (e.g. Bandcamp / Spotify / Vimeo)
    const ogFetch: typeof fetch = jest.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.includes('/oembed')) {
        return {
          ok: true,
          status: 200,
          url: target,
          text: async (): Promise<string> =>
            JSON.stringify({
              title: 'Midnight Echoes',
              author_name: 'Indie Collective',
              provider_name: 'Vimeo',
              thumbnail_url: 'https://i.vimeocdn.com/video/123.jpg',
            }),
        };
      }
      return {
        ok: true,
        status: 200,
        url: 'https://vimeo.com/123456789',
        headers: { get: (): string => 'text/html; charset=utf-8' },
        text: async (): Promise<string> => `
          <html><head>
            <link rel="alternate" type="application/json+oembed" href="https://vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F123456789" />
            <meta property="og:title" content="Fallback &amp; Title" />
            <meta property="og:site_name" content="Vimeo" />
          </head></html>`,
      };
    }) as unknown as typeof fetch;

    const generic = await resolveMediaSourceUrl('https://vimeo.com/123456789?utm_source=share', {
      fetchFn: ogFetch,
    });
    expect(generic).toMatchObject({
      ok: true,
      providerId: 'oembed_catalog',
      providerContentId: 'https://vimeo.com/123456789',
      title: 'Midnight Echoes',
      artist: 'Indie Collective',
      playbackMode: 'official_external',
      officialExternalUrl: 'https://vimeo.com/123456789',
      streamUrl: null,
    });

    // Pure OpenGraph HTML fallback without oEmbed link
    const pureOgFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://open.spotify.com/track/123456',
      headers: { get: () => 'text/html' },
      text: async () => `
        <html><head>
          <meta property="og:title" content="Sarı Çizmeli Mehmet Ağa" />
          <meta property="og:site_name" content="Spotify" />
          <meta name="music:musician" content="Barış Manço" />
          <meta property="og:image" content="https://i.scdn.co/image/demo" />
        </head></html>`,
    })) as unknown as typeof fetch;

    const spotifyOg = await resolveMediaSourceUrl('https://open.spotify.com/track/123456', {
      fetchFn: pureOgFetch,
    });
    expect(spotifyOg).toMatchObject({
      ok: true,
      providerId: 'oembed_catalog',
      title: 'Sarı Çizmeli Mehmet Ağa',
      artist: 'Barış Manço',
      playbackMode: 'official_external',
    });
    expect(canSaveProviderResultToLibrary(spotifyOg)).toBe(true);
  });

  it('resolves and searches official open APIs (Audius & Internet Archive) and parses RSS audio feeds', async () => {
    const openApiFetch: typeof fetch = jest.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.startsWith('https://api.audius.co/v1/tracks/search')) {
        return {
          ok: true,
          status: 200,
          url: target,
          text: async (): Promise<string> =>
            JSON.stringify({
              data: [
                {
                  id: 'D7KyD',
                  title: 'Anatolian Lo-Fi',
                  duration: 185,
                  is_streamable: true,
                  permalink: '/synth-artist/anatolian-lo-fi',
                  user: { name: 'Synth Artist', handle: 'synthartist' },
                  artwork: { '480x480': 'https://creatornode.audius.co/art.jpg' },
                },
              ],
            }),
        };
      }
      if (target.startsWith('https://api.audius.co/v1/resolve')) {
        return {
          ok: true,
          status: 200,
          url: target,
          text: async (): Promise<string> =>
            JSON.stringify({
              data: {
                id: 'X9Ab2',
                title: 'Direct Audius Track',
                duration: 210,
                is_streamable: true,
                permalink: '/demo/direct-audius-track',
                user: { name: 'Demo Producer' },
              },
            }),
        };
      }
      if (target.startsWith('https://archive.org/advancedsearch.php')) {
        return {
          ok: true,
          status: 200,
          url: target,
          text: async (): Promise<string> =>
            JSON.stringify({
              response: {
                docs: [{ identifier: 'classic-jazz-1950', title: 'Classic Jazz 1950' }],
              },
            }),
        };
      }
      if (target.startsWith('https://archive.org/metadata/classic-jazz-1950')) {
        return {
          ok: true,
          status: 200,
          url: target,
          text: async (): Promise<string> =>
            JSON.stringify({
              metadata: { title: 'Classic Jazz Session', creator: 'Public Domain Trio' },
              files: [
                { name: 'track01.mp3', title: 'Blue Note Live', length: '03:45' },
                { name: 'track02.mp3', title: 'Evening Jam', length: '240' },
                { name: '../../evil.mp3', title: 'Traversal' },
              ],
            }),
        };
      }
      if (target === 'https://podcasts.example.org/music.rss') {
        return {
          ok: true,
          status: 200,
          url: target,
          headers: { get: (): string => 'application/rss+xml' },
          text: async (): Promise<string> => `
            <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
              <channel>
                <title>Indie Radio Show</title>
                <itunes:author>Host DJ</itunes:author>
                <item>
                  <title><![CDATA[Episode 1 &amp; Acoustic]]></title>
                  <itunes:duration>45:10</itunes:duration>
                  <enclosure url="https://cdn.example.org/episodes/ep1.mp3" type="audio/mpeg" />
                </item>
                <item>
                  <title>Insecure Episode</title>
                  <enclosure url="http://127.0.0.1/bad.mp3" type="audio/mpeg" />
                </item>
                <item>
                  <title>Episode 2</title>
                  <itunes:duration>1200</itunes:duration>
                  <enclosure url="https://cdn.example.org/episodes/ep2.mp3" type="audio/mpeg" />
                </item>
              </channel>
            </rss>`,
        };
      }
      return { ok: false, status: 404, url: target, text: async (): Promise<string> => '' };
    }) as unknown as typeof fetch;

    // 1. Unified open catalog search across Audius + Internet Archive
    const searchRes = await searchOpenMusicCatalogs('jazz', 'all', { fetchFn: openApiFetch });
    expect(searchRes.errors).toEqual([]);
    expect(searchRes.items).toHaveLength(2);
    expect(searchRes.items[0]).toMatchObject({
      providerId: 'audius_official',
      providerContentId: 'D7KyD',
      title: 'Anatolian Lo-Fi',
      playbackMode: 'authorized_stream',
      durationMs: 185_000,
      streamUrl: 'https://api.audius.co/v1/tracks/D7KyD/stream?app_name=OmniMusic',
    });
    expect(searchRes.items[1]).toMatchObject({
      providerId: 'internet_archive',
      providerContentId: 'classic-jazz-1950/track01.mp3',
      playbackMode: 'authorized_stream',
      durationMs: 225_000,
      streamUrl: 'https://archive.org/download/classic-jazz-1950/track01.mp3',
    });
    expect(searchRes.items[1]?.items).toHaveLength(2);

    // 2. Direct Audius URL resolution
    const audiusUrl = await resolveMediaSourceUrl('https://audius.co/demo/direct-audius-track', {
      fetchFn: openApiFetch,
    });
    expect(audiusUrl).toMatchObject({
      ok: true,
      providerId: 'audius_official',
      providerContentId: 'X9Ab2',
      playbackMode: 'authorized_stream',
      streamUrl: 'https://api.audius.co/v1/tracks/X9Ab2/stream?app_name=OmniMusic',
    });

    // 3. RSS audio feed parsing skips insecure HTTP/SSRF enclosures cleanly
    const rss = await resolveMediaSourceUrl('https://podcasts.example.org/music.rss', {
      fetchFn: openApiFetch,
    });
    expect(rss).toMatchObject({
      ok: true,
      providerId: 'rss_audio_feed',
      title: 'Indie Radio Show',
      artist: 'Host DJ',
      playbackMode: 'authorized_stream',
    });
    expect(rss.items).toHaveLength(2);
    expect(rss.items?.[0]).toMatchObject({
      title: 'Episode 1 & Acoustic',
      durationMs: 2_710_000,
      streamUrl: 'https://cdn.example.org/episodes/ep1.mp3',
    });

    const playable = providerResultToPlayableTrack(searchRes.items[0]!);
    expect(playable?.playbackMode).toBe('authorized_stream');
    await usePlaybackStore.getState().playTrack(playable!, [playable!]);
    expect(localPlaybackService.loadQueueAndPlay).toHaveBeenCalledTimes(1);
    expect(recordPlayHistory).not.toHaveBeenCalled();
  });

  it('persists multi-provider catalog tracks in real SQLite without storing signed URLs and dispatches native vs official playback', async () => {
    const nativeDb = new DatabaseSync(':memory:');
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValueOnce(undefined);

    try {
      const db = createNodeSqliteAdapter(nativeDb);
      await migrateDatabase(db);

      const ytInput = providerResultToUpsertTrackInput({
        ok: true,
        providerId: 'youtube_official',
        providerName: STRINGS.providers.youtube.name,
        providerContentId: 'dQw4w9WgXcQ',
        normalizedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        title: 'Saved YouTube Song',
        artist: 'YT Artist',
        thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        durationMs: null,
        playbackMode: 'official_external',
        officialExternalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        streamUrl: null,
        expiresAt: null,
        policySummary: '',
        reason: null,
        errorCode: null,
        httpStatus: 200,
        capabilities: {
          canResolveMetadata: true,
          canUseOfficialPlayback: true,
          canPlayDirectStream: false,
          canDownloadAuthorizedMedia: false,
          requiresUserAuthentication: false,
        },
      });

      const audiusInput = providerResultToUpsertTrackInput({
        ok: true,
        providerId: 'audius_official',
        providerName: STRINGS.providers.audius.name,
        providerContentId: 'D7KyD',
        normalizedUrl: 'https://audius.co/artist/song',
        title: 'Saved Audius Track',
        artist: 'Audius Creator',
        thumbnailUrl: null,
        durationMs: 185_000,
        playbackMode: 'authorized_stream',
        officialExternalUrl: 'https://audius.co/artist/song',
        streamUrl: 'https://api.audius.co/v1/tracks/D7KyD/stream?app_name=OmniMusic',
        expiresAt: null,
        policySummary: '',
        reason: null,
        errorCode: null,
        httpStatus: 200,
        capabilities: {
          canResolveMetadata: true,
          canUseOfficialPlayback: true,
          canPlayDirectStream: true,
          canDownloadAuthorizedMedia: false,
          requiresUserAuthentication: false,
        },
      });

      expect(ytInput).not.toBeNull();
      expect(audiusInput).not.toBeNull();

      const saved = await upsertTracks(db, [ytInput!, audiusInput!], '2026-12-06T12:00:00Z');
      expect(saved).toHaveLength(2);

      const stored = await getAllTracks(db);
      const savedYt = stored.find((t) => t.providerId === 'youtube_official')!;
      const savedAudius = stored.find((t) => t.providerId === 'audius_official')!;

      expect(savedYt.playbackMode).toBe('official_external');
      expect(savedYt.localUri).toBeNull();
      expect(resolveTrackOfficialExternalUrl(savedYt)).toBe(
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      );

      expect(savedAudius.playbackMode).toBe('authorized_stream');
      expect(savedAudius.localUri).toBeNull();
      expect(resolveTrackStreamUrl(savedAudius)).toBe(
        'https://api.audius.co/v1/tracks/D7KyD/stream?app_name=OmniMusic',
      );

      // Saved catalog tracks work seamlessly with Favorites and Playlists
      await toggleFavoriteTrack(db, savedYt.id);
      const playlist = await createPlaylist(db, 'Karışık Katalog', null);
      await addTrackToPlaylist(db, playlist.id, savedYt.id);
      await addTrackToPlaylist(db, playlist.id, savedAudius.id);
      const plTracks = await getPlaylistTracks(db, playlist.id);
      expect(plTracks.map((t) => t.id)).toEqual([savedYt.id, savedAudius.id]);

      // Tapping saved official_external track opens canonical HTTPS URL via Linking.openURL
      await usePlaybackStore.getState().playTrack(savedYt, plTracks);
      expect(openUrlSpy).toHaveBeenCalledWith('https://www.youtube.com/watch?v=dQw4w9WgXcQ');

      // Tapping saved Audius track resolves on-demand stream URL and plays natively in background
      await usePlaybackStore.getState().playTrack(savedAudius, plTracks);
      expect(localPlaybackService.loadQueueAndPlay).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            uri: 'https://api.audius.co/v1/tracks/D7KyD/stream?app_name=OmniMusic',
            title: 'Saved Audius Track',
          }),
        ],
        0,
        'off',
      );
    } finally {
      openUrlSpy.mockRestore();
      nativeDb.close();
    }
  });

  it('resolves authorized direct HTTPS audio URLs, enforces signed URL expiration, and redacts sensitive URLs', async () => {
    const fixedNowMs = Date.parse('2026-12-06T12:00:00Z');
    const futureEpochSec = Math.floor(Date.parse('2026-12-06T14:00:00Z') / 1000);
    const pastEpochSec = Math.floor(Date.parse('2026-12-06T10:00:00Z') / 1000);

    const resolved = await resolveMediaSourceUrl(
      `https://cdn.example.org/audio/Artist%20Name%20-%20Night%20Track.mp3?token=secret123&Expires=${futureEpochSec}`,
      { nowMs: fixedNowMs },
    );

    expect(resolved).toMatchObject({
      ok: true,
      providerId: 'direct_audio_url',
      playbackMode: 'authorized_stream',
      title: 'Night Track',
      artist: 'Artist Name',
      expiresAt: '2026-12-06T14:00:00.000Z',
    });
    // Direct audio URLs are ephemeral and never persisted to SQLite
    expect(canSaveProviderResultToLibrary(resolved)).toBe(false);

    const events = getRecentProviderDiagnostics();
    expect(events).toHaveLength(1);
    expect(events[0]?.redactedUrl).toContain('token=REDACTED');
    expect(events[0]?.redactedUrl).not.toContain('secret123');

    const streamTrack = createEphemeralStreamTrack(resolved);
    expect(streamTrack?.expiresAt).toBe('2026-12-06T14:00:00.000Z');

    const expiredUnix = await resolveMediaSourceUrl(
      `https://cdn.example.org/audio/Old.mp3?Expires=${pastEpochSec}`,
      { nowMs: fixedNowMs },
    );
    expect(expiredUnix).toMatchObject({
      ok: false,
      errorCode: 'URL_EXPIRED',
      reason: STRINGS.providers.errors.URL_EXPIRED,
    });

    await usePlaybackStore
      .getState()
      .playTrack({ ...streamTrack!, expiresAt: '2020-01-01T00:00:00.000Z' });
    expect(usePlaybackStore.getState().errorMessage).toBe(STRINGS.providers.errors.URL_EXPIRED);

    expect(
      redactSensitiveUrl(
        'https://user:pass@cdn.example.org/track.mp3?X-Amz-Signature=deadbeef&format=mp3#access_token=leak',
      ),
    ).toBe('https://cdn.example.org/track.mp3?X-Amz-Signature=REDACTED&format=mp3');
  });
});
