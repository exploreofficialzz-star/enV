# Music Downloader — production behavior and platform parity

## Purpose

enV Music Downloader accepts authorized public music pages and direct HTTPS audio-file URLs. It inspects a source, previews the downloadable tracks it can resolve, and downloads selected media through the shared enV URL-media backend. It also supports local music-file import and organization in the native clients.

A provider appearing in the supported-provider registry does not guarantee that every item on that provider can be downloaded. Availability depends on the public URL, the provider's current page/API behavior, region, media format, and the permissions attached to that content. enV does not bypass authentication, subscriptions, DRM, geographic restrictions, copyright controls, or a provider's download restrictions.

## Supported source types

The Web source validator accepts:
- Direct HTTPS audio-file URLs with a recognized audio extension, including MP3, M4A, AAC, WAV, FLAC, OGG/OGA, Opus, AIFF/AIF, WMA and WebM.
- Public music/media pages from registered providers.
- Other public HTTPS pages through the generic Web resolver, subject to the processor's egress, redirect, content and extraction checks.

The registered provider page domains include YouTube/YouTube Music, TikTok, Facebook, Instagram, X, Audiomack, SoundCloud, Bandcamp, Mixcloud, Audius, Jamendo, HearThis, BandLab, Boomplay, ZingMP3, NetEase Music, Yandex Music, Internet Archive, Audioboom, ReverbNation, SoundClick, Spreaker, Podomatic and Freesound. The processor identifies these providers and selects the matching extractor/format strategy. Unregistered public pages use the generic Web path when universal processing is enabled in the processor deployment.

The Android and iOS clients use their own registered public-provider page allowlists and protected-catalog checks before asking the backend to resolve a provider page. Their allowlists contain the same registered public page-domain set. **Both native apps resolve supported public song, album and playlist URLs through the same enV URL-media processor.** They do not embed a WebView or use a separate provider downloader.

## Protected streaming catalogs

The source policy deliberately rejects streaming-catalog pages for Spotify, Apple Music, Deezer, Amazon Music, TIDAL, Pandora, Anghami, Qobuz, Napster, JioSaavn and iHeartRadio. These pages may be subscription-based, account-protected, encrypted or governed by offline-listening entitlements. Use the provider's official download/offline feature, or provide a direct audio-file URL from a source that expressly permits the download.

A direct file URL is still subject to HTTPS, host, redirect, content-type, file-size and provider-permission checks. A provider page that loads in a browser is not proof that its underlying audio is publicly downloadable.

## Request flow and processor routing

- Web calls its same-origin `/api/backend/url-media/info` and `/api/backend/url-media/download` routes. The server-side route forwards those actions to the dedicated Render URL-media gateway; the browser does not receive the processor shared secret.
- Android and iOS build the URL-media API path from their configured `ENV_API_BASE_URL`. The production native API origin is the enV Render gateway, which exposes the same URL-media info and download actions.
- The shared processor uses the provider registry, `yt-dlp` and FFmpeg from the production processor image. Provider cookies and upstream proxy configuration are server-side operator settings only; they are not submitted as client-controlled command arguments.
- Web universal processing is controlled by `URL_MEDIA_UNIVERSAL` on the processor service. The production Render configuration enables it; turning it off restricts unregistered public pages to the registered provider paths.
- The Vercel application URL-media route and the Render processor are separate responsibilities: Vercel applies the application API policy and forwards the request; Render performs media inspection and transfer.

## Collection and download behavior

Collection inspection is requested explicitly rather than being enabled for every single-link request. The shared processor limits collection inspection to 50 entries. The Web UI previews an initial page of ten tracks, allows the user to expand the list, and downloads the selected tracks. Web collection archives preserve completed tracks if individual entries fail, report failed tracks in `failed-downloads.txt`, and are built through the asynchronous ZIP path rather than a synchronous UI-blocking archive call.

The clients distinguish a single song from a collection where provider URL structure makes that distinction available. A single song uses the single-track download path; album/playlist pages use collection inspection only when requested. This prevents a single-track URL from accidentally expanding into an unrelated playlist.

Web enforces client-side memory/output bounds (50 MB for normal converted tracks, 100 MB for lossless audio, 150 MB for video, and 200 MB for a collection archive). Android validates direct-file metadata and applies a 50 MB per-track limit before downloading. The shared processor also enforces its configured byte, time, concurrency and temporary-job limits. Limits are defense-in-depth and may differ by client workflow; the processor remains the final enforcement boundary.

Web retries transient single-track failures and supports retrying failed entries while retaining completed downloads for a partial collection. Android and iOS use native single-track retry paths. A retry does not override a provider's access controls or turn a restricted item into a supported download.

## Error behavior and limitations

The processor classifies common upstream outcomes into actionable categories:
- Rate limiting: wait and retry later.
- Source challenge or anti-bot protection: the provider is challenging the processor; this is not proof that the user's account is required.
- Authentication or membership requirement: the public-link flow cannot supply the required account session.
- Region, subscription, DRM or other download restriction: use the provider's official feature or an authorized direct-file URL.
- Provider metadata/API change, missing format or unavailable source: retry later or choose another permitted source.
- Network timeout or processor capacity: a transient service failure; retry when available.

A supported domain is an extractor route, not a promise of success for every item. Provider changes, datacenter-IP restrictions, region restrictions, private content, age gates, removed items, unavailable formats and upstream outages can prevent a particular URL from resolving. enV must report those failures as failures rather than fabricate a track list or a successful archive.

## Production configuration and verification

The processor is deployed from `processor/Dockerfile` and `render.yaml`. Relevant server-only settings include `URL_MEDIA_UNIVERSAL`, `YTDLP_AUTO_UPDATE`, `URL_MEDIA_MAX_CONCURRENT_DOWNLOADS`, the shared processor secret, and optional provider-specific cookie/proxy settings. Secrets and cookie files must never be copied into client bundles or committed to this repository.

The platform parity contract is checked by `scripts/music-downloader-platform-parity.test.mjs`. It verifies the Web same-origin API flow, native Android/iOS API routing, provider failure diagnostics, collection preview/download behavior, retry behavior, archive generation and processor safety checks. Passing that contract verifies source-level parity; the Web, Android and iOS build/emulator/Simulator workflows remain the evidence for compiled and runtime behavior.
