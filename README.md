# Google Photo Albums backup

An architecture-only backup tool for Google Photos albums.

The project aims to preserve the structure and social context of albums without
copying the photo or video binaries themselves. A backup should be portable,
human-readable, and explicit about anything Google did not make available.

## Discovery status

Research completed on 2026-08-11 found an important platform constraint: since
31 March 2025, the Google Photos Library API can only list albums and media
created by the requesting app. It cannot enumerate a person's existing Google
Photos albums. The Picker API only exposes media that the user selects and does
not expose the complete album architecture.

The recommended MVP is therefore a privacy-first, local Takeout parser:

1. Explain the limitation and send the signed-in user to Google Takeout with
   Google Photos selected.
2. Let the user open the downloaded ZIP files in the web app.
3. Parse metadata locally in the browser and ignore media bytes.
4. Export a versioned JSON backup plus optional Markdown/CSV views.
5. Report fields that could not be recovered instead of guessing them.

See [the research report](docs/research/existing-products-and-platforms.md) and
[the feasibility matrix](docs/research/feasibility.md).

## Intended backup content

- Album name and description
- Ordered album entries
- Photo/video filenames and stable source references where available
- Photo-level comments and likes, including authors and timestamps where
  present in the source export
- Album-level comments
- Intermediate text, location, and map enrichments
- Provenance for every recovered field

## Non-goals

- Backing up photo or video binaries
- Modifying the user's Google Photos library
- Claiming a complete backup when Google omits source data
- Uploading a user's Takeout archive to a server by default

## Proposed first milestone

Build an export-fixture inspector before the web UI. It should inventory the
actual files and JSON shapes from several small, sanitized Takeout exports and
produce a coverage report for each target field. The fixture study is required
because Takeout formats change and public documentation does not specify the
full Google Photos export schema.

## License

No license has been selected yet.

