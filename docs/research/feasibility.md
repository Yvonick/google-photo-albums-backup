# Feasibility and acquisition strategy

Research date: 2026-08-11

## Recommended acquisition strategy

Use Google Takeout as the primary source and process it locally in the browser.
Do not build the MVP on the Photos Library API: Google explicitly limits its
read operations to content created by the same app. The implemented MVP uses
Takeout's **Add to Drive** delivery method so the archive does not need to be
manually downloaded and reopened.

The web app can offer a Google-account-oriented flow, but it should be honest:

1. Open or explain the Google Takeout flow for Google Photos.
2. Ask the user to choose **Add to Drive** and **ZIP**, then wait for Google to
   create the archive.
3. Use Google Identity Services and Drive Picker with `drive.file` so the user
   grants access only to selected ZIP parts.
4. Use authenticated HTTP byte ranges from a Web Worker to read the ZIP index,
   JSON sidecars, and optional JPEG EXIF prefixes directly from Drive.
5. Retain only structural metadata in memory and never persist media bytes.
6. Generate a coverage report and a small architecture manifest.

The app still cannot initiate Takeout or receive a temporary Takeout email link
through an API. The archive must first exist in the user's Drive. It counts
against that account's Drive storage until the user deletes it.

## Field coverage matrix

| Requested field | Likely source | Current confidence | Main risk |
| --- | --- | --- | --- |
| Album name | Takeout album directory and/or album metadata JSON | High | Name collisions and filesystem sanitization |
| Ordered photo filenames | Takeout membership plus optional live-page capture | Low | Takeout does not appear to preserve manual order |
| Photo comments | Per-item Takeout sidecar JSON | Medium-high | Schema and completeness are undocumented; deleted comments cannot be recovered |
| Photo like history | Takeout sidecars or album activity data | Low | May expose only a count, incomplete actor data, or no history |
| Album-level comments | Takeout album/activity data | Low | May be mixed with photo comments or omitted |
| Intermediate titles | Takeout album metadata and optional live-page capture | Low | Text may be exported without its position relative to photos |
| Location/map enrichments | Optional live-page capture | Low | Takeout representation and ordering are undocumented |
| Album description | Takeout album metadata | Medium | Must distinguish description from interleaved text enrichments |

"Likely" is deliberately not "supported." The first engineering spike must
replace these assumptions with evidence from current exports.

## Why the Google Photos APIs are insufficient

- The `photoslibrary.readonly`, `photoslibrary.sharing`, and broad
  `photoslibrary` scopes were removed on 31 March 2025.
- Album and media list/get/search methods now return only content created by the
  app.
- Shared-album methods were removed.
- The Picker API lets the user select media but does not return a complete
  account-level album graph.
- The Library API documents how to add text, location, and map enrichments to
  app-created albums, but it does not provide a viable read path for enrichments
  in existing albums.

Sources: [Google Photos API updates](https://developers.google.com/photos/support/updates),
[authorization scopes](https://developers.google.com/photos/overview/authorization), and
[enrichments](https://developers.google.com/photos/library/guides/add-enrichments).

## Proposed manifest principles

- Version the schema from the first prototype.
- Model album contents as an ordered list of typed entries, not as a photo list
  with separate text metadata.
- Preserve original filenames and source IDs/URLs, but never treat a filename
  as globally unique.
- Store comments and likes as events with actor and timestamp fields that may be
  null when the source omits them.
- Add field-level provenance such as `takeout_sidecar`, `takeout_album`, or
  `browser_capture`.
- Record omissions and parser warnings in the output.
- Hash media streams only if the user explicitly enables it; the default path
  should skip media bytes entirely.

## First validation spike

Create several small test albums in a disposable Google account containing:

- Deliberately shuffled photos with duplicate filenames
- A photo description
- Photo-level comments and likes from two accounts
- An album-level comment
- Two intermediate text titles
- A location and a map enrichment
- An edited photo and an item that appears in two albums

Export the albums through Takeout, then inventory every non-media entry and map
each requested field to its exact source path and JSON key. Repeat after a small
album edit to determine whether identifiers are stable.

## Decision gate after the spike

- If Takeout preserves the full ordered entry stream, build a pure local web
  parser.
- If it preserves content but not ordering, evaluate an explicit,
  user-initiated browser capture companion for order/enrichments.
- If comments or likes are absent or incomplete, document them as unsupported;
  do not scrape private endpoints or promise a complete history.
