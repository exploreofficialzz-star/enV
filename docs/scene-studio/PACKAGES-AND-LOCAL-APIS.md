# Packages and local APIs worth knowing about (checked 29 Nov 2026)

**Short answer.** The engine (`src/lib/scene-studio/`) has **no third-party dependency on purpose**: its behaviour is a pure function of (scene, time, seed), and Kotlin and Swift have to reproduce it number for number from the vector files. A package that draws, simulates or random-walks for us breaks that promise unless it is deterministic on every platform. So nothing was added in this round: the only `package.json` change is one script line (`check:scene-studio-browser`), and it uses `typescript` and `playwright`, which the project already declares.

**Nothing could be installed here.** The sandbox this was built in has network access for the shell switched off (no `npm install`, no `pip install`). To let a future session install packages, change the account's network settings to allow package installs; a *new* chat picks the change up (the current one may not). Everything below was checked by reading each project's own page, on 29 Nov 2026. Where a page did not say, this file says "not confirmed" and does not guess.

## Verdicts

| Candidate | What it would add | What was confirmed | Verdict |
| --- | --- | --- | --- |
| **Mediabunny** (`mediabunny`) | WebM and MOV export, audio resampling, reading and converting media, on top of WebCodecs | [Zero-dependency, tree-shakable TypeScript; MP4, MOV, WebM, MKV, audio containers; hardware-accelerated encoding through WebCodecs; Mozilla Public License 2.0](https://mediabunny.dev/guide/introduction). Server use (Node, Bun, Deno) needs the separate `@mediabunny/server` extension | **Later**, when WebM export or importing the user's own video is wanted. MP4 export already works with the in-repo `mp4-muxer.ts` (it has no dependency). MPL-2.0 is file-level copyleft: fine as a dependency, worth one line to the lawyer in phase 9 |
| **`mp4-muxer`** (npm) | the same MP4 muxing | [Deprecated "in favor of Mediabunny, which entirely supersedes it"; no new features or fixes; MIT](https://github.com/Vanilagy/mp4-muxer) | **Do not add.** Note the in-repo `src/lib/scene-studio/mp4-muxer.ts` is our own file, not this package, so nothing in the project depends on a deprecated library |
| **Rapier** (`@dimforge/rapier3d`, `-compat`) | a full physics engine (joints, many shapes) | [Apache-2.0. The old `rapier.js` repository was archived on 12 Jul 2026 and merged into the main Rapier repository's `typescript` folder](https://github.com/dimforge/rapier.js). Search listings show an `@dimforge/rapier3d-deterministic` package on npm; **its determinism guarantees and WASM size were not confirmed** | **Owner decision (note section 6.1), not mine.** The built-in solver is deterministic and bakes to a `.sim` file that phones replay; a Rapier world would need the same guarantee on Kotlin and Swift. Do not swap without a determinism test across platforms |
| **Havok** (`@babylonjs/havok`) | Babylon's physics plugin | [Free under the MIT licence; a WebAssembly module; needs WebAssembly SIMD, so not iOS before 16.4; the CDN copy "should not be used in production" (host it yourself)](https://doc.babylonjs.com/features/featuresDeepDive/physics/havokPlugin). The page says nothing about determinism | **Same decision as Rapier.** Web-only, so it would not help the native phones at all |
| **Transformers.js v4** (`@huggingface/transformers`) | running the trained Stage A model (and later speech or retrieval models) on the device | [New WebGPU runtime rewritten in C++; runs in browsers, Node, Bun and Deno; `npm i @huggingface/transformers`](https://huggingface.co/blog/transformersjs-v4). **Its licence was not stated on that page: check the package before adopting** | **The likely runtime for "our own model" (phase 4)**, after the model exists and passes the gate in `director-predictions.ts`. Fits "on-device, no cloud". Needs an ONNX export of the trained model |
| **Web Speech API, `processLocally`** | speech input on the device (phase 6) | [The property exists: `true` means recognition "must be performed locally on the user's device"](https://developer.mozilla.org/docs/Web/API/SpeechRecognition/processLocally). **Which browsers support it was not confirmed** (the compatibility table did not load): check caniuse before relying on it | **Try first for phase 6**, with a self-hosted Whisper model through Transformers.js as the fallback where it is missing. Never the default `processLocally = false`, which may send audio to a server |
| **Natural Earth** through `world-atlas` (+ `d3-geo`, `topojson-client`) | real coastlines and borders for the `map` generator (a "real map" mode) | [`world-atlas` is a TopoJSON copy of Natural Earth 4.1.0, in 110m, 50m and 10m detail, with ISO country codes](https://npmjs.com/package/world-atlas). **That page does not state a licence**; the project's own source policy lists Natural Earth as public domain (`training/source-policy.json`, entry 11, status green, taken from the owner's research file; terms page: https://www.naturalearthdata.com/about/terms-of-use/), but that is guidance and not legal advice, so confirm the terms and each npm package's own licence before shipping | **Later**, as a data pack. The current `map` is a schematic of named regions and says so (it is not geography) |

## Browser features the engine already relies on (checked in headless Chromium 158 here)

- **WebCodecs** (`VideoEncoder`, `VideoFrame`) with H.264 (`avc1.42001f`, `avc1.4d0028`, `avc1.640028`): supported. WebCodecs only exists on **secure origins** (https or `localhost`); on a plain `about:blank` page `VideoEncoder` is `undefined`, which is why `npm run check:scene-studio-browser` serves from `localhost`.
- **AAC audio encoding** (`mp4a.40.2`): **not supported in this Chromium build**, so sound in exported videos was *not* tested; the check prints SKIP. Chrome, Edge and Safari builds with AAC encoders need to run it once.
- **WebGL2**: available; the look shader compiles and runs.

## What was deliberately not recommended

- Any cloud model, API key or hosted service (the owner's standing rule).
- Any package that draws or simulates and cannot reproduce the same numbers on Kotlin and Swift.
- Adding packages "to have them": each one is a licence line for the lawyer (note phase 9), a supply-chain surface and, for anything that draws, a break in the vector contract.

## How to vet a package before it goes in

1. `npm view <name> version license dependencies dist.unpackedSize` (needs network), then read its licence file, not just the field.
2. Pin the exact version and commit the lockfile; run `npm audit`.
3. If it draws or computes something a native app must match, add its output to a `*-vectors.json` file and make a test fail when it changes.
4. Add the licence and a one-line reason to `docs/scene-studio/research/README.md`.
