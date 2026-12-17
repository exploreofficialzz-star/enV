# enV Music Downloader — Production Architecture

This document records the shared production path used by the Web, Android and iOS Music Downloader clients. The production media processor is a companion service to the enV website; it does not replace Vercel as the web host.

## Shared media processing

The Web client uses the enV URL-media gateway and the Render media processor. The Android and iOS clients use the same enV URL-media processor for online song and collection lookups and downloads. **Both native apps resolve supported public song, album and playlist URLs through the same enV URL-media processor.**

The public gateway routes online metadata and downloads through:

- `/api/backend/url-media/info` — inspect a public media page and, where requested and supported, expand a collection into individual public track URLs.
- `/api/backend/url-media/download` — request an individual media file from the shared processor.

The processor exposes the corresponding `POST /info` and `POST /download` routes. The existing Render processor is the heavy-processing service; Vercel remains responsible for the website and same-origin gateway. See [the processor deployment notes](../processor/README.md) for its production environment contract.

## Supported inputs and limits

The clients accept supported public song, album and playlist pages, plus direct HTTPS audio-file URLs. Provider registration is not a promise that every individual URL is downloadable: availability can vary by provider, region, content rights, URL type and the source platform's access rules.

The shared provider registry currently covers YouTube and YouTube Music, TikTok, Facebook, Instagram, X, Audiomack, SoundCloud, Bandcamp, Mixcloud, Audius, Jamendo, HearThis, BandLab, Boomplay, ZingMP3, NetEase Music, Yandex Music, Archive.org, Audioboom, ReverbNation, SoundClick, Spreaker, Podomatic and Freesound. Direct media files and supported generic public pages are handled by the processor's corresponding media-extraction paths.

Collection inspection is explicitly requested and capped at 50 items. The Web interface previews the first ten tracks before the user expands the list; the native clients apply the same collection limit. A failed single-track metadata lookup may fall back to an individual download path, but a failed album or playlist lookup is not silently converted into one track.

## Processing and safety

- The processor validates public HTTP(S) destinations and redirects; private, loopback, link-local and cloud-metadata addresses are rejected.
- Download size and duration limits apply to media output. Live streams and unsupported formats fail with explicit reasons instead of being presented as successful downloads.
- Provider cookies and proxy configuration are server-side operator settings. They are not sent to the browser or native clients.
- The app does not bypass sign-in, age restrictions, DRM, membership gates or other source access controls.

Only download media you own or have permission to save, and follow the relevant source platform's terms.
