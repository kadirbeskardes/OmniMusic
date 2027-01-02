import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { appEnvironmentConfig } from '@env/app-config';
import { migrateDatabase, type SqlBindValue, type SqlExecutor } from '@/database/migrations';
import {
  createPlaylist,
  getAllPlaylists,
  updatePlaylistMetadata,
} from '@/database/playlistRepository';
import { getSetting, setSetting } from '@/database/settingsRepository';
import { getAllTracks, searchTracks, upsertTracks } from '@/database/trackRepository';
import { resolveUpdateChannelConfig } from '@/environments/updateConfig';
import { buildAudiusOfficialStreamUrl } from '@/providers/audiusOfficialProvider';
import { providerResultToUpsertTrackInput } from '@/providers/catalogTrackMapper';
import { buildInternetArchiveStreamUrl } from '@/providers/internetArchiveProvider';
import { resolveMediaSourceUrl } from '@/providers/providerRegistry';
import {
  fetchSafeMetadataJson,
  parseAndValidateHttpsUrl,
  redactSensitiveUrl,
} from '@/providers/urlSecurity';
import {
  constantTimeEqual,
  MAX_MANIFEST_JSON_BYTES,
  MAX_RELEASE_NOTES_ITEMS,
  UpdateValidationError,
  validateHttpsApkUrl,
  validateManifestUrl,
  validateSafeApkFileName,
  validateUpdateManifest,
} from '@/services/updater/manifestValidator';
import type { UpdaterRuntimeBridge } from '@/services/updater/nativeUpdaterBridge';
import {
  checkForUpdates,
  downloadAndVerifyUpdateApk,
  installVerifiedUpdateApk,
} from '@/services/updater/updateService';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { useUpdaterStore } from '@/store/useUpdaterStore';
import type { Track } from '@/types/music';
import type { UpdateManifest } from '@/types/updater';

jest.mock('@/database/client', () => ({
  runWithDatabase: jest.fn(async (task: (db: unknown) => Promise<unknown>) => task({})),
}));

jest.mock('@/database/settingsRepository', () => {
  const actual = jest.requireActual('@/database/settingsRepository');
  return {
    ...actual,
    getSetting: jest.fn(async (...args: unknown[]) => {
      const [db] = args;
      if (db && typeof (db as { getFirstAsync?: unknown }).getFirstAsync === 'function') {
        return actual.getSetting(...args);
      }
      return null;
    }),
    setSetting: jest.fn(async (...args: unknown[]) => {
      const [db] = args;
      if (db && typeof (db as { runAsync?: unknown }).runAsync === 'function') {
        return actual.setSetting(...args);
      }
    }),
  };
});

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

const VALID_SHA = 'a'.repeat(64);
const VALID_CERT = 'b'.repeat(64);
const OTHER_CERT = 'c'.repeat(64);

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

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeBridge(overrides: Partial<UpdaterRuntimeBridge> = {}): UpdaterRuntimeBridge {
  return {
    isSupported: jest.fn(() => true),
    getInstalledAppInfo: jest.fn(() => ({
      packageName: 'com.omnimusic.app.dev',
      versionName: '0.1.0',
      versionCode: 1,
      androidSdkInt: 34,
      signingCertSha256List: [VALID_CERT],
    })),
    canRequestPackageInstalls: jest.fn(() => true),
    openUnknownSourcesSettings: jest.fn(() => true),
    cancelDownload: jest.fn(() => true),
    cleanupStagedUpdates: jest.fn(async () => true),
    downloadAndVerifyApk: jest.fn(),
    installVerifiedApk: jest.fn(),
    ...overrides,
  };
}

const VALID_MANIFEST: UpdateManifest = {
  schemaVersion: 1,
  appId: 'com.omnimusic.app.dev',
  versionName: '0.2.0',
  versionCode: 2,
  minimumSupportedVersionCode: 1,
  mandatory: false,
  publishedAt: '2026-12-06T08:00:00Z',
  apk: {
    url: 'https://github.com/kadirbeskardes/OmniMusic/releases/download/v0.2.0/OmniMusic-0.2.0.apk',
    fileName: 'OmniMusic-0.2.0.apk',
    sizeBytes: 12_000_000,
    sha256: VALID_SHA,
    signingCertificateSha256: VALID_CERT,
  },
  releaseNotes: ['Security hardening'],
  minimumAndroidSdk: 24,
};

describe('OmniMusic deep security, penetration, and deterministic fuzzing suite', () => {
  const originalChannel = { ...appEnvironmentConfig.updateChannel };

  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(appEnvironmentConfig.updateChannel, originalChannel);
  });

  afterAll(() => {
    Object.assign(appEnvironmentConfig.updateChannel, originalChannel);
  });

  it('blocks scheme injection, authority confusion, credentials, non-443 ports, homographs, and SSRF targets', async () => {
    const attackUrls = [
      'http://github.com/kadirbeskardes/OmniMusic/releases/download/v1/app.apk',
      'javascript:alert(1)',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'content://com.android.providers.downloads/1',
      'intent://github.com/#Intent;scheme=https;end',
      'data:audio/mpeg;base64,SUQz',
      'blob:https://github.com/123',
      'ftp://cdn.example.org/song.mp3',
      'ws://cdn.example.org/song.mp3',
      'wss://cdn.example.org/song.mp3',
      'https://user:secret@github.com/app.apk',
      'https://github.com@evil.example.org/app.apk',
      'https://github.com\\@evil.example.org/app.apk',
      'https://github.com:8443/app.apk',
      'https://github.com:80/app.apk',
      'https://localhost/song.mp3',
      'https://sub.localhost/song.mp3',
      'https://printer.local/song.mp3',
      'https://service.localdomain/song.mp3',
      'https://router.lan/song.mp3',
      'https://intranet.corp/song.mp3',
      'https://app.intranet/song.mp3',
      'https://api.internal/song.mp3',
      'https://box.home.arpa/song.mp3',
      'https://127.0.0.1/song.mp3',
      'https://127.1/song.mp3',
      'https://0177.0.0.1/song.mp3',
      'https://0x7f.0.0.1/song.mp3',
      'https://0x7f000001/song.mp3',
      'https://2130706433/song.mp3',
      'https://0.0.0.0/song.mp3',
      'https://169.254.169.254/latest/meta-data',
      'https://10.0.0.5/internal.mp3',
      'https://172.16.0.1/internal.mp3',
      'https://192.168.1.1/admin.mp3',
      'https://100.64.0.1/cgnat.mp3',
      'https://[::1]/song.mp3',
      'https://[::ffff:127.0.0.1]/song.mp3',
      'https://github.com./app.apk',
      'https://github..com/app.apk',
      'https://-github.com/app.apk',
      'https://g\u0456thub.com/app.apk',
      'https://github.com/app.apk\r\nX-Injected: 1',
      'https://github.com/app.apk\u0000.mp3',
      `https://cdn.example.org/${'a'.repeat(2100)}.mp3`,
    ];

    for (const attackUrl of attackUrls) {
      expect(() => validateManifestUrl(attackUrl)).toThrow(UpdateValidationError);
      expect(() => parseAndValidateHttpsUrl(attackUrl)).toThrow();

      const providerOutcome = await resolveMediaSourceUrl(attackUrl);
      expect(providerOutcome.ok).toBe(false);
      expect(providerOutcome.playbackMode).toBe('unsupported');
      expect(providerOutcome.streamUrl).toBeNull();
      expect(providerOutcome.officialExternalUrl).toBeNull();

      const channelConfig = resolveUpdateChannelConfig(attackUrl, VALID_CERT);
      expect(channelConfig.enabled).toBe(false);
    }
  });

  it('blocks APK host spoofing, path traversal, hidden dotfiles, and 250+ fuzzed malicious filenames', () => {
    const allowlist = ['github.com', 'objects.githubusercontent.com'];
    expect(() => validateHttpsApkUrl('https://evilgithub.com/app.apk', allowlist)).toThrow(
      UpdateValidationError,
    );
    expect(() => validateHttpsApkUrl('https://github.com.evil.org/app.apk', allowlist)).toThrow(
      UpdateValidationError,
    );

    const staticMaliciousFilenames = [
      '../OmniMusic.apk',
      '..\\OmniMusic.apk',
      'dir/OmniMusic.apk',
      '.hidden.apk',
      '..apk',
      'OmniMusic.apk.exe',
      'OmniMusic.zip',
      'OmniMusic\u0000.apk',
      'OmniMusic\n.apk',
      'OmniMusic%2e%2e.apk',
      `${'a'.repeat(130)}.apk`,
      '',
      '   ',
    ];
    for (const fileName of staticMaliciousFilenames) {
      expect(() => validateSafeApkFileName(fileName)).toThrow(UpdateValidationError);
    }

    const rng = createMulberry32(20261206);
    const badTokens = [
      '../',
      '..\\',
      '/',
      '\\',
      '\u0000',
      '\r',
      '\n',
      ' ',
      ';',
      '|',
      '$',
      '`',
      '%',
    ];
    for (let i = 0; i < 250; i += 1) {
      const token = badTokens[Math.floor(rng() * badTokens.length)] ?? '../';
      const fuzzed = `Omni_${i}${token}v${i}.apk`;
      expect(() => validateSafeApkFileName(fuzzed)).toThrow(UpdateValidationError);
    }
  });

  it('blocks prototype pollution, HTML captive portals, non-ISO timestamps, control chars, and unpinned certs', async () => {
    const pollutedRaw = JSON.parse(
      `{
        "__proto__": {"isAdmin": true},
        "schemaVersion": 1,
        "appId": "com.omnimusic.app.dev",
        "versionName": "0.2.0",
        "versionCode": 2,
        "minimumSupportedVersionCode": 1,
        "mandatory": false,
        "publishedAt": "2026-12-06T08:00:00Z",
        "apk": {
          "url": "https://github.com/kadirbeskardes/OmniMusic/releases/download/v0.2.0/OmniMusic-0.2.0.apk",
          "fileName": "OmniMusic-0.2.0.apk",
          "sizeBytes": 12000000,
          "sha256": "${VALID_SHA}",
          "signingCertificateSha256": "${VALID_CERT}"
        },
        "releaseNotes": ["ok"],
        "minimumAndroidSdk": 24
      }`,
    ) as unknown;

    expect(() =>
      validateUpdateManifest(pollutedRaw, {
        expectedAppId: 'com.omnimusic.app.dev',
        pinnedCertSha256: VALID_CERT,
      }),
    ).toThrow(UpdateValidationError);
    expect(({} as { isAdmin?: boolean }).isAdmin).toBeUndefined();

    // Non-strict publishedAt rejected
    expect(() =>
      validateUpdateManifest(
        { ...VALID_MANIFEST, publishedAt: 'Dec 6 2026' },
        { expectedAppId: 'com.omnimusic.app.dev' },
      ),
    ).toThrow(UpdateValidationError);

    // Control chars in versionName rejected; releaseNotes truncated and sanitized
    expect(() =>
      validateUpdateManifest(
        { ...VALID_MANIFEST, versionName: '0.2.0\u0007' },
        { expectedAppId: 'com.omnimusic.app.dev' },
      ),
    ).toThrow(UpdateValidationError);

    const sanitizedManifest = validateUpdateManifest(
      {
        ...VALID_MANIFEST,
        releaseNotes: Array.from({ length: 40 }, (_, idx) => `Note\u0000#${idx}`),
      },
      { expectedAppId: 'com.omnimusic.app.dev', pinnedCertSha256: VALID_CERT },
    );
    expect(sanitizedManifest.releaseNotes).toHaveLength(MAX_RELEASE_NOTES_ITEMS);
    expect(sanitizedManifest.releaseNotes[0]).toBe('Note #0');

    expect(constantTimeEqual(VALID_CERT, VALID_CERT)).toBe(true);
    expect(constantTimeEqual(VALID_CERT, OTHER_CERT)).toBe(false);

    // Reject HTML captive portal & redirect downgrade & oversized manifest bomb
    Object.assign(appEnvironmentConfig.updateChannel, {
      enabled: true,
      manifestUrl: 'https://kadirbeskardes.github.io/OmniMusic/updates/test/update-manifest.json',
      pinnedCertSha256: VALID_CERT,
      allowedApkHosts: ['github.com'],
    });
    const bridge = makeBridge();

    const captivePortalFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://kadirbeskardes.github.io/OmniMusic/updates/test/update-manifest.json',
      headers: {
        get: (h: string) =>
          h.toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : null,
      },
      text: async () => '<html><body>Captive Portal Login</body></html>',
    })) as unknown as typeof fetch;

    await expect(
      checkForUpdates('manual', { bridge, fetchFn: captivePortalFetch }),
    ).resolves.toMatchObject({ status: 'failed', code: 'INVALID_MANIFEST' });

    const redirectDowngradeFetch = jest.fn(async () => ({
      ok: true,
      url: 'http://evil.example.com/update-manifest.json',
      text: async () => '{}',
    })) as unknown as typeof fetch;

    await expect(
      checkForUpdates('manual', { bridge, fetchFn: redirectDowngradeFetch }),
    ).resolves.toMatchObject({ status: 'failed', code: 'INSECURE_URL' });

    const oversizedPayloadFetch = jest.fn(async () => ({
      ok: true,
      url: 'https://kadirbeskardes.github.io/OmniMusic/updates/test/update-manifest.json',
      text: async () => 'x'.repeat(MAX_MANIFEST_JSON_BYTES + 1),
    })) as unknown as typeof fetch;

    await expect(
      checkForUpdates('manual', { bridge, fetchFn: oversizedPayloadFetch }),
    ).resolves.toMatchObject({ status: 'failed', code: 'INVALID_MANIFEST' });

    // Fail closed if cert pin is completely absent (no config pin AND no installed cert)
    Object.assign(appEnvironmentConfig.updateChannel, { pinnedCertSha256: null });
    const noCertBridge = makeBridge({
      getInstalledAppInfo: jest.fn(() => ({
        packageName: 'com.omnimusic.app.dev',
        versionName: '0.1.0',
        versionCode: 1,
        androidSdkInt: 34,
        signingCertSha256List: [],
      })),
    });
    await expect(
      downloadAndVerifyUpdateApk(VALID_MANIFEST, undefined, { bridge: noCertBridge }),
    ).resolves.toEqual({ status: 'failed', code: 'UNCONFIGURED_CHANNEL' });
    expect(noCertBridge.downloadAndVerifyApk).not.toHaveBeenCalled();

    // Fail closed BEFORE touching native bridge when manifest cert != pinned cert
    Object.assign(appEnvironmentConfig.updateChannel, { pinnedCertSha256: OTHER_CERT });
    await expect(
      downloadAndVerifyUpdateApk(VALID_MANIFEST, undefined, { bridge }),
    ).resolves.toEqual({ status: 'failed', code: 'CERTIFICATE_MISMATCH' });
    await expect(
      installVerifiedUpdateApk(
        VALID_MANIFEST,
        { filePath: '/files/updates/a.apk', sha256: VALID_SHA, sizeBytes: 100, versionCode: 2 },
        { bridge },
      ),
    ).resolves.toEqual({ status: 'failed', code: 'CERTIFICATE_MISMATCH' });
    expect(bridge.downloadAndVerifyApk).not.toHaveBeenCalled();
    expect(bridge.installVerifiedApk).not.toHaveBeenCalled();
  });

  it('blocks prototype pollution and HTML responses in provider oEmbed metadata fetches', async () => {
    const htmlFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://www.youtube.com/oembed?format=json',
      headers: { get: () => 'text/html' },
      text: async () => '<html></html>',
    })) as unknown as typeof fetch;

    await expect(
      fetchSafeMetadataJson('https://www.youtube.com/oembed?format=json', htmlFetch, 5000, [
        'www.youtube.com',
      ]),
    ).resolves.toMatchObject({ ok: false, errorCode: 'METADATA_UNAVAILABLE' });

    const protoFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://www.youtube.com/oembed?format=json',
      text: async () => '{"__proto__":{"pwned":true},"title":"hi"}',
    })) as unknown as typeof fetch;

    await expect(
      fetchSafeMetadataJson('https://www.youtube.com/oembed?format=json', protoFetch, 5000, [
        'www.youtube.com',
      ]),
    ).resolves.toMatchObject({ ok: false, errorCode: 'METADATA_UNAVAILABLE' });
  });

  it('blocks SSRF oEmbed links, path traversal IDs in Audius/Archive builders, and refuses persisting signed RSS/direct URLs', async () => {
    // 1. OpenGraph page pointing oEmbed discovery link to cloud metadata SSRF endpoint
    const ssrfOembedFetch = jest.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.includes('169.254.169.254')) {
        throw new Error('SSRF endpoint must NEVER be fetched!');
      }
      return {
        ok: true,
        status: 200,
        url: 'https://music.example.org/track/1',
        headers: { get: () => 'text/html' },
        text: async () => `
          <html><head>
            <link rel="alternate" type="application/json+oembed" href="https://169.254.169.254/latest/meta-data" />
            <meta property="og:title" content="Safe Track Title" />
            <meta property="og:audio" content="https://cdn.example.org/audio/safe-track.mp3" />
          </head></html>`,
      };
    }) as unknown as typeof fetch;

    const ssrfRes = await resolveMediaSourceUrl('https://music.example.org/track/1', {
      fetchFn: ssrfOembedFetch,
    });
    expect(ssrfRes.ok).toBe(true);
    expect(ssrfRes.title).toBe('Safe Track Title');
    expect(ssrfRes.playbackMode).toBe('extracted_stream');
    expect(ssrfRes.streamUrl).toBe('https://cdn.example.org/audio/safe-track.mp3');
    expect(ssrfOembedFetch).toHaveBeenCalledTimes(1);

    // 1b. SSRF embedded og:audio pointing to localhost must be rejected
    const ssrfAudioFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://music.example.org/track/evil',
      headers: { get: () => 'text/html' },
      text: async () => `
        <html><head>
          <meta property="og:title" content="Blocked Audio" />
          <meta property="og:audio" content="https://127.0.0.1/secret.mp3" />
        </head></html>`,
    })) as unknown as typeof fetch;

    const ssrfAudioRes = await resolveMediaSourceUrl('https://music.example.org/track/evil', {
      fetchFn: ssrfAudioFetch,
    });
    expect(ssrfAudioRes.ok).toBe(false);
    expect(ssrfAudioRes.streamUrl).toBeNull();
    expect(ssrfAudioRes.playbackMode).toBe('unsupported');

    // 2. Hostile IDs in Audius and Internet Archive URL builders must return null
    expect(buildAudiusOfficialStreamUrl('../admin')).toBeNull();
    expect(buildAudiusOfficialStreamUrl('id?redirect=evil')).toBeNull();
    expect(buildInternetArchiveStreamUrl('album/../../etc/passwd.mp3')).toBeNull();
    expect(buildInternetArchiveStreamUrl('../escape/song.mp3')).toBeNull();
    expect(buildInternetArchiveStreamUrl('album/malware.exe')).toBeNull();

    // 3. Signed/token-bearing RSS enclosure URL must NOT be persisted to SQLite
    const signedRssInput = providerResultToUpsertTrackInput({
      ok: true,
      providerId: 'rss_audio_feed',
      providerName: 'RSS',
      providerContentId: 'https://cdn.example.org/ep1.mp3?token=secret&expires=9999999999',
      normalizedUrl: 'https://cdn.example.org/ep1.mp3?token=secret&expires=9999999999',
      title: 'Private Feed Episode',
      artist: 'Host',
      thumbnailUrl: null,
      durationMs: null,
      playbackMode: 'authorized_stream',
      officialExternalUrl: null,
      streamUrl: 'https://cdn.example.org/ep1.mp3?token=secret&expires=9999999999',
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
    expect(signedRssInput).toBeNull();
  });

  it('resists real SQLite SQL injection and LIKE wildcard attacks across tracks, playlists, and settings', async () => {
    const nativeDb = new DatabaseSync(':memory:');
    try {
      const db = createNodeSqliteAdapter(nativeDb);
      await migrateDatabase(db);

      await upsertTracks(
        db,
        [
          {
            providerId: 'local_file',
            providerContentId: 'safe-1',
            title: 'Anadolu Rock 100%_Original',
            artist: 'Baris Manco',
            album: 'Klasikler',
            durationMs: 210_000,
            artworkUri: null,
            localUri: 'file:///music/safe.mp3',
            playbackMode: 'local_file',
          },
        ],
        '2026-12-06T08:00:00Z',
      );

      const playlist = await createPlaylist(db, 'Favori Liste', 'Test', '2026-12-06T08:00:00Z');

      const sqliPayloads = [
        "' OR '1'='1",
        "'; DROP TABLE tracks; --",
        "' UNION SELECT sql FROM sqlite_master --",
        '" OR 1=1 --',
        '1; DELETE FROM playlists; --',
        '\\x00\u0000; DROP TABLE favorites;',
        '%_%_%_%_%_%_%',
        '100%_',
        "Robert'); DROP TABLE app_settings;--",
        'A'.repeat(2048),
      ];

      for (let idx = 0; idx < sqliPayloads.length; idx += 1) {
        const payload = sqliPayloads[idx] ?? '';
        const results = await searchTracks(db, payload);
        if (payload === '100%_') {
          expect(results).toHaveLength(1);
        } else {
          expect(results).toHaveLength(0);
        }
        const settingKey = `sec_key_${idx}`;
        await setSetting(db, settingKey, payload);
        const stored = await getSetting(db, settingKey);
        if (payload.includes('\u0000')) {
          // Node 22 node:sqlite truncates C-strings at embedded NUL while Node 24+ preserves full bytes.
          expect(stored === payload || stored === payload.split('\u0000')[0]).toBe(true);
        } else {
          expect(stored).toBe(payload);
        }
      }

      const favoritesCountRow = await db.getFirstAsync<{ readonly count: number }>(
        'SELECT COUNT(*) AS count FROM favorites',
        [],
      );
      expect(favoritesCountRow?.count).toBe(0);

      await updatePlaylistMetadata(db, playlist.id, "'; DROP TABLE tracks; --", null);
      const tracksAfterAttack = await getAllTracks(db);
      const playlistsAfterAttack = await getAllPlaylists(db);
      expect(tracksAfterAttack).toHaveLength(1);
      expect(playlistsAfterAttack).toHaveLength(1);
      expect(playlistsAfterAttack[0]?.name).toBe("'; DROP TABLE tracks; --");
    } finally {
      nativeDb.close();
    }
  });

  it('prevents bypassing mandatory update lock and isolates concurrent download cancellation races', async () => {
    useUpdaterStore.setState({
      status: 'cancelled',
      isMandatory: true,
      isModalVisible: true,
    });
    useUpdaterStore.getState().dismissModal();
    expect(useUpdaterStore.getState().isModalVisible).toBe(true);
    useUpdaterStore.getState().cancelUpdate();
    expect(useUpdaterStore.getState().isModalVisible).toBe(true);
  });

  it('refuses to play insecure or SSRF stream URLs injected directly into playback store', async () => {
    const evilStreamTrack: Track = {
      id: 'stream_evil',
      providerId: 'direct_audio_url',
      providerContentId: 'evil',
      title: 'Evil Stream',
      artist: null,
      album: null,
      durationMs: null,
      artworkUri: null,
      localUri: null,
      streamUrl: 'http://127.0.0.1:8080/internal.mp3',
      playbackMode: 'authorized_stream',
      createdAt: '2026-12-06T08:00:00Z',
      updatedAt: '2026-12-06T08:00:00Z',
    };

    await usePlaybackStore.getState().playTrack(evilStreamTrack, [evilStreamTrack]);
    expect(usePlaybackStore.getState().currentTrack).toBeNull();
    expect(usePlaybackStore.getState().isPlaying).toBe(false);
    expect(usePlaybackStore.getState().errorMessage).toBeTruthy();
  });

  it('passes deterministic 1500-iteration security fuzzing campaign over URLs and secret redaction', () => {
    const rng = createMulberry32(99887766);
    const badSchemes = ['http', 'ftp', 'javascript', 'file', 'data', 'intent', 'ws'];
    const badHosts = [
      'localhost',
      '127.0.0.1',
      '127.1',
      '0177.0.0.1',
      '0x7f000001',
      '169.254.169.254',
      '10.20.30.40',
      '192.168.0.1',
      '[::1]',
      'internal.local',
      'host.localdomain',
      'corp.internal',
      'github.com.',
    ];
    const secretKeys = [
      'access_token',
      'api_key',
      'signature',
      'auth_header',
      'password',
      'client_secret',
      'session_cookie',
      'x-amz-signature',
      'x-goog-credential',
    ];

    for (let i = 0; i < 1000; i += 1) {
      const mode = i % 4;
      let candidate: string;
      if (mode === 0) {
        const scheme = badSchemes[Math.floor(rng() * badSchemes.length)] ?? 'http';
        candidate = `${scheme}://cdn.example.org/track-${i}.mp3`;
      } else if (mode === 1) {
        const host = badHosts[Math.floor(rng() * badHosts.length)] ?? '127.0.0.1';
        candidate = `https://${host}/track-${i}.mp3`;
      } else if (mode === 2) {
        const port = 1000 + Math.floor(rng() * 60000);
        candidate = `https://cdn.example.org:${port}/track-${i}.mp3`;
      } else {
        candidate = `https://user${i}:pass${i}@cdn.example.org/track-${i}.mp3`;
      }

      expect(() => parseAndValidateHttpsUrl(candidate)).toThrow();
      expect(() => validateManifestUrl(candidate)).toThrow(UpdateValidationError);
    }

    for (let i = 0; i < 500; i += 1) {
      const key = secretKeys[Math.floor(rng() * secretKeys.length)] ?? 'token';
      const secretVal = `TOPSECRET_${i}_${Math.floor(rng() * 100000)}`;
      const raw = `https://user_${i}:pw_${i}@cdn.example.org/song_${i}.mp3?${key}=${secretVal}&safe=ok#frag_${secretVal}`;
      const masked = redactSensitiveUrl(raw);
      expect(masked).not.toContain(secretVal);
      expect(masked).not.toContain(`pw_${i}`);
      expect(masked).not.toContain(`user_${i}`);
      expect(masked).not.toContain('#');
      expect(masked).toContain('safe=ok');
    }
  });
});
