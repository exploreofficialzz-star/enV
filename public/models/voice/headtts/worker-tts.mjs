import * as utils from "./utils.mjs?v=20261209-voice-runtime-4";
import { prewarmOrtFiles } from "./ort-prewarm.mjs?v=20261209-voice-runtime-4";

const traceMask = utils.traceMask ?? {
  connection: 1,
  messages: 2,
  events: 4,
  g2p: 8,
  language: 16,
};

// Dynamic imports
let StyleTextToSpeech2Model;
let AutoTokenizer;
let Tensor;
let env;
let LogLevel;

// Status flags
let filesProgress;
let isReady = false;
let isProcessing = false;
let isTraceConnection = false;
let isTraceG2P = false;
let isTraceLanguage = false;

// Other globals
let model = null; // Model
let tokenizer = null; // Tokenizer
const languages = new Map(); // Language modules
const voices = new Map(); // Voices
let settings = {}; // Settings
const queue = []; // Text-to-speech work queue

// Force Kokoro's LSTM nodes onto CPU
const forceCpuNodeNames = [
  "/encoder/text_encoder/lstm/LSTM",
  "/encoder/predictor/text_encoder/lstms.0/LSTM",
  "/encoder/predictor/text_encoder/lstms.2/LSTM",
  "/encoder/predictor/text_encoder/lstms.4/LSTM",
  "/encoder/predictor/lstm/LSTM",
  "/encoder/shared/LSTM",
];

// Different event handler for Node.js and browsers
let eventHandler;
let fileReader;
const isNode = typeof import.meta !== 'undefined' &&
         typeof import.meta.url === 'string' &&
         import.meta.url.startsWith('file://');
if (isNode) {
  const { readFile } = await import ('node:fs/promises');
  fileReader = readFile;
  const { parentPort } = await import('node:worker_threads');
  eventHandler = parentPort;
} else {
  eventHandler = self;
}

/**
* Tell the page which step the worker is on. The page uses it to keep its startup watchdog fair and to say where
* a stalled start stopped.
*/
function stage(name) {
  eventHandler.postMessage({ type: "stage", data: { stage: name } });
}

let browserCachePromise = null;
async function browserCache() {
  if (isNode || typeof caches === "undefined" || typeof caches.open !== "function") return null;
  if (!browserCachePromise) {
    browserCachePromise = caches.open(settings.cacheKey || "enV-voice-20261209-voice-runtime-4").catch(() => null);
  }
  return browserCachePromise;
}

async function fetchCachedArrayBuffer(url) {
  const cache = await browserCache();
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit) return await hit.arrayBuffer();
    } catch {
      // A stale or private-mode cache behaves like a miss; the verified network path remains available.
    }
  }
  const response = await fetch(url, { cache: "force-cache" });
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    error.retryable = response.status === 408 || response.status === 425 || response.status === 429 || response.status >= 500;
    throw error;
  }
  const copy = response.clone();
  const downloaded = await response.arrayBuffer();
  if (cache) {
    try { await cache.put(url, copy); } catch { /* Quota/private mode: keep the verified in-memory copy. */ }
  }
  return downloaded;
}

/**
* Event handler.
*
* @param {MessageEvent} ev Message event
*/
eventHandler.onmessage = async (ev) => {
  const message = ev.data;
  if ( message.type === 'synthesize' ) {
    queue.push(message);
    process();
  } else if ( message.type === 'setup' ) {
    const o = message.data;
    if ( typeof o === 'object' && !Array.isArray(o) && o !== null ) {
      Object.assign(settings, o);
    }
  } else if ( message.type === 'connect' ) {
    const o = message.data;
    if ( typeof o === 'object' && !Array.isArray(o) && o !== null ) {
      Object.assign(settings, o);
      isTraceConnection = settings.trace & traceMask.connection;
      isTraceG2P = settings.trace & traceMask.g2p;
      isTraceLanguage = settings.trace & traceMask.language;
    }
    void connect().catch((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      console.error("HeadTTS Worker: startup failed", error);
      eventHandler.postMessage({ type: "error", data: { error: detail } });
    });
  } else {
    console.error('HeadTTS Worker: Unknown message type "' + message.type + '".');
  }
}

/**
* Calculate and report progress
*
* @param {ProgressEvent} ev Progress event
*/
function progress(ev) {

  // Update data
  if ( ev.status === 'progress' ) {
    if ( !filesProgress.hasOwnProperty(ev.file) ) {
      filesProgress[ev.file] = { loaded: 0, total: 0 };
    }
    filesProgress[ev.file].loaded = ev.loaded;
    filesProgress[ev.file].total = ev.total;

    // Calculate progress
    let loaded = 0;
    let total = 0;
    for( let key in filesProgress ) {
      loaded += filesProgress[key].loaded;
      total += filesProgress[key].total;
    }

    // Update progress
    eventHandler.postMessage({
      type: "progress",
      data: {
        loaded: loaded,
        total: total,
        lengthComputable: ( total && (total > 0) && (total >= loaded) )
      }
    });

  }

}

/**
* Set up the model and pre-load voices.
*/
async function connect() {

  if ( isTraceConnection ) {
    utils.trace( 'Loading model "' + settings.transformersModule + '" started.' );
  }

  stage("loading the speech runtime");

  // Load modules dynamically
  try {
    ({ StyleTextToSpeech2Model, AutoTokenizer, Tensor, env, LogLevel } = await import(settings.transformersModule));

    // Set log level to ERROR
    env.logLevel = LogLevel.ERROR;
    // Make the persistence contract explicit instead of relying on Transformers.js defaults.
    // The same key is used by the ONNX prewarmer and the voice-pack cache below.
    env.useBrowserCache = true;
    env.useWasmCache = true;
    env.cacheKey = settings.cacheKey || "enV-voice-20261209-voice-runtime-4";

  } catch(error) {
    console.error("HeadTTS Worker: Importing modules failed, error=", error);
    throw new Error(`Importing modules failed: ${error?.message ?? String(error)}`);
  }

  if ( isTraceConnection ) {
    utils.trace( 'Loading model "' + settings.transformersModule + '" ended.' );
  }

  try {

    // Clear progress data
    filesProgress = {};

    // Fetch the ONNX Runtime files with real progress before the model session needs them (see ort-prewarm.mjs).
    // A failure here is not fatal: Transformers.js then fetches them itself, as it always did.
    try {
      await prewarmOrtFiles({
        env: env,
        stage,
        report: (file, loaded, total) => progress({ status: "progress", file, loaded, total }),
      });
    } catch (error) {
      console.warn("HeadTTS Worker: pre-downloading the runtime files failed; continuing without it.", error);
    }
    stage("downloading the voice model and starting the engine");

    const requestedVoices = [...new Set((settings.voices || []).filter((voice) => typeof voice === "string" && voice.trim()))];
    const voicePreloadConcurrency = 4;
    const preloadVoices = async () => {
      for (let offset = 0; offset < requestedVoices.length; offset += voicePreloadConcurrency) {
        const batch = requestedVoices.slice(offset, offset + voicePreloadConcurrency);
        await Promise.all(batch.map(async (voiceId) => {
          try {
            await loadVoice(voiceId);
          } catch (error) {
            throw new Error(`Preloading voice "${voiceId}" failed: ${error?.message ?? String(error)}`);
          }
        }));
        // These progress messages also keep HeadTTS's startup handshake alive while voice packs download.
        eventHandler.postMessage({
          type: "progress",
          data: {
            loaded: Math.min(offset + batch.length, requestedVoices.length),
            total: requestedVoices.length,
            lengthComputable: requestedVoices.length > 0,
          },
        });
      }
    };

    const results = await Promise.all([
      StyleTextToSpeech2Model.from_pretrained( settings.model, {
        revision: settings.revision,
        dtype: settings.dtype,
        device: settings.device,
        session_options: settings.device === "webgpu" ? {
          executionProviders: [{
            name: "webgpu",
            forceCpuNodeNames,
          }]
        } : undefined,
        progress_callback: progress
      }),
      AutoTokenizer.from_pretrained( settings.model, {
        revision: settings.revision,
        progress_callback: progress
      }),
      preloadVoices(),
      ...(settings.languages || []).map(async (languageId) => {
        try {
          await loadLanguage(languageId);
        } catch (error) {
          throw new Error(`Preloading language "${languageId}" failed: ${error?.message ?? String(error)}`);
        }
      })
    ]);
    model = results[0];
    tokenizer = results[1];
  } catch(error) {
    console.error("HeadTTS Worker: Loading models failed, error=", error, " settings=", settings);
    throw new Error(`Loading models failed: ${error?.message ?? String(error)}`);
  }

  stage("the voice engine is ready");

  // Ready
  isReady = true;
  eventHandler.postMessage({ type: "ready" });

  // Process
  process();
}

/**
* Load a specific language module.
*
* @param {string} lang Language, e.g. "en-us"
* @return {Object} Language module instance.
*/
async function loadLanguage(lang) {
  if ( languages.has(lang) ) {
    return languages.get(lang);
  } else {
    if ( isTraceConnection ) {
      utils.trace( 'Importing language "' + lang + '".' );
    }
    let Language;
    ({ Language } = await import("./language-" + lang.toLowerCase() + ".mjs"));
    const language = new Language({
      trace: isTraceLanguage
    });
    if ( isNode && settings.dictionaryPath ) {
      if ( !settings.dictionaryPath.endsWith("/") ) {
        settings.dictionaryPath += "/";
      }
      await language.loadDictionary( settings.dictionaryPath + lang.toLowerCase() + ".txt");
    } else if ( !isNode && settings.dictionaryURL ) {
      if ( !settings.dictionaryURL.endsWith("/") ) {
        settings.dictionaryURL += "/";
      }
      await language.loadDictionary( settings.dictionaryURL + lang.toLowerCase() + ".txt");
    }
    languages.set( lang, language );
    return language;
  }
}

/**
* Load a specific voice.
*
* @param {string} s Voice name.
* @return {ArrayBuffer} Voice data.
*/
async function verifyVoiceHash(voiceId, buffer) {
  const expected = settings.voiceHashes?.[voiceId];
  if (typeof expected !== "string" || !/^[0-9a-f]{64}$/i.test(expected)) {
    throw new Error(`No valid pinned SHA-256 is configured for voice "${voiceId}".`);
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("This browser cannot verify voice downloads with SHA-256.");
  const digest = await subtle.digest("SHA-256", buffer);
  const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (actual !== expected.toLowerCase()) {
    const error = new Error(`The SHA-256 does not match for voice "${voiceId}" (downloaded data was refused).`);
    error.retryable = true;
    throw error;
  }
}

async function loadVoice(s) {
  if ( voices.has(s) ) {
    return voices.get(s);
  }

  let voice;
  if ( isNode && settings.voicePath ) {
    const path = settings.voicePath + (settings.voicePath.endsWith("/") ? "" : "/") + s + ".bin";
    if ( isTraceConnection ) utils.trace( 'Loading voice "' + path + '".' );
    const response = await fileReader(path);
    voice = response.buffer.slice(response.byteOffset, response.byteOffset + response.byteLength);
    await verifyVoiceHash(s, voice);
  } else if ( !isNode && settings.voiceURL ) {
    const url = new URL(settings.voiceURL, self.location.href);
    url.pathname += (url.pathname.endsWith("/") ? "" : "/") + s + ".bin";
    if ( isTraceConnection ) utils.trace( 'Loading voice "' + url + '".' );

    let lastError = null;
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const downloaded = await fetchCachedArrayBuffer(url.href);
        await verifyVoiceHash(s, downloaded);
        voice = downloaded;
        break;
      } catch (error) {
        lastError = error;
        if (error?.name === "AbortError" || error?.retryable === false) break;
        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
        }
      }
    }
    if (!voice) {
      throw new Error(
        `HeadTTS Worker: failed to download voice "${s}" after ${maxAttempts} attempts from ${url}: ${lastError?.message ?? String(lastError)}`
      );
    }
  } else {
    throw new Error(`HeadTTS Worker: no voice source is configured for "${s}".`);
  }

  voices.set(s, voice);
  return voice;
}


/**
* Calculate starting times and durations for TalkingHead words and visemes.
*
* @param {Object} o TalkingHead audio object to be updated
* @param {number[]} ds Token durations in frames
* @param {number[][]} silences Sorted array of [index,duration] of silences.
*/
function updateTimestamps(o,ds,silences) {

  // Calculate starting times in milliseconds
  const scaler = 1000 / settings.frameRate; // From frames to milliseconds
  const times = [];
  let t = 0;
  let len = ds.length;
  for( let i=0; i<len; i++ ) {
    times.push( Math.round(t) );
    t += scaler * ds[i];
  }
  times.push( Math.round(t) ); // Last entry

  // Shift times based on silent periods and
  // convert phoneme indexes to original starting times
  const shifts = silences.map( x => [x[0]+1,x[1]] );
  silences.forEach( x => x[0] = times[x[0]] - 20 );
  shifts.forEach( x => {
    for( let i=x[0]; i<times.length; i++ ) {
      times[i] += x[1];
    }
  });

  // Calculate word times and durations (+1 because of $)
  len = o.words.length;
  for( let i=0; i<len; i++ ) {
    const start = times[o.wtimes[i]+1] + settings.deltaStart;
    const end = times[o.wdurations[i]+1] + settings.deltaEnd;
    const duration = end - start;
    o.wtimes[i] = start;
    o.wdurations[i] = duration;
  }

  // Calculate visemes times and durations (+1 because of $)
  len = o.visemes.length;
  for( let i=0; i<len; i++ ) {
    const start = times[o.vtimes[i]+1] + settings.deltaStart;
    const end = times[o.vdurations[i]+1] + settings.deltaEnd;
    const duration = end - start;
    o.vtimes[i] = start;
    o.vdurations[i] = duration;
  }

}


/**
* Process the work queue: phonemize the text, tokenize phonemes, load voice,
* run inference, encode audio, and post the response message.
*/
async function process() {
  if ( isProcessing || !isReady ) return;
  isProcessing = true;
  try {
    while ( queue.length ) {
      const item = queue.shift();
      const d = item.data;
      try {
        // Generate tokens/phonemes and initialize TalkingHead audio object.
        const language = await loadLanguage(d.language);
        const { phonemes, metadata, silences } = language.generate(d.input);
        if ( isTraceG2P ) {
          if ( typeof d.input === "string" ) {
            utils.trace( "G2P: " + d.input );
          } else if ( Array.isArray(d.input) ) {
            d.input.forEach( x => {
              if ( typeof x === "string" ) {
                utils.trace( "G2P: " + x );
              } else {
                utils.trace( "G2P: { type=" + x.type + ", value=" + x.value + " }" );
              }
            });
          }
          utils.trace( "G2P: => " + phonemes.join(""), ", metadata=", metadata );
        }

        // Generate input IDs and run the model.
        const { input_ids } = tokenizer(phonemes.join(""), { truncation: true });
        const num_tokens = Math.min(Math.max(input_ids.size - 2, 0), 509);
        const voice = await loadVoice(d.voice);
        const data = new Float32Array(voice);
        const offset = num_tokens * settings.styleDim;
        const voiceData = data.slice(offset, offset + settings.styleDim);
        const inputs = {
          input_ids,
          style: new Tensor("float32", voiceData, [1, settings.styleDim]),
          speed: new Tensor("float32", [d.speed], [1]),
        };
        const { waveform, durations } = await model(inputs);
        if (!waveform?.data || !durations?.data) {
          throw new Error("The speech model returned an incomplete audio result.");
        }

        // Generate timestamps from durations.
        const durationsFrames = Array.from(durations.data);
        updateTimestamps(metadata, durationsFrames, silences);

        // Encode audio.
        const samplerate = settings.audioSampleRate;
        let samples = waveform.data;
        if ( silences.length ) samples = utils.insertSilences(samples, samplerate, silences);
        if ( d.audioEncoding === "pcm" ) {
          metadata.audio = utils.encodeAudio(samples, samplerate, false);
          metadata.audioEncoding = "pcm";
        } else {
          metadata.audio = utils.encodeAudio(samples, samplerate, true);
          metadata.audioEncoding = "wav";
        }

        // Return the successful synthesis result to the original request.
        item.ref = item.id;
        delete item.id;
        item.type = "audio";
        item.data = metadata;
        eventHandler.postMessage(item, [metadata.audio]);
      } catch (error) {
        // Never leave a HeadTTS promise pending when phonemization, model inference,
        // tensor creation, timing or audio encoding fails inside the worker.
        const detail = error instanceof Error ? error.message : String(error);
        item.ref = item.id;
        delete item.id;
        item.type = "error";
        item.data = { error: "Speech synthesis failed: " + detail };
        eventHandler.postMessage(item);
      }
    }
  } finally {
    isProcessing = false;
    // A new message may have arrived while the current worker loop was unwinding.
    if ( queue.length && isReady ) void process();
  }
}
