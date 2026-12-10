# HeadTTS browser runtime

This directory contains the browser modules from **@met4citizen/headtts 1.4.0**, pinned to the upstream
v1.4.0 release and distributed under the MIT licence in `LICENSE`.

The enV copy has these runtime reliability changes:

1. The main module and its worker module are served from the same origin. The app passes
   `workerModule: null`, so HeadTTS starts `worker-tts.mjs` directly relative to `import.meta.url`
   rather than creating a `blob:` worker that imports another origin.
2. Module-worker capability detection checks for the Worker API rather than probing a blob URL.
   This avoids rejecting browsers whose policy permits same-origin workers but blocks blob workers.
3. The worker preloads exactly one startup voice pack (Bella, female), awaits it before
   sending its ready message, retries transient fetch failures three times, and reports which voice failed.
   The other 27 catalogue voices are downloaded only after the person explicitly chooses Download.
4. WAV decoding failures are returned as worker errors and release the pending request instead of leaving
   the request queued until the application's timeout.
5. The start-up watchdog follows the application's limits. The app passes `startTimeoutMs` and `stallTimeoutMs`
   (defaults 180 s and 60 s for standalone use), so the app's longer no-progress limit is no longer overridden by a
   fixed 60-second inner timer. The worker also sends `stage` messages, which keep the watchdog fair and are named in
   the timeout text ("... while downloading the speech runtime file ...").
6. `ort-prewarm.mjs` (enV addition) downloads the ONNX Runtime files (the `.wasm` alone is about 27 MB) with real byte
   progress and stores them in the Cache Storage entry Transformers.js reads. Transformers.js otherwise fetches them
   silently after the model has finished downloading, which looked like a stalled worker on a slow connection.

The WASM runtime uses the pinned q8 `model_quantized.onnx` artefact (about 92.4 MB), rather than the
larger q4 artefact. This q8 model is already the lighter option for the current WASM path. Runtime ZIP
compression would require decompression and additional memory on low-end phones, so it is not used.
The model and tokenizer use an immutable Hugging Face revision. The model and selected voice
embeddings remain fetched from the official Hugging Face repository.
The Transformers.js runtime and en-US dictionary remain on the pinned jsDelivr release. The model and
voice weights are not committed to this source directory.

Upstream: https://github.com/met4citizen/HeadTTS
Package: https://www.npmjs.com/package/@met4citizen/headtts
