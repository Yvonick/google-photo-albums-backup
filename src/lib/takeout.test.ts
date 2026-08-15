import { describe, expect, it } from "vitest";
import type { DriveFileMetadata } from "./google-drive";
import { MemoryRangeSource } from "./range-source";
import { buildTakeoutManifest } from "./takeout";
import { storedZip } from "../test/zip-fixture";

describe("Takeout manifest builder", () => {
  it("maps album metadata, media membership, source URLs, and social fields", async () => {
    const bytes = storedZip([
      {
        name: "Takeout/Google Photos/Our trip/metadata.json",
        data: JSON.stringify({ title: "Our trip", description: "Summer", comments: [{ text: "Album comment" }] }),
      },
      {
        name: "Takeout/Google Photos/Our trip/IMG_0001.jpg",
        data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      },
      {
        name: "Takeout/Google Photos/Our trip/IMG_0001.jpg.supplemental-metadata.json",
        data: JSON.stringify({
          title: "IMG_0001.jpg",
          description: "At the lake",
          url: "https://photos.google.com/photo/unique-photo-id",
          comments: [{ actor: "A", text: "Lovely" }],
          photoTakenTime: { timestamp: "1786449600" },
        }),
      },
    ]);
    const metadata: DriveFileMetadata = {
      id: "drive-file-id",
      name: "takeout-001.zip",
      mimeType: "application/zip",
      size: bytes.byteLength,
      canDownload: true,
    };
    const manifest = await buildTakeoutManifest(
      [{ metadata, source: new MemoryRangeSource(metadata.name, bytes) }],
      { readExif: false },
    );

    expect(manifest.coverage.albumCount).toBe(1);
    expect(manifest.albums[0].title).toBe("Our trip");
    expect(manifest.albums[0].generalCommentsAndLikes).toHaveLength(1);
    expect(manifest.albums[0].entries).toHaveLength(1);
    expect(manifest.albums[0].entries[0].identity).toEqual({
      value: "https://photos.google.com/photo/unique-photo-id",
      basis: "google_photos_url",
      confidence: "high",
    });
    expect(manifest.albums[0].entries[0].commentsAndLikes).toHaveLength(1);
    expect(manifest.privacy.archiveUploadedToAppServer).toBe(false);
  });
});
