# enV device helper

A small browser extension that finds the video and audio a page loads and saves it **with your own device and
connection**. Some sites block enV's server (it runs in a datacenter) but trust your browser, your address and your
sign-in. With the helper installed, enV tries your own device first on every link download, automatically, and uses its
own server only when your device cannot deliver exactly the file you asked for. There is nothing to choose. The helper
also works on its own on any page you are viewing.

Nothing is uploaded. enV pages can ask the helper to open a public page and list what it found (labels, sizes and the type
of file a save would produce, never the media links), then to save one item, or to save a link that is a media file itself.
The files go to your Downloads folder.

## Install (Chrome, Edge, Brave, Opera, Vivaldi, other Chromium browsers on a computer)

1. Download `enV-device-helper.zip` from the enV download page and unzip it.
2. Open the extensions page: `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
3. Turn on **Developer mode**, choose **Load unpacked**, and select the unzipped `enV-device-helper` folder.
4. Reload enV. Downloads now start from your own connection first. You can also click the helper's toolbar icon on any page
   with a video and press **Save**.

Chromium shows a notice about "developer mode extensions" while the helper is installed this way. That is expected until
the helper is published in a browser store.

## What it can save

| Source | Result |
| --- | --- |
| A video or audio file the page loads (mp4, webm, mp3, m4a, ...) | Saved as published. |
| An HLS stream (`.m3u8`), including AES-128 encrypted streams | Joined on your device. Saved as `.mp4`/`.m4a` for fragmented-MP4 streams, otherwise `.ts` (plays in VLC, mpv and most players). A stream that keeps its sound in a separate rendition is saved as two files (video and audio). |
| Sites that only serve a file with the page's Referer | The helper sends the page's Referer and Origin. |

It does **not** save: live streams (until they end), protected streams (DRM, SAMPLE-AES), DASH (`.mpd`) streams, anything
from YouTube (the helper stays out of YouTube entirely; YouTube downloads run on enV's server), pages on private or local
addresses when enV asks for them, and files larger than 2 GB that must be joined in memory. Files are not converted: the
helper has no audio or video encoder, so "MP3" conversion is a server feature.

## How it works

- `src/background.js` watches media responses in your browser (`chrome.webRequest`), keeps a per-tab list, and runs
  downloads. Plain files go straight to disk with `chrome.downloads`. When a site needs the page's Referer, or the item is
  a stream, `src/offscreen.js` fetches and joins the pieces (`src/hls.js`) and the worker saves the result.
- `src/bridge.js` is the only code that runs on enV pages. It forwards a fixed list of requests (`hello`, `capture.start`,
  `capture.download`, `capture.cancel`, `direct.download`) and the worker checks the page's origin again.
- Automatic captures (`capture.start` with `interactive: false`) never wait for a person: the popup window closes by
  itself after at most `maxWaitMs` (3 to 20 seconds), and a page that needs a click ends as "nothing found".
- `src/capture-core.js` is the detection logic (what counts as a downloadable response, which sites are excluded, which
  addresses enV may open). It is plain JavaScript with no browser APIs and is unit-tested in Node.

Permissions and why: `webRequest` (see which media a page loads), `downloads` (save files), `offscreen` (join stream
pieces), `declarativeNetRequest` (send the page's Referer/Origin for media), `scripting` and `tabs` (start the player on a
page enV asked it to open, read tab titles), `storage` (short-lived state), and access to all sites (media can come from
any site or CDN).

## Self-hosting enV on another domain

The manifest lets only `envtools.store` and its subdomains talk to the helper. If you run enV elsewhere, add your origin
to `content_scripts[0].matches` in `manifest.json` and to `ENV_ORIGIN` in `src/config.js`, then rebuild the zip with
`npm run build:device-helper`.

## Development

```
node --test scripts/browser-extension.test.mjs        # detection and HLS logic
node --test scripts/browser-extension.e2e.test.mjs    # real Chromium (needs Playwright), skipped when absent
npm run build:device-helper                           # rebuild public/downloads/enV-device-helper.zip
```

The end-to-end test starts a local site (plain file, Referer-locked file, encrypted HLS with a separate audio rendition,
click-to-play page, YouTube host), loads this extension in Chromium with a manifest copy that also allows the local test
origin, and compares the saved bytes with the source.
