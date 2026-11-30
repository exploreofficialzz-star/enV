# Live Studio Engine (web)

On-device noise handling, AutoPitch, lossless capture and a produced "studio look" for enV's music recording tools.
Nothing here uploads audio or video. Everything runs in the browser on the user's device.

## Where it is used

| Tool | File | What it gets |
|---|---|---|
| Live Video Singing Studio | `src/components/engines/music-live-video-studio.tsx` | Studio presets, noise and cleanup, AutoPitch, studio look (5 scenes, 3 shapes), karaoke lyrics, lossless voice WAV, latency-aligned recording, live tuner/meters before and during the take |
| Music Studio duet recorder | `src/components/engines/audio-music-studio.tsx` | Same presets, cleanup and AutoPitch; takes saved as lossless 24-bit WAV and aligned to the song |
| Audio Recorder | `src/components/engines/audio-extra-tools.tsx` | Optional cleanup and AutoPitch; exports a lossless 24-bit WAV |

Shared UI: `src/components/engines/live-studio-panels.tsx`.

## Signal flow

```
microphone / instrument
  -> DC block -> hum notch (50/60 Hz) -> spectral noise reduction -> noise gate -> de-esser
  -> pitch tracker (YIN) -> AutoPitch (TD-PSOLA)                      [public/worklets/env-voice-chain.js]
  -> vocal sound chain (EQ, compressor, amp, reverb, delay)           [src/lib/engines/vocal-presets.ts]
  -> voice bus -> recorder, lossless PCM capture, analysers
backing track -> delay equal to processing latency -> recorder        (voice, backing and picture stay together)
camera -> frame delay line (same latency) -> studio-look canvas -> captureStream -> recorder
```

* The voice processor is one AudioWorklet (`env-voice-chain`). Latency-adding stages exist only when requested at start, so a plain take adds no delay.
* A pitch tracker runs even when AutoPitch is off, for the tuner and the pitch ribbon, at no added delay.
* Room-noise learning: before a take the studio asks for two quiet seconds and builds a noise profile. Skipped when the song is already playing in the duet tool.
* Lossless capture uses `env-pcm-recorder`: raw samples in 4096-frame chunks, encoded to a 24-bit WAV after the take. The compressed MediaRecorder track remains the fallback.

## Modules

| File | Purpose |
|---|---|
| `public/worklets/env-voice-chain.js` | FFT, spectral denoiser, gate, hum filter, de-esser, YIN tracker, pitch corrector, TD-PSOLA tuner, chain core and processor |
| `public/worklets/env-pcm-recorder.js` | Lossless chunked capture worklet |
| `src/lib/live-studio/voice-chain.ts` | Config types and bounds, worklet loading, meters, noise learning, prefetch for offline use |
| `src/lib/live-studio/studio-presets.ts` | 18 presets (voice, instruments, speech) resolving to sound, noise, gate, de-esser and AutoPitch settings |
| `src/lib/live-studio/music-theory.ts` | Notes, scales, tuner readings (mirrored inside the worklet and kept in sync by a test) |
| `src/lib/live-studio/compositor.ts` | Studio look renderer, layouts, frame delay line, pitch trail |
| `src/lib/live-studio/lyrics.ts` | LRC and plain lyrics, active line lookup |
| `src/lib/live-studio/wav.ts` | WAV encoder (16, 24, 32-bit float), PCM capture controller |

## Measured results

Synthetic tests (`npm test`) and real Chromium 157 runs with a fake microphone playing a 215 Hz voice (40 cents flat) over steady noise:

| Check | Result |
|---|---|
| Pitch tracker accuracy, 82 to 880 Hz, 44.1 and 48 kHz | within 2 cents |
| Noise reduction, stationary noise | 12 to 29 dB removed, voice level within 1 dB |
| AutoPitch, hard tune | 215.0 Hz to 219.99 Hz in a real AudioWorklet (0.1 cent from A3) |
| AutoPitch, harmonic purity | above 99.8% of power on harmonics (no stray tones) |
| Live studio, Pop Polish preset | processed voice 219.2 Hz, noise floor between harmonics 10 dB lower |
| Audio Recorder, cleanup and AutoPitch | 220.01 Hz, lossless 24-bit WAV |
| Duet recorder, Hard Tune | 220.07 Hz, lossless 24-bit WAV |
| Composited recording | VP9 + Opus at 1280x720 and 720x1280 |

Latency added: noise reduction 19 ms (best quality) or 8 ms (lowest delay); AutoPitch 15 to 40 ms depending on the chosen voice range. Both are compensated in the recording.

## Honest limits

* Noise reduction targets steady noise (fans, hiss, hum, amp noise). It cannot remove other voices or changing sounds.
* AutoPitch is monophonic: one voice or one melodic instrument. Chords and full mixes are not supported.
* Tuning moves formants slightly for large corrections; the default maximum is 150 to 200 cents.
* The studio look is drawn on the main thread. Browsers pause drawing in background tabs, so the tab must stay visible; the renderer slows to about 20 fps on slower devices.
* iOS Safari has open WebKit audio bugs around microphone routing and echo cancellation. Verify on real iPhones before promising parity.
* Output latency compensation uses the value the browser reports, which can be wrong. Wired headphones are still recommended.
* The fixed delay value from synthetic and fake-device tests is not a substitute for a loopback measurement on real hardware.

## Not done yet

* Android and iOS native apps do not have this engine. They have no on-device noise reduction, AutoPitch or lossless capture yet.
* Real-microphone and real-camera device testing, Safari testing and listening tests by people.
* Saved setups and portable preset files do not yet include the new cleanup and AutoPitch settings (the live studio keeps them in `env.live-video-studio.studio-state.v1` in local storage).

## Tests and guards

```
node --experimental-strip-types --import ./scripts/register-ts-alias.mjs --test src/lib/live-studio/*.test.ts src/lib/engines/vocal-presets.test.ts
node scripts/check-music-live-video-studio.mjs
```

`check-music-live-video-studio.mjs` fails if the AutoPitch presets are marked available without the worklet, its DSP tests and the studio wiring.
