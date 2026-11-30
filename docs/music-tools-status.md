# enV music tools: what is done and what is remaining

Prepared 26 November 2026, updated 29 November 2026 (song analysis is now on the Music Studio screen). Everything below refers to the files in this zip. The 29 November update was applied over `original-enV.zip` and re-checked there.
Rule applied throughout: local first (in the browser, on the device), server only where local is not feasible.

## At a glance

| Area | Status |
|---|---|
| Live recording (noise handling, AutoPitch, studio presets, studio look, lossless WAV) in Live Video Studio, Music Studio duet recorder, Audio Recorder | **Done and verified in a real browser** |
| Stem separation engine (streaming, bounded memory, resumable model store, self-host script) | **Done and verified with a stand-in model.** Not yet run with the real HT-Demucs model |
| Independent speed and key for practice (new stretch engine, live mixer, export at current settings) | **Done and verified in the real component** |
| Song analysis (tempo, beats, bar starts, key, chords, melody to MIDI) | **Done and verified in a real browser**, on screen in the Music Studio (tested on synthetic music only) |
| Loudness metering, mastering, FLAC export | Not started |
| Better or faster separation models (6-stem, RoFormer), worker/threads, server GPU fallback | Not started (blocked on downloads and real-device testing) |
| Android and iOS apps | **Nothing done.** None of the new engines exist there yet |

## DONE

### 1. Live recording (web)
* On-device noise reduction (learns your room in 2 quiet seconds), hum filter, gate, de-esser, real AutoPitch (key, scale, retune speed, vibrato keep), 18 studio presets for voice, instruments and speech.
* Studio look: 5 scenes (Studio Booth, Pro Console, Neon Stage, Lyric Video, Minimal) in 16:9, 9:16 and 1:1, with live pitch ribbon, level and tuner, spectrum, karaoke lyrics, lower-third title, adaptive frame rate. The composited canvas is what is recorded.
* Processing delay is compensated so voice, backing track and picture stay together; processed voice also saved as a lossless 24-bit WAV aligned to the backing track.
* Wired into: `music-live-video-studio.tsx`, the duet recorder in `audio-music-studio.tsx`, and `audio-extra-tools.tsx` (Audio Recorder). The natural-tune and hard-tune presets are now genuinely available.
* Verified: real Chromium with a fake microphone and camera, driving the real components. Processed voice 215 Hz (40 cents flat) came out at 219.2 to 220.07 Hz; noise floor 10 dB lower; valid VP9/Opus video and 24-bit WAV; all eight scene renders inspected by eye. Details in `docs/live-studio-engine.md`.

### 2. Stem separation upgrade
* `segmented-separator.ts`: streaming overlap-add (about 15 MB of rolling buffers whatever the track length), exact crossfades, stems written straight to their final buffers, 4 model runs where the old scheme used 5.
* `model-store.ts`: model kept in browser storage, resumes interrupted downloads, SHA-256 integrity, mirror fallback, HTML-page rejection, memory fallback. After the first download a reload makes zero network requests for the model.
* `separation-limits.ts`: longer tracks at the same memory budget (for example 8 GB desktop 120 s to 190 s). Old limit functions untouched for the Song Stem tool.
* `scripts/fetch-separation-assets.mjs`: self-host ONNX Runtime Web (and optionally the model). The app tries `/ort/` and `/models/` first, public hosts second.
* Verified: unit tests; real Chromium OPFS (abort and resume with a Range request, hash matches); the real Music Studio component with a stand-in ORT and model (stems sum to the input within 1.3e-8, offline on reload).

### 3. Independent speed and key (practice)
* `env-stretch.js`: new phase-vocoder engine, bit-transparent at 1.0x and 0 semitones, 0.25x to 2x speed and plus or minus 12 semitones, loop without a break, live stem gains.
* The live mixer always uses it; the audio bar changes speed only and hands over to the mixer when a key shift is set (play again acts as pause). New action: "Export at current speed and key (WAV)".
* Verified: unit tests; live Chromium audio (0.75x keeps 220.003 Hz; +5 semitones gives 293.673 Hz against 293.665 target); the real component (handover, speed and key moved independently, export length and pitch correct, mute/solo level ratios exact).

### 4. Song analysis (on screen in the Music Studio)
* The "Estimate BPM / key" button now runs the full local analysis (tempo, beats, bar starts, key, chords) with a live percentage and a Cancel button. Loading another file or clearing the session cancels a run that is still going and discards its result. The old button stored its result but never showed it.
* New panel `song-analysis-panel.tsx`: tempo with half and double time readings and "Set metronome to ...", key with alternatives, confidence and tuning, time signature, "now playing" chord with bar and beat, a tappable chord timeline with the beat and bar grid and a playhead, most-used chords, the seven chords that fit the key (highlighted when the song used them), easy capo shapes, and "Download melody as MIDI" (vocal stem when stems exist, otherwise the whole mix).
* A tempo that does not stand out (confidence below 0.25) is shown as "~80 BPM, weak guess" and the metronome is left alone. A track with no beat at all shows a dash and says so.
* Tapping a chord jumps 20 ms into it, because browsers can land a hair early and would show the previous chord.
* Chord and key spelling: the analysis library writes keys and chords with "#" and never flats; the older suggestion helpers only understand the unicode sharp and flat symbols and returned nothing for 10 of the 24 keys. `analysis-view.ts` converts on the way in, compares chords by pitch class and shows one spelling.
* Verified: 32 analysis unit tests (including all 24 keys); the real `AudioMusicStudio` in Chromium (`verification-harness/analysis-ui/`, 38 checks): 28.8 s song read as 99.4 BPM (true 100), Am F C G found, F# minor piece read as F# minor with 7 chords and capo shapes, melody clip exported to MIDI with exactly its five notes, weak tempo, silence, cancel, and file-switch-mid-run cases. Analysis took about 1 s for 29 s of audio and 4 to 6 s for 173 s.
* Not verified: real recordings, the vocal-stem path through real stems, phones and Safari, and the look under the real Tailwind build (the browser harness has no stylesheet).

### Checks run
131 unit tests (the music and live studio files, `audio-studio` and the preset file tests) plus 2 script tests pass; strict TypeScript check of all new libraries is clean (exit 0); the shimmed typecheck of the edited components shows no errors beyond the baseline noise of the stand-in type definitions; all six audio guard scripts pass; the full overlay was re-verified on a fresh extract of `original-enV.zip`.\n\nCorrection to the 26 November note: it said all six audio guard scripts pass, but `check:audio-studio-round9` was failing (its pattern still expected the old microphone wiring, while the recording path now analyses the noise-cleaned signal) and `check:audio-studios` was only satisfied by two unused imports. Both guards are fixed in this update: `round9` accepts the new wiring, and `check-audio-studios.mjs` now requires that the Music Studio mounts the analysis panel and that the panel shows in-key chords and capo shapes.

## REMAINING (in suggested order)

1. **Loudness and mastering.** ITU-R BS.1770 integrated LUFS, true peak, loudness range, platform presets and normalise-to-target, validated against ffmpeg's EBU R128 meter (available here). Then a local FLAC encoder (validated by ffmpeg). MP3 stays on the server FFmpeg path.
2. **Run separation with the real model.** Needs network: run `node scripts/fetch-separation-assets.mjs --model`, test on real devices, pin the SHA-256 in `DEMUCS_MODEL`. Then add faster and 6-stem models (Mini-BS-RoFormer, htdemucs_6s) once their exact input and output shapes are confirmed, move inference off the main thread, scoped cross-origin isolation for threaded WASM, and an async GPU job API as the server fallback.
3. **Android and iOS.** Port or reuse: voice chain and AutoPitch, lossless capture (Oboe on Android, AVAudioEngine on iOS), the stretch player, the separation engine (ONNX Runtime Mobile, LiteRT or Core ML), analysis. Native apps still say speed and key are coupled, which remains true for them. The new song analysis panel (tempo, key, chords, melody to MIDI) does not exist there either.
4. **Real-world testing.** Real microphones and cameras, Safari and iPhone (open WebKit microphone bugs), Android Chrome, a loopback latency measurement, composited-video performance on phones, and listening tests by people for noise reduction, AutoPitch and the stretcher. For song analysis: real recordings (check tempo, key, chords against known songs, then revisit the 0.25 weak-tempo cutoff in `analysis-view.ts`, which was set from three synthetic clips) and melody to MIDI on real vocal stems.
5. **Saved presets.** The new cleanup, AutoPitch and look settings are only kept in local storage (`env.live-video-studio.studio-state.v1`); they are not in portable preset files or saved vocal setups, and the native preset parity guard does not know about them.
6. **Lyric sync from pasted lyrics (forced alignment) and transcription.** Needs model downloads; the licence of the multilingual aligner is non-commercial.

## Known limits and issues

* Everything numeric above was measured on synthetic signals or fake devices. Treat accuracy claims for real music as unproven.
* The stretcher is a classic phase vocoder: softer and slightly phasey at large changes, mild pre-echo on drums at about 0.6x and slower, about 90 ms of window. Say so in the UI (the Music Studio note already does).
* Noise reduction targets steady noise only. AutoPitch and melody to MIDI follow one voice or instrument. Chord detection is major and minor triads only.
* The studio look must stay in a visible tab while recording; browsers pause drawing in background tabs.
* The real-browser tests used a stand-in ONNX runtime and a 5 MB stand-in model, so a console 404 for the WebGPU runtime file appears in that setup only.
* Found but not caused by this work: a duplicate React key warning for `music-practice` in Music Studio; `scripts/check-file-upload-ui.mjs` failing on the original; nine unrelated engine tests that fail offline because packages such as `fflate` and `prettier` are not installed in the sandbox.
* `package.json`: only the `test` script changed. It now runs all new tests.
* Found while doing the song analysis work, not fixed here:
  * `src/components/engines/live-studio-panels.tsx` (from the 26 November work) uses Tailwind names this theme does not define (`text-muted-foreground`, `bg-primary/10`, `text-primary`, `border-primary`: about 20 lines). Tailwind drops unknown classes silently, so those accents and muted texts do not render. The theme's own names are `text-muted`, `bg-accent-soft`, `text-accent`, `border-accent`, `bg-surface-2`. The new analysis panel uses the theme names.
  * When the Arrangement tab is active the page mounts a second `<audio ref={audioRef}>` (inside a hidden block), so `audioRef` points at that element instead of the transport bar's own. It behaves consistently (the transport buttons and the new chord taps both use it) but it is easy to trip over.
  * Chord names inside the analysis library use sharps only ("A#", never "Bb"), so a key such as B-flat major is shown as "A# major".

## How to apply and check

1. Copy every file in this zip over the same path in your enV repo (all are full files).
2. `npm test` (or just the new tests: see the `test` script), then all six audio guard scripts (`check:audio-studios`, `check:audio-studio-interfaces`, `check:audio-studio-usability`, `check:audio-session-handoff`, `check:music-live-video-studio`, `check:audio-studio-round9`), then `node scripts/check-music-live-video-studio.mjs` and `node --experimental-strip-types --import ./scripts/register-ts-alias.mjs scripts/check-audio-studios.mjs`.
3. For offline separation run `node scripts/fetch-separation-assets.mjs --model` (or set `VITE_SEPARATION_MODEL_URL`), then rebuild.
4. `verification-harness/` holds the browser scripts I used (Playwright and esbuild with stubbed icon and Radix packages). They contain sandbox paths and are evidence, not part of the app. `verification-harness/analysis-ui/` drives the real Music Studio through the song analysis panel.

## File inventory

### New (47)
- `docs/live-studio-engine.md`
- `docs/music-tools-status.md` (a copy of this file)
- `docs/music-studio-engine.md`
- `public/worklets/env-pcm-recorder.js`
- `public/worklets/env-stretch.js`
- `public/worklets/env-voice-chain.js`
- `scripts/fetch-separation-assets.mjs`
- `scripts/fetch-separation-assets.test.mjs`
- `src/components/engines/live-studio-panels.tsx`
- `src/components/engines/song-analysis-panel.tsx`
- `src/lib/live-studio/compositor.test.ts`
- `src/lib/live-studio/compositor.ts`
- `src/lib/live-studio/lyrics.test.ts`
- `src/lib/live-studio/lyrics.ts`
- `src/lib/live-studio/music-theory.test.ts`
- `src/lib/live-studio/music-theory.ts`
- `src/lib/live-studio/studio-presets.test.ts`
- `src/lib/live-studio/studio-presets.ts`
- `src/lib/live-studio/voice-chain.test.ts`
- `src/lib/live-studio/voice-chain.ts`
- `src/lib/live-studio/wav.test.ts`
- `src/lib/live-studio/wav.ts`
- `src/lib/music-studio/analysis/analysis-view.test.ts`
- `src/lib/music-studio/analysis/analysis-view.ts`
- `src/lib/music-studio/analysis/analyze-track.test.ts`
- `src/lib/music-studio/analysis/analyze-track.ts`
- `src/lib/music-studio/analysis/dsp.ts`
- `src/lib/music-studio/analysis/harmony.test.ts`
- `src/lib/music-studio/analysis/harmony.ts`
- `src/lib/music-studio/analysis/melody-export.test.ts`
- `src/lib/music-studio/analysis/melody-export.ts`
- `src/lib/music-studio/analysis/melody.test.ts`
- `src/lib/music-studio/analysis/melody.ts`
- `src/lib/music-studio/analysis/rhythm.test.ts`
- `src/lib/music-studio/analysis/rhythm.ts`
- `src/lib/music-studio/analysis/synth.ts`
- `src/lib/music-studio/model-store.test.ts`
- `src/lib/music-studio/model-store.ts`
- `src/lib/music-studio/segmented-separator.test.ts`
- `src/lib/music-studio/segmented-separator.ts`
- `src/lib/music-studio/separation-limits.test.ts`
- `src/lib/music-studio/separation-limits.ts`
- `src/lib/music-studio/stretch-engine.test.ts`
- `src/lib/music-studio/stretch-player.test.ts`
- `src/lib/music-studio/stretch-player.ts`
- `src/lib/music-studio/stretch-render.test.ts`
- `src/lib/music-studio/stretch-render.ts`

### Modified (9, all full files)
- `package.json`
- `scripts/check-audio-studio-round9.mjs`
- `scripts/check-audio-studios.mjs`
- `scripts/check-music-live-video-studio.mjs`
- `src/components/engines/audio-extra-tools.tsx`
- `src/components/engines/audio-music-studio.tsx`
- `src/components/engines/music-live-video-studio.tsx`
- `src/lib/engines/vocal-presets.test.ts`
- `src/lib/engines/vocal-presets.ts`
