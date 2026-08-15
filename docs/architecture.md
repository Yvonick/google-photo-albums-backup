# MVP architecture: Google Takeout in Drive

Architecture date: 2026-08-11

## User journey

```text
Google Takeout                 Google Drive                    Browser-only app
-------------------------      ---------------------------     --------------------------
Select Google Photos      ->   Store Takeout ZIP part(s)  ->  OAuth with drive.file
Choose Add to Drive                                            Pick explicit ZIP part(s)
Choose ZIP                                                     Range-read ZIP metadata
                                                               Export small JSON manifest
```

The app cannot create or monitor the Takeout export job. Google owns that
screen and asynchronous workflow. Direct-to-Drive delivery removes the manual
download/re-upload step without expanding the app's permissions.

## Trust boundary

The deployable artifact is a static site. Google Identity Services issues a
short-lived OAuth access token directly to the browser. The token is kept in
memory and passed to the parser Web Worker. It is never placed in localStorage,
IndexedDB, a URL, analytics, or the output manifest.

The only authenticated content requests are from the worker to:

```text
GET https://www.googleapis.com/drive/v3/files/{fileId}?alt=media
Authorization: Bearer {ephemeral token}
Range: bytes={start}-{end}
```

The Drive API officially supports partial blob downloads with the `Range`
header. The implementation requires HTTP 206 for a partial request and aborts
if the server returns a full-file response.

## Permission model

The app requests only:

```text
https://www.googleapis.com/auth/drive.file
```

Google Drive Picker is the grant surface. The app receives access to files the
user explicitly selects, rather than read access to all Drive files. The Picker
is configured for multiple selection, list mode, and ZIP MIME types. The Cloud
project number is passed as Picker's Drive app ID.

## Remote ZIP reader

Every archive implements this abstraction:

```ts
interface RangeSource {
  readonly name: string;
  readonly size: number;
  read(start: number, endExclusive: number, signal?: AbortSignal): Promise<Uint8Array>;
}
```

The ZIP reader:

1. Reads at most the last 65,557 bytes to find the end-of-central-directory.
2. Follows the ZIP64 locator when 32-bit size or offset fields are saturated.
3. Scans the central directory through a 1 MiB rolling window.
4. Reads local entry headers only for relevant JSON or JPEG entries.
5. Inflates JSON with the browser Compression Streams API and enforces a 32 MiB
   per-entry metadata safety limit.
6. For deflated JPEGs, feeds compressed Drive ranges into a decompression stream
   and cancels after at most 512 KiB of output.

Nothing writes the input archive or media to browser-managed storage.

## Identity strategy

Identity is recorded with its basis and confidence:

1. `google_photos_url` — preferred, high confidence. It is preserved exactly
   from a Takeout sidecar because the URL shape is not a documented stable API.
2. `exif_identity_hint` — medium confidence. It combines available capture
   timestamp, subsecond/offset, camera make/model/serial, and dimensions.
3. `fallback_composite` — low confidence. Filename, uncompressed file size, and
   Takeout capture timestamp.

The MVP does not claim that EXIF is globally unique. A future optional full
content hash can be collision-resistant, but it would require reading every
media byte even if those bytes are immediately discarded.

## Manifest model

The versioned `0.1.0` JSON artifact contains:

- Source archive metadata and range-read counters
- Album or collection metadata
- An ordered list of typed media entries, with order provenance marked
  `takeout_archive_entry_order_unverified`
- Parsed common fields plus original Takeout sidecar objects
- Detected social and enrichment fields with JSON paths
- EXIF status and extracted identity-relevant fields
- Coverage counters, unmatched JSON files, warnings, and privacy assertions

Unmatched JSON is retained in the manifest. This lets fixture research discover
new Google Takeout shapes without the parser silently losing information.

## Operational limits and next steps

- A token expires after roughly one hour. Add resumable checkpoints and a
  user-gesture reauthorization flow before targeting very large libraries.
- Add HEIC/AVIF and TIFF EXIF prefix parsing.
- Validate central-directory memory/request behavior with very large ZIP64
  Takeout fixtures.
- Define sanitized fixtures for duplicate names, manual reordering, comments,
  likes, album-level discussion, and text/map/location enrichments.
- Add an optional encrypted local project file once the manifest schema settles.

## Official platform references

- [Google Identity Services token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model)
- [Google Drive Picker for web](https://developers.google.com/workspace/drive/picker/guides/web-picker)
- [Google Drive partial downloads](https://developers.google.com/workspace/drive/api/guides/manage-downloads)
- [Google Takeout Add to Drive delivery](https://support.google.com/photos/answer/3024190)
