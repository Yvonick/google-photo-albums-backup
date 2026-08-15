import type { DriveFileMetadata } from "./google-drive";
import { driveError } from "./google-drive";

export type RangeReadStats = {
  requests: number;
  bytesRead: number;
};

export interface RangeSource {
  readonly name: string;
  readonly size: number;
  readonly stats: RangeReadStats;
  read(start: number, endExclusive: number, signal?: AbortSignal): Promise<Uint8Array>;
}

function validateRange(start: number, endExclusive: number, size: number): void {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(endExclusive)) {
    throw new Error("Archive range offsets must be safe integers.");
  }
  if (start < 0 || endExclusive <= start || endExclusive > size) {
    throw new Error(`Invalid archive range ${start}-${endExclusive} for a ${size}-byte file.`);
  }
}

export class DriveRangeSource implements RangeSource {
  readonly name: string;
  readonly size: number;
  readonly stats: RangeReadStats = { requests: 0, bytesRead: 0 };

  constructor(
    readonly file: DriveFileMetadata,
    private readonly accessToken: string,
  ) {
    this.name = file.name;
    this.size = file.size;
    if (!file.canDownload) throw new Error(`${file.name} is not downloadable from this Google Drive account.`);
  }

  async read(start: number, endExclusive: number, signal?: AbortSignal): Promise<Uint8Array> {
    validateRange(start, endExclusive, this.size);
    const expectedLength = endExclusive - start;
    this.stats.requests += 1;

    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(this.file.id)}?alt=media&supportsAllDrives=true`,
      {
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          Range: `bytes=${start}-${endExclusive - 1}`,
        },
        signal,
      },
    );

    if (!response.ok) {
      throw new Error(await driveError(response, `Could not read ${this.name} from Google Drive.`));
    }

    if (response.status !== 206 && expectedLength !== this.size) {
      await response.body?.cancel();
      throw new Error(
        "Google Drive did not honor a byte-range request. Parsing stopped to avoid transferring the full archive.",
      );
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength !== expectedLength) {
      throw new Error(
        `Google Drive returned ${bytes.byteLength} bytes for a ${expectedLength}-byte range in ${this.name}.`,
      );
    }
    this.stats.bytesRead += bytes.byteLength;
    return bytes;
  }
}

export class MemoryRangeSource implements RangeSource {
  readonly size: number;
  readonly stats: RangeReadStats = { requests: 0, bytesRead: 0 };

  constructor(readonly name: string, private readonly bytes: Uint8Array) {
    this.size = bytes.byteLength;
  }

  async read(start: number, endExclusive: number): Promise<Uint8Array> {
    validateRange(start, endExclusive, this.size);
    const result = this.bytes.slice(start, endExclusive);
    this.stats.requests += 1;
    this.stats.bytesRead += result.byteLength;
    return result;
  }
}
