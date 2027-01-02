import {
  extractId3ArtworkFromBytes,
  formatDurationMs,
  formatTotalDuration,
  parseFilenameMetadata,
  parseId3TagsFromBytes,
  readAudioMetadataFromFile,
  readId3TagsFromFile,
} from '@/services/metadataParser';

const mockOpenByUri = new Map<string, () => unknown>();

jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    open: () => {
      const handler = mockOpenByUri.get(uri);
      if (!handler) {
        throw new Error('File not found');
      }
      return handler();
    },
  })),
  FileMode: {
    ReadOnly: 'r',
  },
}));

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function encodeAsciiBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    bytes[i] = text.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function encodeUtf8Bytes(text: string): Uint8Array {
  return new Uint8Array(Buffer.from(text, 'utf8'));
}

function encodeUtf16BeBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out[i * 2] = (code >>> 8) & 0xff;
    out[i * 2 + 1] = code & 0xff;
  }
  return out;
}

function encodeSyncSafe(value: number): Uint8Array {
  return new Uint8Array([
    (value >>> 21) & 0x7f,
    (value >>> 14) & 0x7f,
    (value >>> 7) & 0x7f,
    value & 0x7f,
  ]);
}

function buildId3v2Frame(
  majorVersion: number,
  id: string,
  encoding: number,
  payloadBytes: Uint8Array,
): Uint8Array {
  const size = 1 + payloadBytes.length;
  const header = new Uint8Array(10);
  header.set(encodeAsciiBytes(id), 0);
  if (majorVersion === 4) {
    header.set(encodeSyncSafe(size), 4);
  } else {
    header[4] = (size >>> 24) & 0xff;
    header[5] = (size >>> 16) & 0xff;
    header[6] = (size >>> 8) & 0xff;
    header[7] = size & 0xff;
  }
  return concatBytes([header, new Uint8Array([encoding]), payloadBytes]);
}

function buildId3v2Tag(
  majorVersion: number,
  frames: readonly Uint8Array[],
  extendedHeaderBytes?: Uint8Array,
): Uint8Array {
  const body = extendedHeaderBytes
    ? concatBytes([extendedHeaderBytes, ...frames])
    : concatBytes(frames);
  const tagSize = body.length;
  const header = new Uint8Array(10);
  header.set(encodeAsciiBytes('ID3'), 0);
  header[3] = majorVersion;
  header[4] = 0;
  header[5] = extendedHeaderBytes ? 0x40 : 0;
  header.set(encodeSyncSafe(tagSize), 6);
  return concatBytes([header, body]);
}

describe('metadataParser', () => {
  beforeEach(() => {
    mockOpenByUri.clear();
  });

  it('parses title, artist, and album heuristics from filenames', () => {
    expect(parseFilenameMetadata('01 - Daft Punk - Around the World.mp3')).toEqual({
      title: 'Around the World',
      artist: 'Daft Punk',
      album: null,
    });

    expect(parseFilenameMetadata('Miles Davis - Kind of Blue - So What.flac')).toEqual({
      title: 'So What',
      artist: 'Miles Davis',
      album: 'Kind of Blue',
    });

    expect(parseFilenameMetadata('ambient_track_demo.m4a')).toEqual({
      title: 'ambient track demo',
      artist: null,
      album: null,
    });
  });

  it('parses ID3v2.3 frames with Latin-1 and UTF-16LE encodings', () => {
    const utf16Title = new Uint8Array([
      0xff, 0xfe, 0x47, 0x00, 0xfc, 0x00, 0x6e, 0x00, 0x65, 0x00, 0x5f, 0x01,
    ]);
    const tag = buildId3v2Tag(3, [
      buildId3v2Frame(3, 'TIT2', 1, utf16Title),
      buildId3v2Frame(3, 'TPE1', 0, encodeAsciiBytes('Baris Manco')),
      buildId3v2Frame(3, 'TALB', 0, encodeAsciiBytes('2023')),
    ]);

    expect(parseId3TagsFromBytes(tag)).toEqual({
      title: 'Güneş',
      artist: 'Baris Manco',
      album: '2023',
    });
  });

  it('parses ID3v2.4 frames with extended header, UTF-8, and UTF-16BE encodings', () => {
    const extHeader = new Uint8Array([0, 0, 0, 6, 0, 0]);
    const tag = buildId3v2Tag(
      4,
      [
        buildId3v2Frame(4, 'TIT2', 3, encodeUtf8Bytes('İstanbul Geceleri')),
        buildId3v2Frame(4, 'TPE1', 2, encodeUtf16BeBytes('Sezen Aksu')),
        buildId3v2Frame(4, 'TALB', 3, encodeUtf8Bytes('Gülümse')),
      ],
      extHeader,
    );

    expect(parseId3TagsFromBytes(tag)).toEqual({
      title: 'İstanbul Geceleri',
      artist: 'Sezen Aksu',
      album: 'Gülümse',
    });
  });

  it('falls back to ID3v1 tail tags when ID3v2 is absent', () => {
    const tail = new Uint8Array(128);
    tail.set(encodeAsciiBytes('TAG'), 0);
    tail.set(encodeAsciiBytes('Track One'), 3);
    tail.set(encodeAsciiBytes('Artist Name'), 33);
    tail.set(encodeAsciiBytes('Album Name'), 63);

    expect(parseId3TagsFromBytes(new Uint8Array(0), tail)).toEqual({
      title: 'Track One',
      artist: 'Artist Name',
      album: 'Album Name',
    });
  });

  it('reads ID3 tags from file handles and falls back on open failure', async () => {
    const header = buildId3v2Tag(4, [
      buildId3v2Frame(4, 'TIT2', 3, encodeUtf8Bytes('Tagged Song')),
    ]);
    const tail = new Uint8Array(128);
    tail.set(encodeAsciiBytes('TAG'), 0);
    tail.set(encodeAsciiBytes('Fallback Title'), 3);
    tail.set(encodeAsciiBytes('Tail Artist'), 33);

    const mockClose = jest.fn();
    const handle: {
      size: number;
      offset: number;
      readBytesSync: () => Uint8Array;
      close: () => void;
    } = {
      size: 2048,
      offset: 0,
      readBytesSync: jest.fn((): Uint8Array => (handle.offset === 0 ? header : tail)),
      close: mockClose,
    };
    mockOpenByUri.set('file:///docs/track.mp3', () => handle);

    const tagged = await readAudioMetadataFromFile('file:///docs/track.mp3', '02 - Raw - Name.mp3');
    expect(tagged).toEqual({
      title: 'Tagged Song',
      artist: 'Tail Artist',
      album: null,
    });
    expect(mockClose).toHaveBeenCalledTimes(1);

    await expect(readId3TagsFromFile('file:///missing.mp3')).resolves.toBeNull();
    const fallback = await readAudioMetadataFromFile('file:///missing.mp3', 'Artist - Song.mp3');
    expect(fallback).toEqual({
      title: 'Song',
      artist: 'Artist',
      album: null,
    });
  });

  it('formats durations into m:ss and h:mm:ss and summarizes total durations', () => {
    expect(formatDurationMs(null)).toBe('--:--');
    expect(formatDurationMs(0)).toBe('--:--');
    expect(formatDurationMs(65_000)).toBe('1:05');
    expect(formatDurationMs(3_661_000)).toBe('1:01:01');

    expect(formatTotalDuration(0)).toBe('0 dk');
    expect(formatTotalDuration(45_000)).toBe('45 sn');
    expect(formatTotalDuration(18 * 60_000)).toBe('18 dk');
    expect(formatTotalDuration(90 * 60_000)).toBe('1 sa 30 dk');
    expect(formatTotalDuration(120 * 60_000)).toBe('2 sa');
  });

  it('extracts embedded JPEG and PNG APIC artwork from ID3v2 headers and rejects invalid frames', () => {
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(24).fill(0xaa)]);
    const apicPayload = concatBytes([
      new Uint8Array([0]), // encoding latin1
      encodeAsciiBytes('image/jpeg'),
      new Uint8Array([0, 3, 0]), // NUL + picType=3 + empty description NUL
      jpegBytes,
    ]);
    const apicSize = apicPayload.length;
    const apicHeader = new Uint8Array(10);
    apicHeader.set(encodeAsciiBytes('APIC'), 0);
    apicHeader[4] = (apicSize >>> 24) & 0xff;
    apicHeader[5] = (apicSize >>> 16) & 0xff;
    apicHeader[6] = (apicSize >>> 8) & 0xff;
    apicHeader[7] = apicSize & 0xff;

    const tagWithJpeg = buildId3v2Tag(3, [concatBytes([apicHeader, apicPayload])]);
    const extractedJpeg = extractId3ArtworkFromBytes(tagWithJpeg);
    expect(extractedJpeg).toMatchObject({
      mimeType: 'image/jpeg',
      extension: 'jpg',
    });
    expect(Array.from(extractedJpeg?.data ?? [])).toEqual(Array.from(jpegBytes));

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new Array(24).fill(0x55)]);
    const pngPayload = concatBytes([
      new Uint8Array([1]), // UTF-16 description
      encodeAsciiBytes('image/png'),
      new Uint8Array([0, 3, 0, 0]), // NUL + picType + UTF-16 empty desc
      pngBytes,
    ]);
    const pngSize = pngPayload.length;
    const pngHeader = new Uint8Array(10);
    pngHeader.set(encodeAsciiBytes('APIC'), 0);
    pngHeader.set(encodeSyncSafe(pngSize), 4);
    const tagWithPng = buildId3v2Tag(4, [concatBytes([pngHeader, pngPayload])]);
    expect(extractId3ArtworkFromBytes(tagWithPng)).toMatchObject({
      mimeType: 'image/png',
      extension: 'png',
    });

    expect(extractId3ArtworkFromBytes(new Uint8Array(5))).toBeNull();
  });
});
