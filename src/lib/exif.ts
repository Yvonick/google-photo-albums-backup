export type ExifSummary = {
  format: "jpeg";
  make?: string;
  model?: string;
  cameraSerialNumber?: string;
  lensModel?: string;
  dateTimeOriginal?: string;
  subsecondTimeOriginal?: string;
  offsetTimeOriginal?: string;
  width?: number;
  height?: number;
  orientation?: number;
};

type ByteOrder = "little" | "big";

const TYPE_WIDTH: Record<number, number> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  7: 1,
  9: 4,
  10: 8,
};

function ascii(bytes: Uint8Array): string {
  const zero = bytes.indexOf(0);
  return new TextDecoder().decode(zero >= 0 ? bytes.subarray(0, zero) : bytes).trim();
}

function parseTiff(bytes: Uint8Array): ExifSummary | null {
  if (bytes.byteLength < 8) return null;
  const byteOrder: ByteOrder = bytes[0] === 0x49 && bytes[1] === 0x49
    ? "little"
    : bytes[0] === 0x4d && bytes[1] === 0x4d
      ? "big"
      : null as never;
  if (!byteOrder) return null;
  const little = byteOrder === "little";
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const uint16 = (offset: number): number | null =>
    offset >= 0 && offset + 2 <= data.byteLength ? data.getUint16(offset, little) : null;
  const uint32 = (offset: number): number | null =>
    offset >= 0 && offset + 4 <= data.byteLength ? data.getUint32(offset, little) : null;
  if (uint16(2) !== 42) return null;

  const valueBytes = (entryOffset: number, type: number, count: number): Uint8Array | null => {
    const width = TYPE_WIDTH[type];
    if (!width || count < 0 || count > 1_000_000) return null;
    const size = width * count;
    const offset = size <= 4 ? entryOffset + 8 : uint32(entryOffset + 8);
    if (offset === null || offset < 0 || offset + size > bytes.byteLength) return null;
    return bytes.subarray(offset, offset + size);
  };

  const firstNumber = (entryOffset: number, type: number, count: number): number | null => {
    const raw = valueBytes(entryOffset, type, count);
    if (!raw?.byteLength) return null;
    const value = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    if (type === 1 || type === 7) return value.getUint8(0);
    if (type === 3 && raw.byteLength >= 2) return value.getUint16(0, little);
    if (type === 4 && raw.byteLength >= 4) return value.getUint32(0, little);
    if (type === 9 && raw.byteLength >= 4) return value.getInt32(0, little);
    return null;
  };

  const result: ExifSummary = { format: "jpeg" };
  let exifIfdOffset: number | null = null;

  const readIfd = (ifdOffset: number, isExif: boolean): void => {
    const count = uint16(ifdOffset);
    if (count === null || count > 4096 || ifdOffset + 2 + count * 12 > bytes.byteLength) return;
    for (let index = 0; index < count; index += 1) {
      const entryOffset = ifdOffset + 2 + index * 12;
      const tag = uint16(entryOffset);
      const type = uint16(entryOffset + 2);
      const valueCount = uint32(entryOffset + 4);
      if (tag === null || type === null || valueCount === null) continue;
      const raw = valueBytes(entryOffset, type, valueCount);
      const text = raw && type === 2 ? ascii(raw) : "";
      const number = firstNumber(entryOffset, type, valueCount);

      if (!isExif && tag === 0x010f && text) result.make = text;
      if (!isExif && tag === 0x0110 && text) result.model = text;
      if (!isExif && tag === 0x0112 && number !== null) result.orientation = number;
      if (!isExif && tag === 0x8769 && number !== null) exifIfdOffset = number;
      if (isExif && tag === 0x9003 && text) result.dateTimeOriginal = text;
      if (isExif && tag === 0x9011 && text) result.offsetTimeOriginal = text;
      if (isExif && tag === 0x9291 && text) result.subsecondTimeOriginal = text;
      if (isExif && tag === 0xa002 && number !== null) result.width = number;
      if (isExif && tag === 0xa003 && number !== null) result.height = number;
      if (isExif && tag === 0xa431 && text) result.cameraSerialNumber = text;
      if (isExif && tag === 0xa434 && text) result.lensModel = text;
    }
  };

  const ifd0Offset = uint32(4);
  if (ifd0Offset === null) return null;
  readIfd(ifd0Offset, false);
  if (exifIfdOffset !== null) readIfd(exifIfdOffset, true);
  return result;
}

export function parseJpegExif(bytes: Uint8Array): ExifSummary | null {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 <= bytes.byteLength) {
    while (offset < bytes.byteLength && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.byteLength) return null;
    const marker = bytes[offset];
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker >= 0xd0 && marker <= 0xd7) continue;
    if (offset + 2 > bytes.byteLength) return null;
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || offset + length > bytes.byteLength) return null;
    const payloadOffset = offset + 2;
    if (
      marker === 0xe1 &&
      length >= 8 &&
      bytes[payloadOffset] === 0x45 &&
      bytes[payloadOffset + 1] === 0x78 &&
      bytes[payloadOffset + 2] === 0x69 &&
      bytes[payloadOffset + 3] === 0x66 &&
      bytes[payloadOffset + 4] === 0 &&
      bytes[payloadOffset + 5] === 0
    ) {
      return parseTiff(bytes.subarray(payloadOffset + 6, offset + length));
    }
    offset += length;
  }
  return null;
}

export function exifIdentityHint(exif: ExifSummary): string | undefined {
  const values = [
    exif.dateTimeOriginal,
    exif.subsecondTimeOriginal,
    exif.offsetTimeOriginal,
    exif.make,
    exif.model,
    exif.cameraSerialNumber,
    exif.width,
    exif.height,
  ].filter((value) => value !== undefined && value !== "");
  return values.length ? values.join("|") : undefined;
}
