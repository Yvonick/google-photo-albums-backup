# Google Photo Albums backup

A privacy-first web tool that backs up Google Photos album architecture without
storing the photo or video files themselves.

The MVP uses Google Takeout's **Add to Drive** delivery option, Google Identity
Services, and Google Drive Picker. The Takeout ZIPs remain in Drive. A Web
Worker makes authenticated byte-range requests directly from the browser,
reads ZIP indexes and metadata sidecars, optionally inspects small JPEG EXIF
prefixes, and produces a compact JSON manifest.

## What the MVP preserves

- Album names, descriptions, and album-folder membership
- Media filenames, file sizes, and Takeout paths
- Google Photos source URLs when present in Takeout sidecars
- Photo descriptions, timestamps, and location objects
- Raw Takeout JSON so undocumented fields are not silently discarded
- Detected comments, likes, reactions, and enrichment-shaped fields
- JPEG EXIF identity hints such as capture time, dimensions, camera model, and
  camera serial number when present
- Field limitations and provenance warnings

Takeout does not document that ZIP entry order equals manual Google Photos
album order. The manifest therefore preserves observed archive order but marks
it as unverified. EXIF is also only an identity hint, not a guaranteed unique
identifier; a Google Photos URL is preferred.

## Data flow

1. The user opens Google Takeout with Photos selected.
2. In Takeout, the user chooses **Add to Drive** and **.zip**.
3. Google creates the archive in the user's Drive; no manual download is needed.
4. The app requests the narrow `drive.file` OAuth scope.
5. Drive Picker grants this app access only to the ZIP parts the user selects.
6. A browser Web Worker reads selected byte ranges from Drive. It stops if
   Drive does not honor range requests, preventing an accidental full transfer.
7. The browser creates a versioned JSON manifest for the user to download.

There is no application backend in the MVP. OAuth tokens, ZIP bytes, media
prefixes, and output manifests are not sent to or stored by an app server.

See [the architecture](docs/architecture.md),
[the research report](docs/research/existing-products-and-platforms.md), and
[the feasibility matrix](docs/research/feasibility.md).

## Local setup

Prerequisites: Node.js 20.19+ or 22.12+ and a Google Cloud project.

1. Enable **Google Drive API** and **Google Picker API** in the project.
2. Configure an OAuth consent screen. While the app is in testing, add the
   Google accounts that will test it.
3. Create an OAuth 2.0 Client ID of type **Web application**. Add
   `http://localhost:5173` as an authorized JavaScript origin.
4. Create a browser API key for Picker and restrict it to the app's web origins
   and the Google Picker API.
5. Copy `.env.example` to `.env.local` and provide:
   - `VITE_GOOGLE_CLIENT_ID`: the web OAuth client ID
   - `VITE_GOOGLE_API_KEY`: the browser API key
   - `VITE_GOOGLE_CLOUD_PROJECT_NUMBER`: the numeric Cloud project number
6. Install and run:

   ```sh
   npm install
   npm run dev
   ```

For production, add the production origin to both the OAuth client's authorized
JavaScript origins and the API key website restrictions. Environment values
prefixed with `VITE_` are public build-time configuration; never put a client
secret in this project.

## Commands

```sh
npm run dev       # local development server
npm run build     # type-check and create the production bundle
npm test          # parser unit tests
npm run preview   # preview the production bundle
```

## Current limits

- Google still requires the user to initiate Takeout; there is no public API
  that starts a Google Photos Takeout job for the app.
- The MVP parses ZIP and ZIP64 archives, not TGZ archives or spanned ZIP disks.
- JPEG EXIF is supported. Other photo formats remain represented through their
  Takeout sidecars and filenames, with EXIF marked as unsupported.
- Access tokens are short-lived and kept only in memory. A very long run may
  require reconnecting and restarting; resumable parsing is a later milestone.
- Takeout schema coverage needs validation against sanitized current fixtures,
  especially for manual order, comments, likes, and interleaved enrichments.

## Verification

The repository includes tests for stored ZIP range reads, Unicode Takeout
paths, manifest construction, sidecar/social-field mapping, and JPEG EXIF.

## License

No license has been selected yet.
