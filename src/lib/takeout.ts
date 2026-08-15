import { exifIdentityHint, parseJpegExif, type ExifSummary } from "./exif";
import type { DriveFileMetadata } from "./google-drive";
import type { RangeSource } from "./range-source";
import { indexZip, readZipEntry, readZipEntryPrefix, type ZipEntry, type ZipIndex } from "./zip";

const MEDIA_EXTENSIONS = new Set([
  "3g2", "3gp", "arw", "avi", "avif", "cr2", "dng", "gif", "heic", "heif", "jpeg", "jpg",
  "m4v", "mkv", "mod", "mov", "mp4", "mpg", "mts", "nef", "orf", "png", "raf", "raw", "rw2",
  "tif", "tiff", "tod", "webm", "webp", "wmv",
]);
const MAX_JSON_BYTES = 32 * 1024 * 1024;
const EXIF_PREFIX_BYTES = 512 * 1024;

export type ParsePhase = "indexing" | "metadata" | "exif" | "finalizing";

export type ParseProgress = {
  phase: ParsePhase;
  archiveName: string;
  completed: number;
  total: number;
  detail: string;
};

export type TakeoutArchiveInput = {
  source: RangeSource;
  metadata: DriveFileMetadata;
};

export type TakeoutParseOptions = {
  readExif: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: ParseProgress) => void;
};

export type DetectedField = {
  path: string;
  value: unknown;
};

export type PhotoIdentity = {
  value: string;
  basis: "google_photos_url" | "exif_identity_hint" | "fallback_composite";
  confidence: "high" | "medium" | "low";
};

export type AlbumEntryManifest = {
  type: "media";
  position: number;
  positionProvenance: "takeout_archive_entry_order_unverified";
  archive: string;
  archivePath: string;
  fileName: string;
  fileSize: number;
  mediaType: "photo" | "video" | "unknown";
  identity: PhotoIdentity;
  googlePhotosUrl?: string;
  title?: string;
  description?: string;
  photoTakenTime?: unknown;
  creationTime?: unknown;
  geoData?: unknown;
  geoDataExif?: unknown;
  commentsAndLikes: DetectedField[];
  exif?: ExifSummary;
  exifStatus: "read" | "not_found" | "unsupported_format" | "disabled" | "error";
  exifError?: string;
  sourceSidecarPath?: string;
  takeoutSidecar?: unknown;
};

export type AlbumManifest = {
  id: string;
  takeoutPath: string;
  title: string;
  description?: string;
  kind: "album" | "year_collection" | "unclassified_collection";
  orderConfidence: "unknown";
  orderWarning: string;
  generalCommentsAndLikes: DetectedField[];
  detectedEnrichments: DetectedField[];
  takeoutMetadata?: unknown;
  entries: AlbumEntryManifest[];
};

export type ArchitectureManifest = {
  schemaVersion: "0.1.0";
  createdAt: string;
  source: {
    type: "google_takeout_in_drive";
    archives: Array<{
      name: string;
      driveFileId: string;
      size: number;
      modifiedTime?: string;
      md5Checksum?: string;
      zip64: boolean;
      entriesIndexed: number;
      bytesReadByApp: number;
      rangeRequests: number;
    }>;
  };
  privacy: {
    mediaStored: false;
    archiveUploadedToAppServer: false;
    processingLocation: "browser";
  };
  albums: AlbumManifest[];
  unmatchedJson: Array<{ archive: string; path: string; value?: unknown; error?: string }>;
  coverage: {
    albumCount: number;
    mediaEntryCount: number;
    entriesWithGooglePhotosUrl: number;
    entriesWithDetectedSocialData: number;
    entriesWithExif: number;
    albumMetadataFiles: number;
    unmatchedJsonFiles: number;
  };
  warnings: string[];
};

type JsonRecord = {
  archiveName: string;
  entry: ZipEntry;
  value?: Record<string, unknown>;
  error?: string;
  used: boolean;
};

type ArchiveContext = {
  input: TakeoutArchiveInput;
  zip: ZipIndex;
  json: JsonRecord[];
};

type MutableAlbum = Omit<AlbumManifest, "entries"> & {
  entries: Array<Omit<AlbumEntryManifest, "position">>;
};

function baseName(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash >= 0 ? path.slice(slash + 1) : path;
}

function directoryName(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash >= 0 ? path.slice(0, slash) : "";
}

function extension(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function isMedia(entry: ZipEntry): boolean {
  return !entry.isDirectory && MEDIA_EXTENSIONS.has(extension(entry.name));
}

function isJson(entry: ZipEntry): boolean {
  return !entry.isDirectory && entry.name.toLowerCase().endsWith(".json");
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function takeoutCollectionPath(path: string): string | null {
  const normalized = path.replace(/^\/+/, "");
  const marker = "Google Photos/";
  const markerIndex = normalized.indexOf(marker);
  if (markerIndex < 0) return null;
  const after = normalized.slice(markerIndex + marker.length);
  const directory = directoryName(after);
  return directory || null;
}

function albumKind(path: string, hasMetadata: boolean): AlbumManifest["kind"] {
  if (/^Photos from \d{4}(?:\/|$)/i.test(path)) return "year_collection";
  return hasMetadata ? "album" : "unclassified_collection";
}

function stableAlbumId(path: string): string {
  let hash = 2166136261;
  for (let i = 0; i < path.length; i += 1) {
    hash ^= path.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `takeout-album-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function collectDetectedFields(
  value: unknown,
  matcher: RegExp,
  path = "$",
  result: DetectedField[] = [],
  depth = 0,
): DetectedField[] {
  if (depth > 8 || result.length >= 100 || value === null || typeof value !== "object") return result;
  if (Array.isArray(value)) {
    value.slice(0, 1000).forEach((item, index) => collectDetectedFields(item, matcher, `${path}[${index}]`, result, depth + 1));
    return result;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const childPath = `${path}.${key}`;
    if (matcher.test(key)) result.push({ path: childPath, value: child });
    if (result.length >= 100) break;
    collectDetectedFields(child, matcher, childPath, result, depth + 1);
  }
  return result;
}

function socialFields(value: unknown): DetectedField[] {
  return collectDetectedFields(value, /comment|like|favorite|reaction/i);
}

function enrichmentFields(value: unknown): DetectedField[] {
  return collectDetectedFields(value, /enrichment|map|location|textEnrichment|titleSection/i);
}

function googlePhotosUrl(sidecar?: Record<string, unknown>): string | undefined {
  const direct = asString(sidecar?.url);
  if (direct) return direct;
  const candidates = collectDetectedFields(sidecar, /^url$/i);
  return candidates.map((candidate) => asString(candidate.value)).find((value) => value?.includes("photos.google.com"));
}

function identityFor(
  fileName: string,
  fileSize: number,
  sidecar: Record<string, unknown> | undefined,
  exif: ExifSummary | undefined,
): PhotoIdentity {
  const url = googlePhotosUrl(sidecar);
  if (url) return { value: url, basis: "google_photos_url", confidence: "high" };
  const hint = exif ? exifIdentityHint(exif) : undefined;
  if (hint) return { value: hint, basis: "exif_identity_hint", confidence: "medium" };
  const taken = sidecar?.photoTakenTime as { timestamp?: unknown } | undefined;
  const timestamp = asString(taken?.timestamp) ?? "unknown-time";
  return {
    value: `${fileName}|${fileSize}|${timestamp}`,
    basis: "fallback_composite",
    confidence: "low",
  };
}

function sidecarStem(name: string): string {
  return name
    .replace(/\.supplemental-metadata\.json$/i, "")
    .replace(/\.json$/i, "");
}

function findSidecar(media: ZipEntry, records: JsonRecord[]): JsonRecord | undefined {
  const mediaDirectory = directoryName(media.name);
  const mediaName = baseName(media.name);
  const sameDirectory = records.filter((record) => !record.used && directoryName(record.entry.name) === mediaDirectory);
  const exact = sameDirectory.find((record) => sidecarStem(baseName(record.entry.name)) === mediaName);
  if (exact) return exact;
  const titleMatch = sameDirectory.find((record) => asString(record.value?.title) === mediaName);
  if (titleMatch) return titleMatch;
  return undefined;
}

function metadataRecordFor(path: string, records: JsonRecord[]): JsonRecord | undefined {
  return records.find((record) =>
    !record.used &&
    directoryName(record.entry.name).endsWith(path) &&
    baseName(record.entry.name).toLowerCase() === "metadata.json"
  );
}

async function parseJsonRecords(context: ArchiveContext, options: TakeoutParseOptions, start: number, total: number): Promise<number> {
  let completed = start;
  for (const entry of context.zip.entries.filter(isJson)) {
    options.signal?.throwIfAborted();
    const record: JsonRecord = { archiveName: context.input.source.name, entry, used: false };
    try {
      const bytes = await readZipEntry(context.input.source, entry, MAX_JSON_BYTES, options.signal);
      const parsed = JSON.parse(new TextDecoder("utf-8").decode(bytes)) as unknown;
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        record.value = parsed as Record<string, unknown>;
      } else {
        record.error = "JSON root is not an object.";
      }
    } catch (error) {
      record.error = error instanceof Error ? error.message : String(error);
    }
    context.json.push(record);
    completed += 1;
    options.onProgress?.({
      phase: "metadata",
      archiveName: context.input.source.name,
      completed,
      total,
      detail: baseName(entry.name),
    });
  }
  return completed;
}

async function readExifForMedia(
  source: RangeSource,
  entry: ZipEntry,
  options: TakeoutParseOptions,
): Promise<{ exif?: ExifSummary; status: AlbumEntryManifest["exifStatus"]; error?: string }> {
  if (!options.readExif) return { status: "disabled" };
  if (!/\.jpe?g$/i.test(entry.name)) return { status: "unsupported_format" };
  try {
    const prefix = await readZipEntryPrefix(source, entry, EXIF_PREFIX_BYTES, options.signal);
    const exif = parseJpegExif(prefix) ?? undefined;
    return exif ? { exif, status: "read" } : { status: "not_found" };
  } catch (error) {
    return { status: "error", error: error instanceof Error ? error.message : String(error) };
  }
}

export async function buildTakeoutManifest(
  archives: TakeoutArchiveInput[],
  options: TakeoutParseOptions,
): Promise<ArchitectureManifest> {
  if (!archives.length) throw new Error("Select at least one Takeout ZIP file.");
  const contexts: ArchiveContext[] = [];
  const warnings = [
    "Takeout does not document album entry order. Entry positions reflect archive order and must not be treated as verified manual album order.",
    "Detected comments, likes, and enrichments are preserved from matching JSON keys, but Google does not document their completeness.",
    "EXIF identity hints are not guaranteed unique. A Google Photos URL is preferred whenever Takeout provides one.",
  ];

  for (let archiveIndex = 0; archiveIndex < archives.length; archiveIndex += 1) {
    const input = archives[archiveIndex];
    const zip = await indexZip(input.source, (indexed, total) => options.onProgress?.({
      phase: "indexing",
      archiveName: input.source.name,
      completed: indexed,
      total,
      detail: `Archive ${archiveIndex + 1} of ${archives.length}`,
    }), options.signal);
    contexts.push({ input, zip, json: [] });
  }

  const jsonTotal = contexts.reduce((sum, context) => sum + context.zip.entries.filter(isJson).length, 0);
  let jsonCompleted = 0;
  for (const context of contexts) jsonCompleted = await parseJsonRecords(context, options, jsonCompleted, jsonTotal);

  const albums = new Map<string, MutableAlbum>();
  const mediaTotal = contexts.reduce((sum, context) => sum + context.zip.entries.filter(isMedia).length, 0);
  let mediaCompleted = 0;
  let albumMetadataFiles = 0;

  for (const context of contexts) {
    const collectionPaths = new Set<string>();
    for (const entry of context.zip.entries) {
      if (!isMedia(entry) && !(isJson(entry) && baseName(entry.name).toLowerCase() === "metadata.json")) continue;
      const path = takeoutCollectionPath(entry.name);
      if (path) collectionPaths.add(path);
    }

    for (const path of collectionPaths) {
      const albumMetadata = metadataRecordFor(path, context.json);
      if (albumMetadata) {
        albumMetadata.used = true;
        albumMetadataFiles += 1;
      }
      const metadata = albumMetadata?.value;
      const current = albums.get(path);
      if (!current) {
        albums.set(path, {
          id: stableAlbumId(path),
          takeoutPath: path,
          title: asString(metadata?.title) ?? baseName(path),
          description: asString(metadata?.description),
          kind: albumKind(path, Boolean(albumMetadata)),
          orderConfidence: "unknown",
          orderWarning: "Takeout archive entry order is preserved here, but it is not documented as Google Photos manual album order.",
          generalCommentsAndLikes: socialFields(metadata),
          detectedEnrichments: enrichmentFields(metadata),
          takeoutMetadata: metadata,
          entries: [],
        });
      } else if (!current.takeoutMetadata && metadata) {
        current.takeoutMetadata = metadata;
        current.title = asString(metadata.title) ?? current.title;
        current.description = asString(metadata.description) ?? current.description;
        current.kind = albumKind(path, true);
        current.generalCommentsAndLikes = socialFields(metadata);
        current.detectedEnrichments = enrichmentFields(metadata);
      }
    }

    for (const media of context.zip.entries.filter(isMedia)) {
      options.signal?.throwIfAborted();
      const collectionPath = takeoutCollectionPath(media.name);
      if (!collectionPath) continue;
      const album = albums.get(collectionPath);
      if (!album) continue;
      const sidecarRecord = findSidecar(media, context.json);
      if (sidecarRecord) sidecarRecord.used = true;
      const sidecar = sidecarRecord?.value;
      const exifResult = await readExifForMedia(context.input.source, media, options);
      mediaCompleted += 1;
      options.onProgress?.({
        phase: "exif",
        archiveName: context.input.source.name,
        completed: mediaCompleted,
        total: mediaTotal,
        detail: baseName(media.name),
      });

      const url = googlePhotosUrl(sidecar);
      album.entries.push({
        type: "media",
        positionProvenance: "takeout_archive_entry_order_unverified",
        archive: context.input.source.name,
        archivePath: media.name,
        fileName: baseName(media.name),
        fileSize: media.uncompressedSize,
        mediaType: /\.(?:mp4|mov|m4v|mpg|mpeg|avi|mkv|webm|wmv|3gp|3g2|mts|mod|tod)$/i.test(media.name)
          ? "video"
          : "photo",
        identity: identityFor(baseName(media.name), media.uncompressedSize, sidecar, exifResult.exif),
        googlePhotosUrl: url,
        title: asString(sidecar?.title),
        description: asString(sidecar?.description),
        photoTakenTime: sidecar?.photoTakenTime,
        creationTime: sidecar?.creationTime,
        geoData: sidecar?.geoData,
        geoDataExif: sidecar?.geoDataExif,
        commentsAndLikes: socialFields(sidecar),
        exif: exifResult.exif,
        exifStatus: exifResult.status,
        exifError: exifResult.error,
        sourceSidecarPath: sidecarRecord?.entry.name,
        takeoutSidecar: sidecar,
      });
    }
  }

  options.onProgress?.({ phase: "finalizing", archiveName: "", completed: 1, total: 1, detail: "Building manifest" });
  const finalizedAlbums: AlbumManifest[] = [...albums.values()]
    .map((album) => ({
      ...album,
      entries: album.entries.map((entry, index) => ({ ...entry, position: index })),
    }))
    .sort((a, b) => a.title.localeCompare(b.title));

  const unmatchedJson = contexts.flatMap((context) => context.json
    .filter((record) => !record.used)
    .map((record) => ({
      archive: record.archiveName,
      path: record.entry.name,
      value: record.value,
      error: record.error,
    })));
  const allEntries = finalizedAlbums.flatMap((album) => album.entries);

  return {
    schemaVersion: "0.1.0",
    createdAt: new Date().toISOString(),
    source: {
      type: "google_takeout_in_drive",
      archives: contexts.map(({ input, zip }) => ({
        name: input.metadata.name,
        driveFileId: input.metadata.id,
        size: input.metadata.size,
        modifiedTime: input.metadata.modifiedTime,
        md5Checksum: input.metadata.md5Checksum,
        zip64: zip.zip64,
        entriesIndexed: zip.entries.length,
        bytesReadByApp: input.source.stats.bytesRead,
        rangeRequests: input.source.stats.requests,
      })),
    },
    privacy: {
      mediaStored: false,
      archiveUploadedToAppServer: false,
      processingLocation: "browser",
    },
    albums: finalizedAlbums,
    unmatchedJson,
    coverage: {
      albumCount: finalizedAlbums.filter((album) => album.kind === "album").length,
      mediaEntryCount: allEntries.length,
      entriesWithGooglePhotosUrl: allEntries.filter((entry) => entry.googlePhotosUrl).length,
      entriesWithDetectedSocialData: allEntries.filter((entry) => entry.commentsAndLikes.length).length,
      entriesWithExif: allEntries.filter((entry) => entry.exif).length,
      albumMetadataFiles,
      unmatchedJsonFiles: unmatchedJson.length,
    },
    warnings,
  };
}
