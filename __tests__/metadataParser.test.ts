import {
  formatDurationMs,
  parseFilenameMetadata,
  parseId3TagsFromBytes,
} from '@/services/metadataParser';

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

function buildId3v23Frame(id: string, encoding: number, payloadBytes: Uint8Array): Uint8Array {
  const size = 1 + payloadBytes.length;
  const header = new Uint8Array(10);
  header.set(encodeAsciiBytes(id), 0);
  header[4] = (size >>> 24) & 0xff;
  header[5] = (size >>> 16) & 0xff;
  header[6] = (size >>> 8) & 0xff;
  header[7] = size & 0xff;
  return concatBytes([header, new Uint8Array([encoding]), payloadBytes]);
}

function buildId3v2Tag(majorVersion: number, frames: readonly Uint8Array[]): Uint8Array {
  const body = concatBytes(frames);
  const tagSize = body.length;
  const header = new Uint8Array(10);
  header.set(encodeAsciiBytes('ID3'), 0);
  header[3] = majorVersion;
  header[4] = 0;
  header[5] = 0;
  header[6] = (tagSize >>> 21) & 0x7f;
  header[7] = (tagSize >>> 14) & 0x7f;
  header[8] = (tagSize >>> 7) & 0x7f;
  header[9] = tagSize & 0x7f;
  return concatBytes([header, body]);
}

describe('metadataParser', () => {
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
      buildId3v23Frame('TIT2', 1, utf16Title),
      buildId3v23Frame('TPE1', 0, encodeAsciiBytes('Baris Manco')),
      buildId3v23Frame('TALB', 0, encodeAsciiBytes('2023')),
    ]);

    expect(parseId3TagsFromBytes(tag)).toEqual({
      title: 'Güneş',
      artist: 'Baris Manco',
      album: '2023',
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

  it('formats durations into m:ss and h:mm:ss', () => {
    expect(formatDurationMs(null)).toBe('--:--');
    expect(formatDurationMs(0)).toBe('--:--');
    expect(formatDurationMs(65_000)).toBe('1:05');
    expect(formatDurationMs(3_661_000)).toBe('1:01:01');
  });
});
