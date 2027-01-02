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
  resolveTrackCanonicalSourceUrl,
  resolveTrackStreamUrl,
} from '@/providers/catalogTrackMapper';
import { createEphemeralStreamTrack } from '@/providers/directAudioUrlProvider';
import {
  clearExtractedStreamCache,
  type NativeExtractorBridge,
} from '@/providers/nativeExtractorBridge';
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
    setPlaybackRate: jest.fn(),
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

function createMockNativeExtractor(
  overrides: Partial<NativeExtractorBridge> = {},
): NativeExtractorBridge {
  return {
    isAvailable: jest.fn(() => true),
    extractAudioStream: jest.fn(async (url: string) => {
      if (url.includes('youtube.com')) {
        return {
          ok: true,
          serviceKey: 'youtube',
          contentId: 'dQw4w9WgXcQ',
          canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          title: 'Baris Manco - Donence',
          artist: 'Baris Manco Official',
          thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
          durationMs: 245_000,
          streamUrl: 'https://rr1.example-media.net/videoplayback?itag=140&expire=1900000000',
          mimeType: 'audio/mp4',
          bitrateKbps: 128,
          deliveryMethod: 'PROGRESSIVE_HTTP',
          expiresAtIso: '2030-03-17T17:46:40.000Z',
          errorCode: null,
          errorMessage: null,
        };
      }
      if (url.includes('soundcloud.com')) {
        return {
          ok: true,
          serviceKey: 'soundcloud',
          contentId: 'demo-artist/anadolu',
          canonicalUrl: 'https://soundcloud.com/demo-artist/anadolu',
          title: 'Anadolu Synth',
          artist: 'Demo Artist',
          thumbnailUrl: 'https://i1.sndcdn.com/artworks-demo.jpg',
          durationMs: 198_000,
          streamUrl: 'https://cf-media.sndcdn.com/audio/anadolu.mp3',
          mimeType: 'audio/mpeg',
          bitrateKbps: 128,
          deliveryMethod: 'PROGRESSIVE_HTTP',
          expiresAtIso: null,
          errorCode: null,
          errorMessage: null,
        };
      }
      if (url.includes('bandcamp.com')) {
        return {
          ok: true,
          serviceKey: 'bandcamp',
          contentId: 'https://indie.bandcamp.com/track/night-drive',
          canonicalUrl: 'https://indie.bandcamp.com/track/night-drive',
          title: 'Night Drive',
          artist: 'Indie Band',
          thumbnailUrl: 'https://f4.bcbits.com/img/a12345_10.jpg',
          durationMs: 210_000,
          streamUrl: 'https://t4.bcbits.com/stream/night-drive.mp3',
          mimeType: 'audio/mpeg',
          bitrateKbps: 128,
          deliveryMethod: 'PROGRESSIVE_HTTP',
          expiresAtIso: null,
          errorCode: null,
          errorMessage: null,
        };
      }
      return {
        ok: false,
        serviceKey: null,
        contentId: null,
        canonicalUrl: null,
        title: null,
        artist: null,
        thumbnailUrl: null,
        durationMs: null,
        streamUrl: null,
        mimeType: null,
        bitrateKbps: null,
        deliveryMethod: null,
        expiresAtIso: null,
        errorCode: 'UNSUPPORTED_PROVIDER',
        errorMessage: 'Unsupported',
      };
    }),
    searchStreams: jest.fn(async (_query, serviceKey) => {
      if (serviceKey === 'youtube') {
        return {
          ok: true,
          serviceKey: 'youtube',
          items: [
            {
              serviceKey: 'youtube',
              contentId: 'dQw4w9WgXcQ',
              url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
              title: 'Baris Manco - Donence',
              artist: 'Baris Manco Official',
              thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
              durationMs: 245_000,
            },
          ],
          errorCode: null,
          errorMessage: null,
        };
      }
      if (serviceKey === 'soundcloud') {
        return {
          ok: true,
          serviceKey: 'soundcloud',
          items: [
            {
              serviceKey: 'soundcloud',
              contentId: 'demo-artist/anadolu',
              url: 'https://soundcloud.com/demo-artist/anadolu',
              title: 'Anadolu Synth',
              artist: 'Demo Artist',
              thumbnailUrl: 'https://i1.sndcdn.com/artworks-demo.jpg',
              durationMs: 198_000,
            },
          ],
          errorCode: null,
          errorMessage: null,
        };
      }
      return { ok: true, serviceKey, items: [], errorCode: null, errorMessage: null };
    }),
    ...overrides,
  };
}

describe('Phase 5 in-app audio extractors, multi-platform search, and native playback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearProviderDiagnostics();
    clearExtractedStreamCache();
    usePlaybackStore.getState().disposePlayback();
    usePlaybackStore.setState({
      originalQueue: [],
      queue: [],
      currentIndex: -1,
      currentTrack: null,
      isPlaying: false,
      isLoaded: false,
      isResolvingStream: false,
      positionMs: 0,
      durationMs: 0,
      isShuffleEnabled: false,
      repeatMode: 'off',
      errorMessage: null,
    });
  });

  it('registers all 8 providers with direct in-app playback enabled and zero official external redirects', () => {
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
      const caps = provider.getCapabilities();
      expect(caps.canPlayDirectStream).toBe(true);
      expect(caps.canUseOfficialPlayback).toBe(false);
      expect(caps.canDownloadAuthorizedMedia).toBe(false);
    }
  });

  it('extracts audio streams for YouTube, SoundCloud, Dailymotion (HLS audio-only), Bandcamp, and HTML og:audio without external redirects', async () => {
    const extractorBridge = createMockNativeExtractor();

    // 1. YouTube extraction via native extractor
    const yt = await resolveMediaSourceUrl('https://youtu.be/dQw4w9WgXcQ?t=42', {
      extractorBridge,
    });
    expect(yt).toMatchObject({
      ok: true,
      providerId: 'youtube_official',
      providerContentId: 'dQw4w9WgXcQ',
      playbackMode: 'extracted_stream',
      officialExternalUrl: null,
      streamUrl: 'https://rr1.example-media.net/videoplayback?itag=140&expire=1900000000',
      title: 'Baris Manco - Donence',
      artist: 'Baris Manco Official',
      durationMs: 245_000,
    });
    expect(canSaveProviderResultToLibrary(yt)).toBe(true);

    // Redirect hijack on YouTube oEmbed fallback must be blocked when native extractor is unavailable
    const unavailableBridge = createMockNativeExtractor({ isAvailable: () => false });
    const hijackedFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://evil.example.org/fake-oembed.json',
      text: async () => JSON.stringify({ title: 'Spoofed Title' }),
    })) as unknown as typeof fetch;
    const hijacked = await resolveMediaSourceUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ', {
      fetchFn: hijackedFetch,
      extractorBridge: unavailableBridge,
    });
    expect(hijacked.ok).toBe(false);
    expect(hijacked.officialExternalUrl).toBeNull();
    expect(hijacked.title).not.toBe('Spoofed Title');
    expect(hijacked.errorCode).toBe('BLOCKED_HOST');

    // 2. SoundCloud extraction via native extractor
    const sc = await resolveMediaSourceUrl('https://m.soundcloud.com/demo-artist/anadolu', {
      extractorBridge,
    });
    expect(sc).toMatchObject({
      ok: true,
      providerId: 'soundcloud_official',
      providerContentId: 'demo-artist/anadolu',
      playbackMode: 'extracted_stream',
      officialExternalUrl: null,
      streamUrl: 'https://cf-media.sndcdn.com/audio/anadolu.mp3',
      durationMs: 198_000,
    });
    expect(canSaveProviderResultToLibrary(sc)).toBe(true);

    // 3. Dailymotion pure-JS extraction: metadata JSON -> master HLS -> audio-only HLS variant
    const dmFetch: typeof fetch = jest.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.includes('/player/metadata/video/x8abc12')) {
        return {
          ok: true,
          status: 200,
          url: target,
          text: async (): Promise<string> =>
            JSON.stringify({
              id: 'x8abc12',
              title: 'Acoustic Live Session',
              duration: 215,
              owner: { screenname: 'Studio Channel' },
              posters: { '720': 'https://s1.dmcdn.net/v/demo/x720' },
              qualities: {
                auto: [
                  {
                    type: 'application/vnd.apple.mpegurl',
                    url: 'https://vod.dmcdn.net/manifest/x8abc12.m3u8?auth=1900000000-abc',
                  },
                ],
              },
            }),
        };
      }
      if (target.includes('x8abc12.m3u8')) {
        return {
          ok: true,
          status: 200,
          url: target,
          headers: { get: (): string => 'application/vnd.apple.mpegurl' },
          text: async (): Promise<string> =>
            [
              '#EXTM3U',
              '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",NAME="Main",DEFAULT=YES,URI="audio/track_128k.m3u8?auth=1900000000-abc"',
              '#EXT-X-STREAM-INF:BANDWIDTH=800000,AUDIO="aac"',
              'video/480p.m3u8',
            ].join('\n'),
        };
      }
      return { ok: false, status: 404, url: target, text: async (): Promise<string> => '' };
    }) as unknown as typeof fetch;

    const dm = await resolveMediaSourceUrl('https://dai.ly/x8abc12', { fetchFn: dmFetch });
    expect(dm).toMatchObject({
      ok: true,
      providerId: 'dailymotion_official',
      providerContentId: 'x8abc12',
      playbackMode: 'extracted_stream',
      officialExternalUrl: null,
      title: 'Acoustic Live Session',
      artist: 'Studio Channel',
      durationMs: 215_000,
      streamUrl: 'https://vod.dmcdn.net/manifest/audio/track_128k.m3u8?auth=1900000000-abc',
      expiresAt: '2030-03-17T17:46:40.000Z',
    });
    expect(canSaveProviderResultToLibrary(dm)).toBe(true);

    // 4. Bandcamp extraction via universal native extractor
    const bc = await resolveMediaSourceUrl('https://indie.bandcamp.com/track/night-drive', {
      extractorBridge,
    });
    expect(bc).toMatchObject({
      ok: true,
      providerId: 'oembed_catalog',
      title: 'Night Drive',
      artist: 'Indie Band',
      playbackMode: 'extracted_stream',
      streamUrl: 'https://t4.bcbits.com/stream/night-drive.mp3',
    });

    // 5. Generic HTML page with embedded <audio> / og:audio tag
    const htmlAudioFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://indie-radio.example.org/session/1',
      headers: { get: () => 'text/html' },
      text: async () => `
        <html><head>
          <meta property="og:title" content="Midnight Acoustic" />
          <meta property="og:site_name" content="Indie Radio" />
          <meta property="og:audio" content="https://cdn.example.org/streams/midnight.mp3" />
        </head></html>`,
    })) as unknown as typeof fetch;

    const htmlAudio = await resolveMediaSourceUrl('https://indie-radio.example.org/session/1', {
      fetchFn: htmlAudioFetch,
      extractorBridge: unavailableBridge,
    });
    expect(htmlAudio).toMatchObject({
      ok: true,
      providerId: 'oembed_catalog',
      title: 'Midnight Acoustic',
      playbackMode: 'extracted_stream',
      officialExternalUrl: null,
      streamUrl: 'https://cdn.example.org/streams/midnight.mp3',
    });

    // 6. Page without any extractable audio returns STREAM_UNAVAILABLE (never official_external)
    const noAudioFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://blog.example.org/article',
      headers: { get: () => 'text/html' },
      text: async () =>
        '<html><head><title>Plain Text Article</title></head><body>Hi</body></html>',
    })) as unknown as typeof fetch;

    const noAudio = await resolveMediaSourceUrl('https://blog.example.org/article', {
      fetchFn: noAudioFetch,
      extractorBridge: unavailableBridge,
    });
    expect(noAudio).toMatchObject({
      ok: false,
      playbackMode: 'unsupported',
      officialExternalUrl: null,
      streamUrl: null,
      errorCode: 'STREAM_UNAVAILABLE',
    });
  });

  it('searches across YouTube, Dailymotion, SoundCloud, Audius, and Internet Archive and parses RSS feeds', async () => {
    const extractorBridge = createMockNativeExtractor();
    const multiFetch: typeof fetch = jest.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.startsWith('https://api.dailymotion.com/videos')) {
        return {
          ok: true,
          status: 200,
          url: target,
          text: async (): Promise<string> =>
            JSON.stringify({
              list: [
                {
                  id: 'x8abc12',
                  title: 'Dailymotion Jazz Live',
                  'owner.screenname': 'Jazz Club',
                  duration: 200,
                  thumbnail_480_url: 'https://s1.dmcdn.net/v/jazz/x480',
                },
              ],
            }),
        };
      }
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

    const searchRes = await searchOpenMusicCatalogs('jazz', 'all', {
      fetchFn: multiFetch,
      extractorBridge,
    });
    expect(searchRes.errors).toEqual([]);
    expect(searchRes.items.map((item) => item.providerId)).toEqual([
      'youtube_official',
      'dailymotion_official',
      'soundcloud_official',
      'audius_official',
      'internet_archive',
    ]);

    const rss = await resolveMediaSourceUrl('https://podcasts.example.org/music.rss', {
      fetchFn: multiFetch,
    });
    expect(rss).toMatchObject({
      ok: true,
      providerId: 'rss_audio_feed',
      title: 'Indie Radio Show',
      playbackMode: 'authorized_stream',
    });
    expect(rss.items).toHaveLength(2);

    const playableYt = providerResultToPlayableTrack(searchRes.items[0]!);
    expect(playableYt?.playbackMode).toBe('extracted_stream');
    expect(playableYt?.streamUrl).toBeNull();
    await usePlaybackStore.getState().playTrack(playableYt!, [playableYt!], { extractorBridge });
    expect(localPlaybackService.loadQueueAndPlay).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          uri: 'https://rr1.example-media.net/videoplayback?itag=140&expire=1900000000',
          title: 'Baris Manco - Donence',
        }),
      ],
      0,
      'off',
    );
    expect(recordPlayHistory).not.toHaveBeenCalled();
  });

  it('persists YouTube & Dailymotion tracks in SQLite without temporary stream URLs and plays them in OmniMusic player (never Linking.openURL)', async () => {
    const nativeDb = new DatabaseSync(':memory:');
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const extractorBridge = createMockNativeExtractor();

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
        durationMs: 245_000,
        playbackMode: 'extracted_stream',
        officialExternalUrl: null,
        streamUrl: 'https://rr1.example-media.net/videoplayback?itag=140&expire=1900000000',
        expiresAt: '2030-03-17T17:46:40.000Z',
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
          canUseOfficialPlayback: false,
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

      // Temporary stream URL is NEVER written to SQLite
      expect(savedYt.playbackMode).toBe('extracted_stream');
      expect(savedYt.localUri).toBeNull();
      expect(savedYt.streamUrl).toBeUndefined();
      expect(resolveTrackCanonicalSourceUrl(savedYt)).toBe(
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      );

      expect(savedAudius.playbackMode).toBe('authorized_stream');
      expect(resolveTrackStreamUrl(savedAudius)).toBe(
        'https://api.audius.co/v1/tracks/D7KyD/stream?app_name=OmniMusic',
      );

      // Works seamlessly with Favorites and Playlists
      await toggleFavoriteTrack(db, savedYt.id);
      const playlist = await createPlaylist(db, 'Karışık Katalog', null);
      await addTrackToPlaylist(db, playlist.id, savedYt.id);
      await addTrackToPlaylist(db, playlist.id, savedAudius.id);
      const plTracks = await getPlaylistTracks(db, playlist.id);
      expect(plTracks.map((t) => t.id)).toEqual([savedYt.id, savedAudius.id]);

      // Tapping saved YouTube track extracts fresh audio stream and plays inside OmniMusic player!
      await usePlaybackStore.getState().playTrack(savedYt, plTracks, { extractorBridge });
      expect(openUrlSpy).not.toHaveBeenCalled();
      expect(localPlaybackService.loadQueueAndPlay).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            uri: 'https://rr1.example-media.net/videoplayback?itag=140&expire=1900000000',
            title: 'Saved YouTube Song',
          }),
        ],
        0,
        'off',
      );

      // Tapping saved Audius track also plays natively in OmniMusic player
      await usePlaybackStore.getState().playTrack(savedAudius, plTracks, { extractorBridge });
      expect(openUrlSpy).not.toHaveBeenCalled();
      expect(localPlaybackService.loadQueueAndPlay).toHaveBeenLastCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            uri: 'https://api.audius.co/v1/tracks/D7KyD/stream?app_name=OmniMusic',
            title: 'Saved Audius Track',
          }),
        ]),
        expect.any(Number),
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
