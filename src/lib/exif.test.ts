import { describe, expect, it } from "vitest";
import { parseJpegExif } from "./exif";

function jpegWithExif(): Uint8Array {
  const tiff = new Uint8Array(100);
  const data = new DataView(tiff.buffer);
  tiff.set([0x49, 0x49], 0);
  data.setUint16(2, 42, true);
  data.setUint32(4, 8, true);
  data.setUint16(8, 2, true);

  data.setUint16(10, 0x0112, true);
  data.setUint16(12, 3, true);
  data.setUint32(14, 1, true);
  data.setUint16(18, 6, true);

  data.setUint16(22, 0x8769, true);
  data.setUint16(24, 4, true);
  data.setUint32(26, 1, true);
  data.setUint32(30, 38, true);

  data.setUint16(38, 3, true);
  data.setUint16(40, 0x9003, true);
  data.setUint16(42, 2, true);
  data.setUint32(44, 20, true);
  data.setUint32(48, 80, true);
  data.setUint16(52, 0xa002, true);
  data.setUint16(54, 4, true);
  data.setUint32(56, 1, true);
  data.setUint32(60, 4032, true);
  data.setUint16(64, 0xa003, true);
  data.setUint16(66, 4, true);
  data.setUint32(68, 1, true);
  data.setUint32(72, 3024, true);
  tiff.set(new TextEncoder().encode("2026:08:11 12:34:56\0"), 80);

  const jpeg = new Uint8Array(2 + 2 + 2 + 6 + tiff.byteLength + 2);
  let offset = 0;
  jpeg.set([0xff, 0xd8, 0xff, 0xe1], offset); offset += 4;
  const segmentLength = 2 + 6 + tiff.byteLength;
  jpeg[offset++] = segmentLength >> 8;
  jpeg[offset++] = segmentLength & 0xff;
  jpeg.set([0x45, 0x78, 0x69, 0x66, 0, 0], offset); offset += 6;
  jpeg.set(tiff, offset); offset += tiff.byteLength;
  jpeg.set([0xff, 0xd9], offset);
  return jpeg;
}

describe("JPEG EXIF parser", () => {
  it("extracts identity-relevant TIFF fields", () => {
    const exif = parseJpegExif(jpegWithExif());
    expect(exif).toMatchObject({
      format: "jpeg",
      orientation: 6,
      dateTimeOriginal: "2026:08:11 12:34:56",
      width: 4032,
      height: 3024,
    });
  });
});
