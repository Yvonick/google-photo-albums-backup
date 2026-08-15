import type { RangeSource } from "./range-source";

const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const CENTRAL_FILE_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;
const MAX_EOCD_SEARCH = 65_557;
const CENTRAL_READ_WINDOW = 1024 * 1024;
const ZIP64_EXTRA_ID = 0x0001;

const CP437_HIGH =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´≡±‗¾¶§÷¸°¨·¹³²■ ";

export type ZipEntry = {
  index: number;
  name: string;
  flags: number;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  crc32: number;
  localHeaderOffset: number;
  isDirectory: boolean;
};

export type ZipIndex = {
  entries: ZipEntry[];
  centralDirectoryOffset: number;
  centralDirectorySize: number;
  zip64: boolean;
};

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function safeUint64(data: DataView, offset: number): number {
  const value = data.getBigUint64(offset, true);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("ZIP offset is larger than JavaScript can safely represent.");
  return Number(value);
}

function findSignatureBackwards(bytes: Uint8Array, signature: number): number {
  const data = view(bytes);
  for (let offset = bytes.byteLength - 4; offset >= 0; offset -= 1) {
    if (data.getUint32(offset, true) === signature) return offset;
  }
  return -1;
}

function decodeCp437(bytes: Uint8Array): string {
  let result = "";
  for (const byte of bytes) result += byte < 128 ? String.fromCharCode(byte) : CP437_HIGH[byte - 128] ?? "�";
  return result;
}

function decodeFilename(bytes: Uint8Array, flags: number): string {
  if ((flags & 0x0800) !== 0) return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return decodeCp437(bytes);
}

class BufferedSourceReader {
  private buffer: Uint8Array<ArrayBufferLike> = new Uint8Array();
  private bufferStart = -1;

  constructor(
    private readonly source: RangeSource,
    private readonly limit: number,
  ) {}

  async read(offset: number, length: number, signal?: AbortSignal): Promise<Uint8Array> {
    if (offset < 0 || length < 0 || offset + length > this.limit) throw new Error("ZIP central directory is truncated.");
    if (length === 0) return new Uint8Array();
    const bufferEnd = this.bufferStart + this.buffer.byteLength;
    if (offset >= this.bufferStart && offset + length <= bufferEnd) {
      const relative = offset - this.bufferStart;
      return this.buffer.subarray(relative, relative + length);
    }

    const fetchLength = Math.min(Math.max(length, CENTRAL_READ_WINDOW), this.limit - offset);
    this.buffer = await this.source.read(offset, offset + fetchLength, signal);
    this.bufferStart = offset;
    return this.buffer.subarray(0, length);
  }
}

function parseZip64Extra(
  extra: Uint8Array,
  compressedSize32: number,
  uncompressedSize32: number,
  localOffset32: number,
  diskStart32: number,
): { compressedSize: number; uncompressedSize: number; localHeaderOffset: number; diskStart: number } {
  let compressedSize = compressedSize32;
  let uncompressedSize = uncompressedSize32;
  let localHeaderOffset = localOffset32;
  let diskStart = diskStart32;
  let cursor = 0;

  while (cursor + 4 <= extra.byteLength) {
    const data = view(extra);
    const id = data.getUint16(cursor, true);
    const length = data.getUint16(cursor + 2, true);
    cursor += 4;
    if (cursor + length > extra.byteLength) break;
    if (id === ZIP64_EXTRA_ID) {
      const zip64 = new DataView(extra.buffer, extra.byteOffset + cursor, length);
      let z = 0;
      if (uncompressedSize32 === 0xffffffff) { uncompressedSize = safeUint64(zip64, z); z += 8; }
      if (compressedSize32 === 0xffffffff) { compressedSize = safeUint64(zip64, z); z += 8; }
      if (localOffset32 === 0xffffffff) { localHeaderOffset = safeUint64(zip64, z); z += 8; }
      if (diskStart32 === 0xffff && z + 4 <= length) diskStart = zip64.getUint32(z, true);
      break;
    }
    cursor += length;
  }

  if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
    throw new Error("ZIP64 metadata is missing from a large entry.");
  }
  return { compressedSize, uncompressedSize, localHeaderOffset, diskStart };
}

export async function indexZip(
  source: RangeSource,
  onProgress?: (indexed: number, total: number) => void,
  signal?: AbortSignal,
): Promise<ZipIndex> {
  if (source.size < 22) throw new Error(`${source.name} is too small to be a ZIP archive.`);
  const tailLength = Math.min(source.size, MAX_EOCD_SEARCH);
  const tailOffset = source.size - tailLength;
  const tail = await source.read(tailOffset, source.size, signal);
  const eocdRelative = findSignatureBackwards(tail, EOCD_SIGNATURE);
  if (eocdRelative < 0) throw new Error(`${source.name} has no ZIP end-of-directory record.`);

  const eocdOffset = tailOffset + eocdRelative;
  const eocd = new DataView(tail.buffer, tail.byteOffset + eocdRelative, tail.byteLength - eocdRelative);
  if (eocd.byteLength < 22) throw new Error(`${source.name} has a truncated ZIP footer.`);

  let diskNumber = eocd.getUint16(4, true);
  let centralDisk = eocd.getUint16(6, true);
  let totalEntries = eocd.getUint16(10, true);
  let centralDirectorySize = eocd.getUint32(12, true);
  let centralDirectoryOffset = eocd.getUint32(16, true);
  let isZip64 = false;

  const needsZip64 = totalEntries === 0xffff || centralDirectorySize === 0xffffffff || centralDirectoryOffset === 0xffffffff;
  if (needsZip64) {
    isZip64 = true;
    if (eocdOffset < 20) throw new Error(`${source.name} has no ZIP64 locator.`);
    const locatorBytes = await source.read(eocdOffset - 20, eocdOffset, signal);
    const locator = view(locatorBytes);
    if (locator.getUint32(0, true) !== ZIP64_LOCATOR_SIGNATURE) throw new Error(`${source.name} has an invalid ZIP64 locator.`);
    const zip64Offset = safeUint64(locator, 8);
    const zip64Bytes = await source.read(zip64Offset, zip64Offset + 56, signal);
    const zip64 = view(zip64Bytes);
    if (zip64.getUint32(0, true) !== ZIP64_EOCD_SIGNATURE) throw new Error(`${source.name} has an invalid ZIP64 footer.`);
    diskNumber = zip64.getUint32(16, true);
    centralDisk = zip64.getUint32(20, true);
    totalEntries = safeUint64(zip64, 32);
    centralDirectorySize = safeUint64(zip64, 40);
    centralDirectoryOffset = safeUint64(zip64, 48);
  }

  if (diskNumber !== 0 || centralDisk !== 0) {
    throw new Error("Spanned ZIP archives are not supported. Select each independent Takeout ZIP part instead.");
  }
  if (centralDirectoryOffset + centralDirectorySize > source.size) {
    throw new Error(`${source.name} has an invalid central-directory range.`);
  }

  const entries: ZipEntry[] = [];
  let cursor = centralDirectoryOffset;
  const end = centralDirectoryOffset + centralDirectorySize;
  const reader = new BufferedSourceReader(source, end);

  while (cursor < end && entries.length < totalEntries) {
    signal?.throwIfAborted();
    const fixed = await reader.read(cursor, 46, signal);
    const data = view(fixed);
    if (data.getUint32(0, true) !== CENTRAL_FILE_SIGNATURE) {
      throw new Error(`${source.name} has an invalid central-directory entry at byte ${cursor}.`);
    }
    const flags = data.getUint16(8, true);
    const compressionMethod = data.getUint16(10, true);
    const crc32 = data.getUint32(16, true);
    const compressedSize32 = data.getUint32(20, true);
    const uncompressedSize32 = data.getUint32(24, true);
    const filenameLength = data.getUint16(28, true);
    const extraLength = data.getUint16(30, true);
    const commentLength = data.getUint16(32, true);
    const diskStart32 = data.getUint16(34, true);
    const localOffset32 = data.getUint32(42, true);
    const variableLength = filenameLength + extraLength + commentLength;
    const variable = await reader.read(cursor + 46, variableLength, signal);
    const filenameBytes = variable.subarray(0, filenameLength);
    const extra = variable.subarray(filenameLength, filenameLength + extraLength);
    const name = decodeFilename(filenameBytes, flags).replaceAll("\\", "/");
    const zip64 = parseZip64Extra(extra, compressedSize32, uncompressedSize32, localOffset32, diskStart32);
    if (zip64.diskStart !== 0) throw new Error("Entries split across ZIP disks are not supported.");
    if ((flags & 0x0001) !== 0) throw new Error(`${name} is encrypted; encrypted Takeout ZIPs are not supported.`);

    entries.push({
      index: entries.length,
      name,
      flags,
      compressionMethod,
      compressedSize: zip64.compressedSize,
      uncompressedSize: zip64.uncompressedSize,
      crc32,
      localHeaderOffset: zip64.localHeaderOffset,
      isDirectory: name.endsWith("/"),
    });
    cursor += 46 + variableLength;
    if (entries.length % 250 === 0) onProgress?.(entries.length, totalEntries);
  }

  if (entries.length !== totalEntries) {
    throw new Error(`${source.name} declares ${totalEntries} entries but ${entries.length} were indexed.`);
  }
  onProgress?.(entries.length, totalEntries);
  return { entries, centralDirectoryOffset, centralDirectorySize, zip64: isZip64 };
}

async function entryDataOffset(source: RangeSource, entry: ZipEntry, signal?: AbortSignal): Promise<number> {
  const header = await source.read(entry.localHeaderOffset, entry.localHeaderOffset + 30, signal);
  const data = view(header);
  if (data.getUint32(0, true) !== LOCAL_FILE_SIGNATURE) throw new Error(`${entry.name} has an invalid local ZIP header.`);
  const filenameLength = data.getUint16(26, true);
  const extraLength = data.getUint16(28, true);
  const offset = entry.localHeaderOffset + 30 + filenameLength + extraLength;
  if (offset + entry.compressedSize > source.size) throw new Error(`${entry.name} extends past the end of the archive.`);
  return offset;
}

async function inflateRaw(compressed: Uint8Array, maxOutputBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot decompress ZIP files. Use a current version of Chrome, Edge, or Firefox.");
  }
  const compressedCopy = new Uint8Array(compressed.byteLength);
  compressedCopy.set(compressed);
  const stream = new Blob([compressedCopy.buffer]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxOutputBytes) {
      await reader.cancel();
      throw new Error(`A ZIP entry expands past the ${maxOutputBytes}-byte safety limit.`);
    }
    chunks.push(value);
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
  return output;
}

export async function readZipEntry(
  source: RangeSource,
  entry: ZipEntry,
  maxOutputBytes = 32 * 1024 * 1024,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (entry.uncompressedSize > maxOutputBytes || entry.compressedSize > maxOutputBytes) {
    throw new Error(`${entry.name} exceeds the metadata safety limit.`);
  }
  const offset = await entryDataOffset(source, entry, signal);
  const compressed = entry.compressedSize === 0
    ? new Uint8Array()
    : await source.read(offset, offset + entry.compressedSize, signal);
  if (entry.compressionMethod === 0) return compressed;
  if (entry.compressionMethod === 8) return inflateRaw(compressed, maxOutputBytes);
  throw new Error(`${entry.name} uses unsupported ZIP compression method ${entry.compressionMethod}.`);
}

export async function readZipEntryPrefix(
  source: RangeSource,
  entry: ZipEntry,
  maxPrefixBytes = 512 * 1024,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const offset = await entryDataOffset(source, entry, signal);
  if (entry.compressionMethod === 0) {
    const length = Math.min(entry.uncompressedSize, maxPrefixBytes);
    return length === 0 ? new Uint8Array() : source.read(offset, offset + length, signal);
  }
  if (entry.compressionMethod !== 8) return new Uint8Array();
  if (typeof DecompressionStream === "undefined") return new Uint8Array();

  const chunkSize = 256 * 1024;
  let compressedCursor = 0;
  const compressedStream = new ReadableStream<BufferSource>({
    pull: async (controller) => {
      if (compressedCursor >= entry.compressedSize) {
        controller.close();
        return;
      }
      try {
        const length = Math.min(chunkSize, entry.compressedSize - compressedCursor);
        const chunk = await source.read(offset + compressedCursor, offset + compressedCursor + length, signal);
        compressedCursor += length;
        const transferableChunk = new Uint8Array(chunk.byteLength);
        transferableChunk.set(chunk);
        controller.enqueue(transferableChunk.buffer);
      } catch (error) {
        controller.error(error);
      }
    },
  });
  const reader = compressedStream.pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const prefix = new Uint8Array(Math.min(entry.uncompressedSize, maxPrefixBytes));
  let written = 0;
  try {
    while (written < prefix.byteLength) {
      const { value, done } = await reader.read();
      if (done) break;
      const length = Math.min(value.byteLength, prefix.byteLength - written);
      prefix.set(value.subarray(0, length), written);
      written += length;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return prefix.subarray(0, written);
}
