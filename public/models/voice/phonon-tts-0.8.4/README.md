# phonon-tts 0.8.4 (vendored)

The browser runtime for Scene Studio's voice, Gradium's Phonon 31m. Served by enV from this folder and loaded on demand
by `src/lib/scene-studio/voice-phonon-backend.ts`; nothing here is bundled into the app.

- Package: [`phonon-tts@0.8.4`](https://www.npmjs.com/package/phonon-tts), licence MIT OR Apache-2.0 (`LICENSE-MIT`,
  `LICENSE-APACHE`; bundled Rust crates in `THIRD_PARTY_LICENSES.md`).
- Copied unchanged from the npm tarball (integrity in `VENDOR.json`). `VENDOR.json` lists every file's size and SHA-256,
  and `src/lib/scene-studio/voice-phonon-vendor.test.ts` checks them, so an edited or missing file fails the tests.
- Left out: the TypeScript declarations, the upstream README, and `wasm-threads/`. The threaded build needs a
  cross-origin isolated page (COOP/COEP headers), which enV does not send; the backend asks for one thread.
- The model weights and voices are not here. They download on first use from pinned Hugging Face commits
  (`gradium/phonon-31m-en`, `gradium/phonon-voices`; see `src/lib/scene-studio/voice-phonon.ts`) and the runtime keeps
  them in the browser's Cache Storage under `phonon-tts-v1`.

To update: unpack the new tarball, copy the same files into a new `phonon-tts-<version>/` folder (a new folder, so
browsers never mix cached files of two versions), regenerate `VENDOR.json`, and change `PHONON_RUNTIME_VERSION`.
