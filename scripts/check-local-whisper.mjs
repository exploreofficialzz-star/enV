import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { parseGeneratedCatalog } from "./catalog-reader.mjs";

const read = (path) => readFileSync(path, "utf8");
const catalog = parseGeneratedCatalog(read("src/data/catalog.ts"));
const tool = catalog.find((entry) => entry.id === "video-to-text");
assert.ok(tool, "Video to Text must remain in the canonical catalogue.");
assert.equal(tool.status, "active");
assert.equal(tool.clientSide, true, "Web Video to Text must run on this device.");
assert.equal(tool.requiresBackend, false, "Web Video to Text must never invoke the enV transcription backend.");
assert.equal(tool.engine?.type, "custom");
assert.equal(tool.engine?.id, "transcription");

const generator = read("scripts/gen-catalog.mjs");
assert.match(generator, /tool\.clientSide\s*=\s*tool\.id\s*===\s*"video-to-text"/);
assert.match(generator, /tool\.requiresBackend\s*=\s*tool\.id\s*!==\s*"video-to-text"/);
const executionPolicy = JSON.parse(read("apps/shared/execution-policy.json"));
const family = executionPolicy.families["video-transcription"];
assert.ok(family, "Video transcription needs its own execution-policy family.");
for (const platform of ["web", "android", "ios"]) assert.equal(family[platform]?.mode, "local");
assert.equal(family.remoteFallback, false);
const policyChecker = read("scripts/check-execution-policy.mjs");
assert.match(policyChecker, /tool\.id === "video-to-text"\s*\?\s*"video-transcription"/);

const offlinePolicy = read("src/lib/offline/local-operation-policy.mjs");
const localTools = offlinePolicy.match(/const LOCAL_NAMED_CUSTOM_TOOLS = new Set\(\[([\s\S]*?)\]\);/)?.[1] ?? "";
const serverTools = offlinePolicy.match(/const SERVER_TOOL_IDS = new Set\(\[([\s\S]*?)\]\);/)?.[1] ?? "";
assert.match(localTools, /"video-to-text"/);
assert.doesNotMatch(serverTools, /"video-to-text"/);

const dispatcher = read("src/components/tools/tool-engine.tsx");
const localRoute = dispatcher.indexOf('if (tool.id === "video-to-text") return <LocalWhisperVideoToTextEngine />;');
const genericRoute = dispatcher.indexOf('if (tool.engine.type === "custom" && tool.engine.id === "transcription")');
assert.ok(localRoute >= 0 && genericRoute > localRoute, "The local Web route must precede generic backend transcription routing.");

const config = read("src/lib/transcription/whisper-model-config.ts");
assert.match(config, /modelId: "onnx-community\/whisper-base"/);
assert.match(config, /sourceRevision: "1846881b6b3a3024392c1eea3ad983695bc23925"/);
assert.match(config, /@huggingface\/transformers@4\.3\.2/);
assert.match(config, /dtype: "q8"/);
const loader = read("src/lib/transcription/whisper-model.ts");
assert.match(loader, /indexedDB/);
assert.match(loader, /new URL\("\.\.\/\.\.\/components\/engines\/whisper\.worker\.ts"/);
assert.match(loader, /navigator\.storage\?\.persist/);
assert.match(loader, /writeInstallState/);
const worker = read("src/components/engines/whisper.worker.ts");
assert.match(worker, /useBrowserCache = true/);
assert.match(worker, /useWasmCache = true/);
assert.match(worker, /numThreads = 1/);
assert.match(worker, /revision: WHISPER_BASE_MODEL\.sourceRevision/);
assert.match(worker, /dtype: WHISPER_BASE_MODEL\.dtype/);
assert.match(worker, /return_timestamps: true/);
assert.match(worker, /samples\.fill\(0\)/);
assert.doesNotMatch(worker, /\/api\/backend\/transcribe|VITE_TRANSCRIBE_URL/);

const webEngine = read("src/components/engines/local-whisper-video-to-text-engine.tsx");
assert.match(webEngine, /new Worker\(new URL\("\.\/whisper\.worker\.ts"/);
assert.match(webEngine, /workerRequest\(worker, \{ type: "load" \}/);
assert.match(webEngine, /createMediaElementSource\(video\)/);
assert.match(webEngine, /audioWorklet\.addModule/);
assert.doesNotMatch(webEngine, /loadWhisperBaseBytes|FormData|VITE_TRANSCRIBE_URL|\/api\/backend\/transcribe/);

const nativeModel = JSON.parse(read("apps/shared/whisper-model.json"));
assert.equal(nativeModel.id, "whisper-base-q5_1");
assert.equal(nativeModel.bytes, 59_707_625);
assert.equal(nativeModel.sha256, "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898");
assert.equal(nativeModel.serverCopiesAllowed, false);
assert.equal(nativeModel.mediaUploadAllowed, false);
assert.equal(nativeModel.web.modelId, "onnx-community/whisper-base");
assert.equal(nativeModel.web.sourceRevision, "1846881b6b3a3024392c1eea3ad983695bc23925");
assert.equal(nativeModel.web.runtime.version, "4.3.2");
assert.equal(nativeModel.web.serverCopiesAllowed, false);
assert.equal(nativeModel.web.mediaUploadAllowed, false);
assert.equal(existsSync("public/vendor/whisper/whisper-runtime.js"), false, "No Whisper runtime binary may be hosted by enV.");

const androidMain = read("apps/android/app/src/main/java/com/chastech/env/MainActivity.kt");
assert.match(androidMain, /tool\.id == "video-to-text" -> true/);
assert.match(androidMain, /NativeWhisperVideoToTextForm\(\)/);
const androidBackend = read("apps/android/app/src/main/java/com/chastech/env/NativeBackendEngine.kt");
assert.doesNotMatch(androidBackend, /"video-to-text"/);
const android = read("apps/android/app/src/main/java/com/chastech/env/NativeWhisperVideoToText.kt");
assert.match(android, /MediaExtractor/);
assert.match(android, /MediaCodec/);
assert.match(android, /TARGET_RATE\s*=\s*16_000/);
assert.match(android, /CHUNK_SAMPLES\s*=\s*TARGET_RATE\s*\*\s*30/);
assert.match(android, /context\.noBackupFilesDir/);
assert.match(android, /NativeWhisperBindings\.transcribe/);
assert.match(android, /422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898/);
assert.match(read("apps/android/app/src/main/cpp/CMakeLists.txt"), /51c6961c7b64b406833f4b6a4a20e67142f69225/);
assert.match(read("apps/android/app/src/main/cpp/whisper-jni.cpp"), /JNIEXPORT/);

const iosViews = read("apps/ios/enV/ToolViews.swift");
const iosLocalRoute = iosViews.indexOf('if tool.id == "video-to-text" {');
const iosBackendRoute = iosViews.indexOf("else if backend {", iosLocalRoute);
assert.ok(iosLocalRoute >= 0 && iosBackendRoute > iosLocalRoute);
const ios = read("apps/ios/enV/NativeWhisperVideoToText.swift");
assert.match(ios, /AVAssetReader/);
assert.match(ios, /AVAssetReaderTrackOutput/);
assert.match(ios, /AVSampleRateKey:\s*16_000/);
assert.match(ios, /defer \{ whisper\.release\(\) \}/);
assert.match(ios, /422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898/);
assert.match(read("apps/ios/WhisperRuntime/Package.swift"), /whisper\.cpp/);
assert.match(read("apps/ios/enV.xcodeproj/project.pbxproj"), /NativeWhisperVideoToText\.swift in Sources/);
for (const path of ["apps/android/native-tool-coverage.txt", "apps/ios/native-tool-coverage.txt"]) {
  assert.ok(read(path).split(/\r?\n/).includes("video-to-text"), path + " must list the local native implementation.");
}

assert.match(read("src/lib/billing/tool-access-pricing.server.test.ts"), /videoToTextPrice\.subunitsPerSession, 1_000/);
console.log("Local Whisper Video-to-Text integration checks passed.");
