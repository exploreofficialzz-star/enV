# Music Studio engine (web): separation, practice speed/key, song analysis

Everything here runs on the user's device. Nothing is uploaded.

## 1. Stem separation (streaming engine + resumable model store)

| File | Purpose |
|---|---|
| `src/lib/music-studio/segmented-separator.ts` | Streams a track through a fixed-length model one segment at a time. Complementary linear crossfades give every sample total weight 1, finished audio is emitted as soon as its last overlapping segment is done, so only about 15 MB of rolling buffers are held regardless of track length. Stems write straight into their final AudioBuffers. |
| `src/lib/music-studio/model-store.ts` | Downloads the model once into the browser's private storage (OPFS) with resume (HTTP Range), an incremental SHA-256, mirror fallback (self-hosted first, public mirror second), HTML-error-page rejection and a memory-only fallback when storage is unavailable. |
| `src/lib/music-studio/separation-limits.ts` | Memory policy for the streaming engine: the same per-device memory budget as before covers a longer track (for example 8 GB desktop: 120 s becomes 190 s). The old limit functions are untouched because the Song Stem tool still uses them. |
| `scripts/fetch-separation-assets.mjs` | Downloads ONNX Runtime Web files (and optionally the model) into `public/ort` and `public/models` for self-hosting, printing SHA-256 values to pin. |
| `src/components/engines/audio-music-studio.tsx` | `separateWithDemucs`, `getModelSession`, `getOrtRuntime` now use the pieces above. The runtime loads from `/ort/` first and the CDN second. |

Set `VITE_SEPARATION_MODEL_URL` to host the roughly 166 MB model in object storage (many static hosts cap single files below that).

## 2. Independent speed and key (practice)

| File | Purpose |
|---|---|
| `public/worklets/env-stretch.js` | Phase vocoder (4096 window, peak-locked bins, stereo phases linked through the mid signal) with cubic-interpolated resampling for key shifts, loop without a break, live stem gains, pre-rolled start. Bit-transparent at 1.0x and 0 semitones. |
| `src/lib/music-studio/stretch-player.ts` | Controller: dithered 16-bit loading (half the memory of float), sample-rate conversion, transport, loop-aware position. |
| `src/lib/music-studio/stretch-render.ts` | Offline render of the mix at the chosen speed and key (about 20x faster than real time) for the new "Export at current speed and key (WAV)" action. |

The live mixer now always uses the stretch player. The audio bar changes speed only (browser pitch preservation); pressing play there with a key shift set hands over to the live mixer, and pressing it again acts as pause.

## 3. Song analysis (on screen in the Music Studio)

`src/lib/music-studio/analysis/`: `rhythm.ts` (onset strength, tempo by autocorrelation, dynamic-programming beat tracker, meter and bar starts), `harmony.ts` (tuning-aware chromagram, key by Krumhansl-Kessler profiles, major/minor triads with Viterbi smoothing), `melody.ts` (YIN pitch tracking, note segmentation, Standard MIDI File writer), `analyze-track.ts` (one call), `dsp.ts`, `synth.ts` (test signal generators).

On screen:

| File | Purpose |
|---|---|
| `src/components/engines/song-analysis-panel.tsx` | The panel under the Music Studio transport bar: tempo (half and double time, set metronome), key with alternatives and tuning, time signature, now-playing chord with bar and beat, tappable chord timeline with beat and bar grid and playhead, most-used chords, in-key chords, capo shapes, Download melody as MIDI. |
| `src/lib/music-studio/analysis/analysis-view.ts` | Pure helpers behind the panel (timeline blocks, bar and beat at a position, weak-tempo rule, seek nudge, melody source choice, in-key chords and capo shapes with one spelling). Unit tested. |
| `src/lib/music-studio/analysis/melody-export.ts` | Pitch tracking, note segmentation and MIDI writing in one call. Note times stay in seconds from the start of the audio, so importing the file at 0:00 lines it up; only tempo and bar length come from the analysis. |
| `src/components/engines/audio-music-studio.tsx` | `analyzeTrack` runs the library with progress, cancel and a run counter so a result for an old file is never shown. A clear tempo (confidence 0.25 or more) also sets the metronome. |

## Measured results

| Check | Result |
|---|---|
| Streaming separator vs stand-in model | Stems sum back to the input within 1.3e-8; 4 inference runs where the old scheme used 5 |
| Model store, real Chromium OPFS | Abort at 2,097,152 bytes, resume with `Range: bytes=2097152-`, SHA-256 equals WebCrypto and the file on disk, zero network requests on reload |
| Stretch engine, sine tones | Speed changes: pitch within 3 cents. Key changes: duration within 0.15 s. Level within 0.7 dB |
| Stretch engine, chord | All three notes return at 0.96 to 1.12x of their strength at a 4096 window (they smeared at 2048) |
| Stretch player, live Chromium | 0.75x speed holds 220.003 Hz; +5 semitones gives 293.673 Hz (target 293.665); live stem switching correct |
| Practice mode, real component | Handover plays 155.54 Hz (target 155.56); speed 0.8x timing confirmed by note changes; export is 30.09 s for a 24 s source |
| Stem mixer, real component | Mute vocals 0.60x, solo bass 0.20x, two stems 0.40x, back to 1.00x |
| Tempo and beats (synthetic drums, 78 to 160 BPM) | Tempo within 0.5%, median beat error about 1 ms, 4/4 vs 3/4 and bar starts found |
| Keys (24 synthetic keys) | 24/24 correct, also with up to 40 cents of detuning; white noise gives confidence 0.11 |
| Chords (synthetic progression) | 98.5% frame accuracy, control with shifted truth 0.6% |
| Melody to MIDI (synthetic) | Notes exact, onsets within 80 ms, file validated by an independent MIDI reader |
| Analysis speed | About 0.7 s for a 58 s song, roughly 3 s for 4 minutes |
| Song analysis, real Music Studio in Chromium (38 checks) | 28.8 s song: 99.4 BPM, Am F C G found, 4/4. F# minor piece: key, 7 in-key chords, capo shapes. Melody clip: MIDI holds exactly its 5 notes. Cancel, weak tempo, silence and file-switch cases pass. About 1 s for 29 s, 4 to 6 s for 173 s |
| Tempo confidence on test audio | Steady drums 0.79, solo melody 0.23, white noise 0.03, silence 0 (cutoff for acting on a tempo: 0.25) |

## Honest limits

* The separation engine was tested with a stand-in model and stand-in runtime. The real HT-Demucs model and ONNX Runtime could not be downloaded in the build sandbox.
* The stretcher is a classic phase vocoder: clean at moderate settings, softer and slightly "phasey" at large changes, mild pre-echo on drums at about 0.6x and slower.
* Analysis accuracy numbers are from synthetic music with known answers. Real recordings are harder; the results are estimates and the panel says so.
* Melody to MIDI follows one voice or instrument. Chord detection covers major and minor triads only.
