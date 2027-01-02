import { File, FileMode } from 'expo-file-system';

import { STRINGS } from '@/constants/strings';

export interface ParsedAudioMetadata {
  readonly title: string;
  readonly artist: string | null;
  readonly album: string | null;
}

export interface PartialId3Metadata {
  readonly title: string | null;
  readonly artist: string | null;
  readonly album: string | null;
}

export interface ExtractedEmbeddedArtwork {
  readonly mimeType: 'image/jpeg' | 'image/png';
  readonly extension: 'jpg' | 'png';
  readonly data: Uint8Array;
}

const MAX_ID3V2_READ_BYTES = 65_536;
const ID3V1_TAG_BYTES = 128;

function stripFileExtension(filename: string): string {
  const trimmed = filename.trim();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0) {
    return trimmed;
  }
  return trimmed.slice(0, lastDot);
}

function cleanText(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const normalized = value.replace(/\0/g, '').trim();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Extracts title, artist, and album heuristics from an audio filename.
 */
export function parseFilenameMetadata(filename: string): ParsedAudioMetadata {
  let base = stripFileExtension(filename);
  if (!base.includes(' ') && base.includes('_')) {
    base = base.replace(/_/g, ' ');
  }
  base = base.replace(/^\d{1,3}\s*[.\-_)]\s+/, '').trim();

  const segments = base
    .split(/\s+-\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (segments.length >= 3) {
    const artist = segments[0] ?? null;
    const album = segments[1] ?? null;
    const title = segments.slice(2).join(' - ');
    return {
      title: title || base || filename,
      artist,
      album,
    };
  }

  if (segments.length === 2) {
    const artist = segments[0] ?? null;
    const title = segments[1] ?? base;
    return {
      title: title || filename,
      artist,
      album: null,
    };
  }

  return {
    title: base || filename,
    artist: null,
    album: null,
  };
}

function decodeLatin1(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const code = bytes[i] ?? 0;
    if (code === 0) {
      break;
    }
    result += String.fromCharCode(code);
  }
  return result;
}

function decodeUtf8(bytes: Uint8Array): string {
  let end = bytes.length;
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0) {
      end = i;
      break;
    }
  }
  const slice = bytes.subarray(0, end);
  if (typeof TextDecoder !== 'undefined') {
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(slice);
    } catch {
      // Fallback to manual UTF-8 decoding below.
    }
  }

  let output = '';
  let index = 0;
  while (index < slice.length) {
    const b1 = slice[index] ?? 0;
    if (b1 < 0x80) {
      output += String.fromCharCode(b1);
      index += 1;
    } else if ((b1 & 0xe0) === 0xc0 && index + 1 < slice.length) {
      const b2 = slice[index + 1] ?? 0;
      const codePoint = ((b1 & 0x1f) << 6) | (b2 & 0x3f);
      output += String.fromCharCode(codePoint);
      index += 2;
    } else if ((b1 & 0xf0) === 0xe0 && index + 2 < slice.length) {
      const b2 = slice[index + 1] ?? 0;
      const b3 = slice[index + 2] ?? 0;
      const codePoint = ((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      output += String.fromCharCode(codePoint);
      index += 3;
    } else if ((b1 & 0xf8) === 0xf0 && index + 3 < slice.length) {
      const b2 = slice[index + 1] ?? 0;
      const b3 = slice[index + 2] ?? 0;
      const b4 = slice[index + 3] ?? 0;
      const codePoint =
        ((b1 & 0x07) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f);
      output += String.fromCodePoint(codePoint);
      index += 4;
    } else {
      index += 1;
    }
  }
  return output;
}

function decodeUtf16(bytes: Uint8Array, defaultLittleEndian: boolean): string {
  if (bytes.length < 2) {
    return '';
  }

  let offset = 0;
  let littleEndian = defaultLittleEndian;
  const first = bytes[0] ?? 0;
  const second = bytes[1] ?? 0;

  if (first === 0xff && second === 0xfe) {
    littleEndian = true;
    offset = 2;
  } else if (first === 0xfe && second === 0xff) {
    littleEndian = false;
    offset = 2;
  }

  let result = '';
  for (let i = offset; i + 1 < bytes.length; i += 2) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const codeUnit = littleEndian ? b0 | (b1 << 8) : (b0 << 8) | b1;
    if (codeUnit === 0) {
      break;
    }
    result += String.fromCharCode(codeUnit);
  }
  return result;
}

function decodeId3TextFrame(payload: Uint8Array): string | null {
  if (payload.length === 0) {
    return null;
  }
  const encoding = payload[0] ?? 0;
  const data = payload.subarray(1);

  let decoded: string;
  if (encoding === 0) {
    decoded = decodeLatin1(data);
  } else if (encoding === 1) {
    decoded = decodeUtf16(data, true);
  } else if (encoding === 2) {
    decoded = decodeUtf16(data, false);
  } else {
    decoded = decodeUtf8(data);
  }

  return cleanText(decoded);
}

function readSyncSafeInt(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset] ?? 0;
  const b1 = bytes[offset + 1] ?? 0;
  const b2 = bytes[offset + 2] ?? 0;
  const b3 = bytes[offset + 3] ?? 0;
  return ((b0 & 0x7f) << 21) | ((b1 & 0x7f) << 14) | ((b2 & 0x7f) << 7) | (b3 & 0x7f);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset] ?? 0;
  const b1 = bytes[offset + 1] ?? 0;
  const b2 = bytes[offset + 2] ?? 0;
  const b3 = bytes[offset + 3] ?? 0;
  return (((b0 << 24) >>> 0) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
}

function decodeAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[start + i] ?? 0);
  }
  return out;
}

/**
 * Parses ID3v2.3/v2.4 header tags and ID3v1 tail tags from raw audio file bytes.
 */
export function parseId3TagsFromBytes(
  headerBytes: Uint8Array,
  tailBytes?: Uint8Array,
): PartialId3Metadata {
  let title: string | null = null;
  let artist: string | null = null;
  let album: string | null = null;

  if (headerBytes.length >= 10 && decodeAscii(headerBytes, 0, 3) === 'ID3') {
    const majorVersion = headerBytes[3] ?? 0;
    const flags = headerBytes[5] ?? 0;
    const tagSize = readSyncSafeInt(headerBytes, 6);
    const tagEnd = Math.min(headerBytes.length, 10 + tagSize);

    let offset = 10;
    if ((flags & 0x40) !== 0 && offset + 4 <= tagEnd) {
      const extSize =
        majorVersion === 4
          ? readSyncSafeInt(headerBytes, offset)
          : readUint32BE(headerBytes, offset);
      offset += majorVersion === 4 ? extSize : extSize + 4;
    }

    if (majorVersion === 3 || majorVersion === 4) {
      while (offset + 10 <= tagEnd) {
        const frameId = decodeAscii(headerBytes, offset, 4);
        if (frameId === '\0\0\0\0' || !/^[A-Z0-9]{4}$/.test(frameId)) {
          break;
        }
        const frameSize =
          majorVersion === 4
            ? readSyncSafeInt(headerBytes, offset + 4)
            : readUint32BE(headerBytes, offset + 4);
        if (frameSize <= 0 || offset + 10 + frameSize > tagEnd) {
          break;
        }
        const payload = headerBytes.subarray(offset + 10, offset + 10 + frameSize);
        if (frameId === 'TIT2' && !title) {
          title = decodeId3TextFrame(payload);
        } else if (frameId === 'TPE1' && !artist) {
          artist = decodeId3TextFrame(payload);
        } else if (frameId === 'TALB' && !album) {
          album = decodeId3TextFrame(payload);
        }
        offset += 10 + frameSize;
        if (title && artist && album) {
          break;
        }
      }
    }
  }

  if (tailBytes && tailBytes.length >= ID3V1_TAG_BYTES && decodeAscii(tailBytes, 0, 3) === 'TAG') {
    if (!title) {
      title = cleanText(decodeLatin1(tailBytes.subarray(3, 33)));
    }
    if (!artist) {
      artist = cleanText(decodeLatin1(tailBytes.subarray(33, 63)));
    }
    if (!album) {
      album = cleanText(decodeLatin1(tailBytes.subarray(63, 93)));
    }
  }

  return { title, artist, album };
}

export async function readId3TagsFromFile(uri: string): Promise<PartialId3Metadata | null> {
  try {
    const file = new File(uri);
    const handle = file.open(FileMode.ReadOnly);
    try {
      const headerBytes = handle.readBytesSync(MAX_ID3V2_READ_BYTES);
      let tailBytes: Uint8Array | undefined;
      if (handle.size !== null && handle.size >= ID3V1_TAG_BYTES) {
        handle.offset = handle.size - ID3V1_TAG_BYTES;
        tailBytes = handle.readBytesSync(ID3V1_TAG_BYTES);
      }
      return parseId3TagsFromBytes(headerBytes, tailBytes);
    } finally {
      handle.close();
    }
  } catch {
    return null;
  }
}

export async function readAudioMetadataFromFile(
  uri: string,
  fallbackFilename: string,
): Promise<ParsedAudioMetadata> {
  const filenameFallback = parseFilenameMetadata(fallbackFilename);
  const tags = await readId3TagsFromFile(uri);
  if (!tags) {
    return filenameFallback;
  }

  return {
    title: tags.title ?? filenameFallback.title,
    artist: tags.artist ?? filenameFallback.artist,
    album: tags.album ?? filenameFallback.album,
  };
}

export function formatDurationMs(durationMs: number | null): string {
  if (durationMs === null || !Number.isFinite(durationMs) || durationMs <= 0) {
    return STRINGS.common.unknownDuration;
  }
  const totalSeconds = Math.floor(durationMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const paddedSeconds = seconds.toString().padStart(2, '0');

  if (hours > 0) {
    const paddedMinutes = minutes.toString().padStart(2, '0');
    return `${hours}:${paddedMinutes}:${paddedSeconds}`;
  }
  return `${minutes}:${paddedSeconds}`;
}

export function formatTotalDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return '0 dk';
  }
  const totalMinutes = Math.floor(durationMs / 60_000);
  if (totalMinutes < 1) {
    const secs = Math.max(1, Math.round(durationMs / 1000));
    return `${secs} sn`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours} sa ${minutes} dk` : `${hours} sa`;
  }
  return `${minutes} dk`;
}

function findZeroTerminator(bytes: Uint8Array, start: number, doubleByte: boolean): number {
  if (!doubleByte) {
    for (let i = start; i < bytes.length; i += 1) {
      if (bytes[i] === 0) {
        return i + 1;
      }
    }
    return bytes.length;
  }
  for (let i = start; i + 1 < bytes.length; i += 2) {
    if (bytes[i] === 0 && bytes[i + 1] === 0) {
      return i + 2;
    }
  }
  return bytes.length;
}

/**
 * Extracts embedded JPEG/PNG album artwork from an ID3v2.3 or ID3v2.4 APIC frame.
 */
export function extractId3ArtworkFromBytes(
  headerBytes: Uint8Array,
): ExtractedEmbeddedArtwork | null {
  if (headerBytes.length < 10 || decodeAscii(headerBytes, 0, 3) !== 'ID3') {
    return null;
  }
  const majorVersion = headerBytes[3] ?? 0;
  if (majorVersion !== 3 && majorVersion !== 4) {
    return null;
  }
  const flags = headerBytes[5] ?? 0;
  const tagSize = readSyncSafeInt(headerBytes, 6);
  const tagEnd = Math.min(headerBytes.length, 10 + tagSize);

  let offset = 10;
  if ((flags & 0x40) !== 0 && offset + 4 <= tagEnd) {
    const extSize =
      majorVersion === 4 ? readSyncSafeInt(headerBytes, offset) : readUint32BE(headerBytes, offset);
    offset += majorVersion === 4 ? extSize : extSize + 4;
  }

  while (offset + 10 <= tagEnd) {
    const frameId = decodeAscii(headerBytes, offset, 4);
    if (frameId === '\0\0\0\0' || !/^[A-Z0-9]{4}$/.test(frameId)) {
      break;
    }
    const frameSize =
      majorVersion === 4
        ? readSyncSafeInt(headerBytes, offset + 4)
        : readUint32BE(headerBytes, offset + 4);
    if (frameSize <= 0 || offset + 10 + frameSize > tagEnd) {
      break;
    }

    if (frameId === 'APIC') {
      const payload = headerBytes.subarray(offset + 10, offset + 10 + frameSize);
      if (payload.length < 8) {
        return null;
      }
      const encoding = payload[0] ?? 0;
      const mimeEnd = findZeroTerminator(payload, 1, false);
      const rawMime = decodeLatin1(payload.subarray(1, Math.max(1, mimeEnd - 1)))
        .trim()
        .toLowerCase();
      if (mimeEnd >= payload.length) {
        return null;
      }
      // Skip picture type byte (1 byte) + description string (null terminated)
      const descStart = mimeEnd + 1;
      const isUtf16 = encoding === 1 || encoding === 2;
      const imageStart = findZeroTerminator(payload, descStart, isUtf16);
      if (imageStart >= payload.length) {
        return null;
      }
      const imageBytes = payload.subarray(imageStart);
      if (imageBytes.length < 16) {
        return null;
      }
      const isPng =
        rawMime === 'image/png' ||
        (imageBytes[0] === 0x89 &&
          imageBytes[1] === 0x50 &&
          imageBytes[2] === 0x4e &&
          imageBytes[3] === 0x47);
      const isJpeg =
        rawMime === 'image/jpeg' ||
        rawMime === 'image/jpg' ||
        (imageBytes[0] === 0xff && imageBytes[1] === 0xd8);
      if (!isPng && !isJpeg) {
        return null;
      }
      return {
        mimeType: isPng ? 'image/png' : 'image/jpeg',
        extension: isPng ? 'png' : 'jpg',
        data: imageBytes,
      };
    }

    offset += 10 + frameSize;
  }

  return null;
}
