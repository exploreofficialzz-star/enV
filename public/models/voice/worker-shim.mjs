// Runs inside the speech worker before HeadTTS's own worker starts. It tells transformers.js to read the model from
// THIS site (the hf/ folder next to this file) instead of huggingface.co, so no speech data or request leaves the site.
//
// Written from the settings transformers.js documents (env.remoteHost, env.allowLocalModels, env.useBrowserCache and
// env.backends.onnx.wasm.wasmPaths). It has NOT been run in a real browser yet: see "pending" in
// apps/shared/scene-studio/voice-models.json. The worker imports transformers.js from the same address as below, so
// both get the one module and the settings made here apply.
import { env } from "./transformers/transformers.min.js";

env.allowRemoteModels = true;
env.allowLocalModels = false;
env.remoteHost = new URL("./hf/", import.meta.url).href;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) env.backends.onnx.wasm.wasmPaths = new URL("./ort/", import.meta.url).href;

await import("./headtts/worker-tts.mjs");
