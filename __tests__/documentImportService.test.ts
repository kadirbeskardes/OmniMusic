import * as DocumentPicker from 'expo-document-picker';

import {
  isSupportedAudioAsset,
  pickAndStageLocalAudioFiles,
} from '@/services/documentImportService';

const mockDirCreate = jest.fn();
const mockDirExists = { value: false };
const mockCopyBySource = new Map<string, jest.Mock>();

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-file-system', () => ({
  Paths: {
    document: { uri: 'file:///mock-docs/' },
  },
  Directory: jest.fn().mockImplementation(() => ({
    uri: 'file:///mock-docs/imported-audio/',
    get exists() {
      return mockDirExists.value;
    },
    create: mockDirCreate,
  })),
  File: jest.fn().mockImplementation((first: string | { uri: string }, second?: string) => {
    const uri =
      typeof first === 'string'
        ? first
        : `${first.uri.replace(/\/$/, '')}/${String(second ?? '')}`;
    return {
      uri,
      copy: jest.fn(async (target: { uri: string }) => {
        const handler = mockCopyBySource.get(uri);
        if (handler) {
          return handler(target);
        }
      }),
      open: jest.fn(() => ({
        size: 0,
        offset: 0,
        readBytesSync: jest.fn(() => new Uint8Array(0)),
        close: jest.fn(),
      })),
    };
  }),
  FileMode: {
    ReadOnly: 'r',
  },
}));

describe('documentImportService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCopyBySource.clear();
    mockDirExists.value = false;
  });

  it('validates supported audio MIME types and extensions', () => {
    expect(isSupportedAudioAsset('track.unknown', 'audio/mpeg')).toBe(true);
    expect(isSupportedAudioAsset('song.FLAC')).toBe(true);
    expect(isSupportedAudioAsset('voice.opus')).toBe(true);
    expect(isSupportedAudioAsset('notes.txt', 'text/plain')).toBe(false);
    expect(isSupportedAudioAsset('cover.png')).toBe(false);
  });

  it('returns canceled result when the user closes the picker', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValueOnce({
      canceled: true,
      assets: null,
    });

    await expect(pickAndStageLocalAudioFiles()).resolves.toEqual({
      canceled: true,
      tracks: [],
      skippedCount: 0,
    });
    expect(mockDirCreate).not.toHaveBeenCalled();
  });

  it('copies valid audio files with sanitized names and counts skipped files', async () => {
    mockCopyBySource.set(
      'file:///cache/broken.mp3',
      jest.fn(async () => {
        throw new Error('Copy failed');
      }),
    );

    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          name: '..Artist - My Song?.mp3',
          size: 4096,
          uri: 'file:///cache/picked1.mp3',
          mimeType: 'audio/mpeg',
          lastModified: 1,
        },
        {
          name: 'readme.pdf',
          size: 512,
          uri: 'file:///cache/readme.pdf',
          mimeType: 'application/pdf',
          lastModified: 1,
        },
        {
          name: 'broken.mp3',
          size: 1024,
          uri: 'file:///cache/broken.mp3',
          mimeType: 'audio/mpeg',
          lastModified: 1,
        },
      ],
    });

    const outcome = await pickAndStageLocalAudioFiles();

    expect(mockDirCreate).toHaveBeenCalledWith({ intermediates: true, idempotent: true });
    expect(outcome.canceled).toBe(false);
    expect(outcome.skippedCount).toBe(2);
    expect(outcome.tracks).toHaveLength(1);
    expect(outcome.tracks[0]).toMatchObject({
      providerId: 'local_file',
      providerContentId: '4096_Artist_-_My_Song_.mp3',
      title: 'My Song',
      artist: '..Artist',
      localUri: 'file:///mock-docs/imported-audio/4096_Artist_-_My_Song_.mp3',
      playbackMode: 'local_file',
    });
  });
});
