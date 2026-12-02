# Downloads that start on the person's own device

For link downloads, enV now tries the person's own device and connection **first**, automatically, and uses its server
only when the device cannot deliver exactly what was asked for or anything goes wrong. There is no button, panel or
choice for the person. They press Download as before.

| | Device first | enV server (the fallback) |
| --- | --- | --- |
| Who makes the request | The person's browser or phone, on their own connection and sign-in | enV's processor (a datacenter address) |
| Used when | The helper is installed, the site is not YouTube, and the page yields exactly the file that was asked for | Always otherwise, and after any device failure |
| Output | The file as the site publishes it, saved to Downloads | Converted to the requested format (ffmpeg) |

Why: video sites judge a request by the address it comes from. A datacenter range is challenged much more often than a home
or mobile connection. The server route is improved with residential proxies and cookies
(`docs/music-downloader-production.md`); the device route removes the problem, at no cost, for the sites it can serve.

## The rule that keeps it safe: exactly what was asked for, or the server

The device cannot convert formats, cap quality, embed cover art, merge separate audio and video, or tell which of several
videos on a page is "the" video. So the device route is used only when **all** of these hold:

1. The link is not YouTube (any spelling) and is a public http(s) page or file.
2. The request needs no server processing: video at "best" quality, audio without cover art.
3. For a link to a media file itself: always (it is saved as published, exactly what the server does).
4. For a page: the page showed **exactly one** item the device can save (a master HLS playlist counts once), and that item is
   the requested file: the video format matches (for example MP4 asked, MP4 delivered), an audio request is an audio file of
   the requested type, a stream does not keep its sound in a separate file, and the helper could read what the save would
   produce. Zero items, two or more, a different format, or an unreadable stream all go to the server.

Any failure (helper not answering, page refused, download error) also goes to the server, silently. Cancel stops both.
Not used: the Music downloader (its conversions and playlists stay on the server), format conversions such as MP3 from a video
page, quality caps.

Rules are in `src/lib/media/device-first.ts` (web) and `DeviceFirstPlan.kt` (Android). They are kept identical on purpose.

## Web: the enV device helper (desktop Chromium)

`apps/browser-extension` is a Manifest V3 extension for Chrome, Edge, Brave, Opera, Vivaldi and other Chromium browsers on a
computer. Without it, every download simply uses the server.

- enV pages talk to it over `window.postMessage` (`src/bridge.js`; client in `src/lib/media/device-helper.ts`). Only
  `https://envtools.store` and its subdomains are allowed. The page gets labels, sizes and the type of file a save would
  produce, never media links or file contents. Requests: `hello`, `capture.start`, `capture.download`, `capture.cancel`,
  `direct.download` (save a link that is a media file itself).
- Automatic capture is `capture.start` with `interactive: false` and a capped wait (10 s from enV): the helper opens the page
  in an unfocused popup window, lets it play for a few seconds, reports what loaded, and closes the window. A page that needs
  a click ends as "nothing found" and the window closes; the helper never waits for a person in this mode. An older helper
  without `features.auto` is treated as not installed (it would leave a window waiting).
- `src/components/engines/url-media-engine.tsx` runs the device attempt before the server call; `getDeviceFirst()` looks for
  the helper once per page and again when the tab regains focus. When the helper is missing on a desktop Chromium browser, a
  quiet "get the helper" note with install steps appears under the Download button (it is setup, not a choice per download).
- Install: `public/downloads/enV-device-helper.zip` (`npm run build:device-helper`; a test fails when it is stale). It is
  loaded unpacked until it is published in a browser store. Self-hosting on another domain needs the origin added to
  `manifest.json` and `src/config.js` (see the helper's README).

Supported: plain media files, HLS (`.m3u8`) including AES-128 and separate audio renditions (the latter go to the server when
requested automatically). Not supported: live streams, DRM, DASH (`.mpd`), files over 2 GB that need joining in memory.

What the person may notice: a small browser window opens for a few seconds while a page is checked, and a download that the
device could not serve takes up to about ten seconds longer before the server starts.

## Android: automatic, hidden capture before the server

`DeviceFirstPlan.kt` (the rules above, plain JVM), `DeviceFirstCapture.kt` (a hidden `WebView` with the app's own sign-in,
a short look at what the page loads, `Downloads/enV` saving through MediaStore) and `DeviceCaptureCore.kt` /
`DeviceCaptureDownloader.kt` (detection, HLS parsing, fetching, AES-128, streaming to disk, no 2 GB limit).
`NativeBackendToolForm.kt` calls `deviceFirstSave(...)` before `NativeBackendEngine.execute(...)` for link downloaders, and
shows "Saved ... straight from this phone's connection" when it worked. Nothing is shown when it did not.
JVM unit tests: `DeviceFirstPlanTest.kt`, `DeviceCaptureCoreTest.kt` (run by the Android workflow's `./gradlew test`).

## iOS

Not implemented. `WKWebView` cannot observe a page's network requests, so on-device capture there needs a different design
(injected script hooks and a share-sheet flow) that has to be built and tested on a device. iOS keeps using the server.

## How it was verified

- `scripts/browser-extension.test.mjs`: detection and HLS logic in Node.
- `scripts/browser-extension.e2e.test.mjs`: real Chromium with the extension loaded against a local fixture site (plain file,
  Referer-locked file, AES-128 HLS, split audio, live stream, click-to-play page, direct link, YouTube host, non-interactive
  capture). It drives the helper through the real web client and compares the saved bytes with the source.
- `src/lib/media/device-helper.test.ts`, `device-first.test.ts`: the web client, the planner, the chooser and the runner
  (fallback on every failure, ambiguity, mode and format rules, YouTube, cancel).
- `scripts/device-downloads-wiring.test.mjs`: the device attempt precedes the server call, no option remains, the Music
  downloader is untouched.
- Not verifiable in the build environment: the Kotlin files (no Kotlin compiler or Android SDK there, so they were reviewed
  but never compiled or run), a hidden `WebView` actually starting playback on a real phone, and any live site. Build and run
  `./gradlew test` and try a TikTok link on a phone before merging the Android part.
