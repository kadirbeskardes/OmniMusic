import {
  Asset,
  getPermissionsAsync,
  PermissionStatus,
  Query,
  requestPermissionsAsync,
} from 'expo-media-library';

import {
  checkAudioMediaPermission,
  mapMediaPermissionState,
  requestAudioMediaPermission,
  scanLocalMediaStoreAudio,
} from '@/services/mediaLibraryService';

const mockGetUriByAssetId = new Map<string, () => Promise<string>>();
const mockExeForMetadata = jest.fn();
const mockFileOpen = jest.fn();

jest.mock('expo-media-library', () => ({
  Asset: jest.fn().mockImplementation((id: string) => ({
    id,
    getUri: jest.fn(async () => {
      const handler = mockGetUriByAssetId.get(id);
      return handler ? handler() : id;
    }),
  })),
  AssetField: {
    MEDIA_TYPE: 'mediaType',
    MODIFICATION_TIME: 'modificationTime',
  },
  MediaType: {
    AUDIO: 'audio',
  },
  PermissionStatus: {
    GRANTED: 'granted',
    DENIED: 'denied',
    UNDETERMINED: 'undetermined',
  },
  Query: jest.fn().mockImplementation(() => ({
    eq: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    offset: jest.fn().mockReturnThis(),
    exeForMetadata: mockExeForMetadata,
  })),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
}));

jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    open: (...args: unknown[]) => mockFileOpen(uri, ...args),
  })),
  FileMode: {
    ReadOnly: 'r',
  },
}));

function buildId3v23TitleTag(title: string): Uint8Array {
  const titleBytes = new Uint8Array(title.length);
  for (let i = 0; i < title.length; i += 1) {
    titleBytes[i] = title.charCodeAt(i) & 0xff;
  }
  const frameSize = 1 + titleBytes.length;
  const tagSize = 10 + frameSize;
  const out = new Uint8Array(10 + tagSize);
  out[0] = 'I'.charCodeAt(0);
  out[1] = 'D'.charCodeAt(0);
  out[2] = '3'.charCodeAt(0);
  out[3] = 3;
  out[9] = tagSize;
  out[10] = 'T'.charCodeAt(0);
  out[11] = 'I'.charCodeAt(0);
  out[12] = 'T'.charCodeAt(0);
  out[13] = '2'.charCodeAt(0);
  out[17] = frameSize;
  out[20] = 0;
  out.set(titleBytes, 21);
  return out;
}

describe('mediaLibraryService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUriByAssetId.clear();
  });

  it('maps expo-media-library permission responses to internal states', () => {
    expect(
      mapMediaPermissionState({
        granted: true,
        status: PermissionStatus.GRANTED,
        canAskAgain: true,
        expires: 'never',
      }),
    ).toBe('granted');
    expect(
      mapMediaPermissionState({
        granted: false,
        status: PermissionStatus.UNDETERMINED,
        canAskAgain: true,
        expires: 'never',
      }),
    ).toBe('unknown');
    expect(
      mapMediaPermissionState({
        granted: false,
        status: PermissionStatus.DENIED,
        canAskAgain: true,
        expires: 'never',
      }),
    ).toBe('denied');
    expect(
      mapMediaPermissionState({
        granted: false,
        status: PermissionStatus.DENIED,
        canAskAgain: false,
        expires: 'never',
      }),
    ).toBe('blocked');
  });

  it('checks and requests audio-only granular permissions', async () => {
    (getPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      granted: true,
      status: PermissionStatus.GRANTED,
      canAskAgain: true,
      expires: 'never',
    });
    (requestPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      granted: false,
      status: PermissionStatus.DENIED,
      canAskAgain: false,
      expires: 'never',
    });

    await expect(checkAudioMediaPermission()).resolves.toBe('granted');
    await expect(requestAudioMediaPermission()).resolves.toBe('blocked');
    expect(getPermissionsAsync).toHaveBeenCalledWith(false, ['audio']);
    expect(requestPermissionsAsync).toHaveBeenCalledWith(false, ['audio']);
  });

  it('paginates queries and keeps millisecond durations', async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      id: `content://media/external/audio/media/${index + 1}`,
      filename: `Artist ${index + 1} - Track ${index + 1}.mp3`,
      duration: 185_000,
    }));
    const secondPage = [
      {
        id: 'content://media/external/audio/media/101',
        filename: null,
        duration: 0,
      },
    ];

    mockExeForMetadata.mockResolvedValueOnce(firstPage).mockResolvedValueOnce(secondPage);

    mockGetUriByAssetId.set(
      'content://media/external/audio/media/1',
      async () => 'file:///storage/emulated/0/Music/track1.mp3',
    );
    mockGetUriByAssetId.set(
      'content://media/external/audio/media/101',
      async () => 'file:///storage/emulated/0/Music/restricted.mp3',
    );

    const id3Bytes = buildId3v23TitleTag('Restricted Song');
    mockFileOpen.mockImplementation((uri: string) => {
      if (uri === 'file:///storage/emulated/0/Music/restricted.mp3') {
        throw new Error('EACCES');
      }
      if (uri === 'content://media/external/audio/media/101') {
        return {
          size: id3Bytes.length,
          offset: 0,
          readBytesSync: jest.fn(() => id3Bytes),
          close: jest.fn(),
        };
      }
      return {
        size: 0,
        offset: 0,
        readBytesSync: jest.fn(() => new Uint8Array(0)),
        close: jest.fn(),
      };
    });

    const tracks = await scanLocalMediaStoreAudio();

    expect(Query).toHaveBeenCalledTimes(2);
    expect(Asset).toHaveBeenCalledTimes(101);
    expect(tracks).toHaveLength(101);
    expect(tracks[0]).toMatchObject({
      providerId: 'local_mediastore',
      providerContentId: 'content://media/external/audio/media/1',
      title: 'Track 1',
      artist: 'Artist 1',
      durationMs: 185_000,
      localUri: 'file:///storage/emulated/0/Music/track1.mp3',
    });
    expect(tracks[100]).toMatchObject({
      providerId: 'local_mediastore',
      providerContentId: 'content://media/external/audio/media/101',
      title: 'Restricted Song',
      durationMs: null,
      localUri: 'content://media/external/audio/media/101',
    });
  });
});
