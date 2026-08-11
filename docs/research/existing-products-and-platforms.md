# Existing products and platform research

Research date: 2026-08-11

## Executive summary

No exact current product was found that exports only the Google Photos album
architecture while preserving manual order, comments, likes, album-level
discussion, and interleaved enrichments.

The closest tools are either media-backup utilities or Google Takeout cleanup
tools. Their reusable value is in Takeout filename matching, deduplication, and
album membership reconstruction. They do not appear to preserve the complete
story-like album model requested here.

More importantly, a normal OAuth dialog cannot provide full-library access.
Google restricted the Library API on 31 March 2025 to app-created albums and
media. A realistic product must treat Google Takeout as its primary data source
unless Google introduces a new export API for Photos or grants a partner-only
capability.

## Comparison

| Product or platform | Acquisition method | What it does well | Gap against this project |
| --- | --- | --- | --- |
| [Google Takeout](https://support.google.com/photos/answer/3024190) | Google account export | Official export; preserves extra Photos metadata such as comments in secondary JSON files | Includes media payloads, is asynchronous, and has no documented stable schema for album order/enrichment placement |
| [Google Photos Library API](https://developers.google.com/photos/support/updates) | OAuth/API | Structured access to albums and media created by the app | Since 31 March 2025 it cannot enumerate the user's pre-existing library; shared-album endpoints were removed |
| [Google Photos Picker API](https://developers.google.com/photos/picker/guides/get-started-picker) | Interactive Google picker | User-controlled access to selected media | Selects media, not a full account model; does not expose comments, likes, album discussion, or enrichment placement |
| [Google Data Portability API](https://developers.google.com/data-portability/user-guide/scopes) | OAuth/export job | First-party pattern for account-linked, asynchronous exports | Google Photos is not present in the currently documented supported scopes, so it is not a direct Takeout replacement for this use case |
| [GooglePhotosTakeoutHelper](https://github.com/TheLastGimbus/GooglePhotosTakeoutHelper) | Local Takeout parser | Mature handling of messy sidecar filenames, dates, and album-oriented output | Media migration/cleanup focus; no documented preservation of comments, likes, album-level discussion, or interleaved text/map entries |
| [gphotos-sync](https://github.com/gilesknap/gphotos-sync) | Legacy Photos Library API | Historically downloaded media and represented album membership | Archived and blocked by the 2025 API model; media-backup focus; not a complete architecture backup |
| [rclone Google Photos backend](https://rclone.org/googlephotos/) | Legacy Photos Library API | Filesystem-like views of media and albums | Current documentation says only app-uploaded files appear after the API changes; no social history or enrichments |
| [PhotoPrism Google Photos migration](https://docs.photoprism.app/user-guide/use-cases/google/) | Takeout import | Reads title, caption, location, and dates from sidecars | Album import is not native; comments, likes, order, and enrichments are outside its documented import model |
| [`photos-in-order.py`](https://gist.github.com/one-data-cookie/ed91cc06ad47b207ac50304cd7e7193e) | Takeout plus saved Google Photos HTML | Demonstrates that live album HTML can be correlated with Takeout photo URLs to recover manual order | Manual and brittle proof of concept; does not recover the complete album model |

## What can be reused

The strongest reusable prior art is not a whole product but a set of parsing
techniques:

- Sidecar-to-media matching despite truncated filenames, duplicate suffixes,
  edited variants, and changing `.supplemental-metadata.json` conventions.
- Album membership reconstruction from Takeout directories without retaining
  duplicate media files.
- Correlation using the stable-looking photo URL/ID in JSON sidecars.
- Streaming ZIP processing so large exports do not need to be fully extracted
  or uploaded.

## Product opportunity

Existing tools optimize for moving the photos. This project can occupy a
different niche: treat albums as authored documents and shared histories. The
primary artifact would be a small, versioned manifest that records album
entries, social activity, source provenance, and known gaps.

The UI should say â€œConnect to Googleâ€ only if it accurately explains the data
flow. In the MVP, account connection can launch or guide the Takeout export,
but the actual album data arrives through user-selected Takeout ZIP files. The
app should not imply that OAuth itself grants full-library access.

## Sources and reliability notes

Platform feasibility is based primarily on current Google documentation:

- [Google Photos API changes](https://developers.google.com/photos/support/updates)
- [Google Photos authorization scopes](https://developers.google.com/photos/overview/authorization)
- [Google Photos enrichment model](https://developers.google.com/photos/library/guides/add-enrichments)
- [Google Takeout download and metadata behavior](https://support.google.com/photos/answer/3024190)
- [Data Portability API supported scopes](https://developers.google.com/data-portability/user-guide/scopes)

Tool capabilities are based on their own repositories or product
documentation. Claims about missing Takeout ordering and enrichment placement
must still be validated against fresh sample exports; Google does not publish a
complete Google Photos Takeout schema.

