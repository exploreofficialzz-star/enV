# Verification harness (evidence, not part of the app)

These are the scripts used to test the music tools in a real browser (Chromium via Playwright) inside the build sandbox.
They contain sandbox-specific paths (`/tmp/e2e`, `/tmp/browser`, `/opt/npm-tools`, `/opt/pw-browsers`) and need adjusting before you can rerun them.

* `make-fixtures.py` creates the fake microphone WAV (a 215 Hz voice, 40 cents flat, over steady noise), a 24 s backing track and a 5 MB stand-in model.
* `browser/` tests the worklets directly: `audio.*` (noise, AutoPitch, live microphone to lossless WAV), `visual.*` (every studio-look scene rendered to PNG), `record.*` (canvas plus audio into MediaRecorder), `store.*` (real browser storage resume), `stretch.*` (live pitch-safe player), `learn.*` (noise learning timing).
* `e2e/` bundles the real React components with esbuild (icons and the Radix slot stubbed) and drives them like a user: `run.mjs` (Live Video Studio), `run-recorder.mjs`, `run-duet.mjs`, `run-sep.mjs` (separation with a stand-in ONNX runtime and model, twice across a reload), `run-practice.mjs` (key shift handover, speed, export), `run-mixer.mjs` (mute and solo levels).
* `dsp-explorations/` holds the throwaway measurement scripts used while tuning the engines.
* `studio-look-scenes.png` is a contact sheet of the studio-look scenes.

The stand-in ONNX runtime (`e2e/sep/ort/ort.wasm.min.mjs`) splits the mix into four weighted copies, so a correct streaming separator must make the stems sum back to the input. It proves the plumbing, not separation quality.

## analysis-ui (added 29 November 2026)
`analysis-ui/` drives the real Music Studio through the song analysis panel in Chromium: `make-fixtures.mjs` writes the test audio (a 28.8 s song with drums at 100 BPM and an Am F C G progression, a 4 s sung melody, an F# minor piece, a 173 s track and 6 s of silence), `build.mjs` bundles the real components with esbuild (icons and the Radix slot stubbed), `server.mjs` serves them, and `run.mjs` checks 38 things: tempo, key, chords, half and double time and the metronome, tapping a chord, weak tempo, silence, MIDI export, cancel, switching file mid-run, and sharp keys. `diag-tempo-confidence.mjs` prints the tempo confidence on song, melody, noise and silence (the numbers behind the 0.25 cutoff). Paths are sandbox paths (`/home/claude/work/...`) and need adjusting. The harness page has no Tailwind stylesheet, so it proves behaviour, not looks.
