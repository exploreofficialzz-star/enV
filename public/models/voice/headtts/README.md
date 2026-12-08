# HeadTTS browser runtime

This directory contains the browser modules from **@met4citizen/headtts 1.4.0**, pinned to the upstream
v1.4.0 release and distributed under the MIT licence in `LICENSE`.

The enV copy has three runtime reliability changes:

1. The main module and its worker module are served from the same origin. The app passes
   `workerModule: null`, so HeadTTS starts `worker-tts.mjs` directly relative to `import.meta.url`
   rather than creating a `blob:` worker that imports another origin.
2. Module-worker capability detection checks for the Worker API rather than probing a blob URL.
   This avoids rejecting browsers whose policy permits same-origin workers but blocks blob workers.
3. The worker preloads the full selected voice catalogue in batches of four, awaits every pack before
   sending its ready message, retries transient fetch failures three times, and reports which voice failed
   if a pack remains unavailable.

The Kokoro ONNX model and selected voice embeddings remain fetched from the official Hugging Face repository.
The Transformers.js runtime and en-US dictionary remain on the pinned jsDelivr release. The model and
voice weights are not committed to this source directory.

Upstream: https://github.com/met4citizen/HeadTTS
Package: https://www.npmjs.com/package/@met4citizen/headtts
