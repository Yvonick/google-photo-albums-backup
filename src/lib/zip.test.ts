import { describe, expect, it } from "vitest";
import { MemoryRangeSource } from "./range-source";
import { indexZip, readZipEntry } from "./zip";
import { storedZip } from "../test/zip-fixture";

describe("ZIP range reader", () => {
  it("indexes UTF-8 paths and reads a stored entry without reading the whole archive at once", async () => {
    const archive = storedZip([
      { name: "Takeout/Google Photos/Voyage à Lyon/metadata.json", data: "{\"title\":\"Lyon\"}" },
      { name: "Takeout/Google Photos/Voyage à Lyon/photo.jpg", data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) },
    ]);
    const source = new MemoryRangeSource("takeout.zip", archive);
    const index = await indexZip(source);

    expect(index.zip64).toBe(false);
    expect(index.entries).toHaveLength(2);
    expect(index.entries[0].name).toContain("Voyage à Lyon");
    const content = await readZipEntry(source, index.entries[0]);
    expect(new TextDecoder().decode(content)).toBe("{\"title\":\"Lyon\"}");
    expect(source.stats.requests).toBeGreaterThan(1);
  });
});
