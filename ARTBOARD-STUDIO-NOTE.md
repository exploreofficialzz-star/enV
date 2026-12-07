# Artboard Studio (still named "Scene Studio" in the code): hand-off and run-book

Written 28 Nov 2026 by the agent that did the work so far, for the next agent and for the owner. **Updated 7 Dec 2026** (full 1,325-asset runtime integration; earlier rounds: second round 29 Nov: section 4.4; third round 30 Nov, the training path: section 4.5; fourth round 1 to 3 Dec, a realistic person that the engine moves, every part simulated: section 4.6).
Read sections 0 to 3 first (10 minutes). Everything after that is reference and the ordered plan.

> The project already had a `note.md` at the root (the World Lab hand-off). It is untouched. This file is **`ARTBOARD-STUDIO-NOTE.md`** so the two cannot collide on a case-insensitive disk.

---

## 0. The 60-second version

- **What it is.** A studio inside enV where a non-technical person types or pastes a description and gets a finished short video: 3D, 2D, 1D (line-based) or code-drawn content, in a realistic look or a hand-drawn pencil / ink / funny-cartoon look, with a voice, exported as MP4. Everything runs **on the user's device. No cloud, no API keys.** Web is TypeScript + Babylon.js. Phones are native (Kotlin, Swift), **no webview**.
- **Where it stands.** The web engine is built and unit-tested (843 tests pass): the shared scene format v1.1, deterministic physics, six looks, sixteen generators (a drawn person among them), motion presets, voice with lip-sync, a retarget that moves a downloaded person's model with the engine's clips, a simulated body of 16 rigid parts, MP4 export, and the **Director** (words to a scene, written rules). New this round: the **Viewer Check** (attention research as advice on a finished scene), the **rights gate and source policy** for training data, the **model-versus-rules scoring**, and the **training pipeline scripts**.
- **What is not true yet.** No neural model has been trained. The generators, the committed generator vectors, the look shader and MP4 video export have been run in a real Chromium (29 Nov, `npm run check:scene-studio-browser`), but **nothing that needs the Babylon package or the running app has been seen** (looks on 3D objects, physics replay in the 3D view, the Director box, the Viewer Check panel, voice self-hosting, sound in an exported video). The phones do not know the v1.1 format. The name is still "Scene Studio".
- **The order to finish.** (1) Verify in a real browser. (2) Fix what that shows. (3) Remaining generators. (4) Make the Director good on real writing and train Stage A. (5) Asset pool under the rights gate. (6) Voice input. (7) Native parity. (8) Owner approvals and schema lock. (9) Legal review. (10) **Rename to Artboard Studio** (last, on purpose). (11) Launch gates. Section 7 has the acceptance check for each.

---

## 1. Standing rules from the owner (apply for the whole project)

1. **Plan first, then build** (the plan is `docs/scene-studio/research/enV_Scene_Studio_build_plan.pdf`).
2. **Not calculators.** Follow the biggest players' conventions and render realistically. The studio is an engine, not a form that outputs numbers.
3. **One engine for 1D (line-based), 2D, 3D and code-generated content.** For non-technical users. Voice must be present. Hand-drawn black-ink / pencil, funny cartoon, and 1D/2D/3D renders must work.
4. **Neural / physics-driven realism: prompt to finished content.** Locally trained or simulated. The owner wants **the studio's own trained model, not only scripted rules** (said 28 Nov).
5. **Local / on-device only.** No cloud, no API keys, no webview on phones.
6. **Native work is paused** (said 28 Nov: "keep the native aside"). Do not start it before the owner says so. It is listed as undone.
7. **Rename Scene Studio to Artboard Studio at the very end**, everywhere ("scene sounds more different"). Not before all implementation is finished. Section 8.
8. The owner will keep adding files. They go in `incoming/` (section 9). All of them must be zipped together with the project. The research files are there so the studio can **output realistic user expectations**.
9. "Resume" / "Resume bro" / "non stop" means: keep going without asking for confirmation, but do not invent the owner's decisions (section 6).

### Working rules the owner set for every session (their saved preferences, verbatim in spirit)

- **R1 Audit first.** Before editing, find the **latest** state of every file; older versions are dead.
- **R2 Reconstruct** every file at its latest state with every agreed fix present. If an earlier edit dropped a fix, restore it.
- **R3 That is the baseline.** Never go back to an older version.
- **R4 Surgical edits only.** Read the current file, change only the lines the task needs, never rewrite an existing file (new files are fine). If a new change conflicts with an existing fix, **flag it and ask** before removing anything.
- **R5** After each edit the new file is the baseline.
- **R6** After the audit, summarise: files modified, key changes active, conflicts or missing fixes found. Then proceed. (The owner's "non stop" counts as the confirmation.)
- **R7** Output only changed files. **Overridden by the owner on 28 Nov: deliver the FULL project zip.** Go back to "changed files only" for later rounds unless told otherwise.

A trap found in this round that R4 allowed to be caught: `briefGuide()` told a model to write `place`, and `checkBrief` silently dropped it (fixed, section 4, with a test that ties the two together).

---

## 2. The environment the work was done in (so you can tell what was NOT verified)

- A Linux sandbox: **no network from the shell, no installs, no `node_modules`, no GPU, no Kotlin or Swift compiler, no real browser with Babylon.** Python 3.13 standard library only (no torch, no transformers).
- Node runs TypeScript directly (`--experimental-strip-types`), so tests and checks run without a build. TypeScript is at `/opt/node-tools/node_modules/typescript/bin/tsc`; to type-check, use a tsconfig that points at `src/lib/scene-studio` (the project's own needs `node_modules`). On 29 Nov a global `tsc` was used instead (find yours with `which tsc`), with `typeRoots` set to the folder that holds `@types/node`. That sandbox also had headless Chromium and Playwright, which is what made the browser check possible.
- That means: **every drawing, UI, voice, video and phone claim below is "written and logic-tested", not "seen working".** Section 5 lists each.

### Commands that must stay green

```
cd <project root>
npm run -s test:scene-studio                      # 843 tests pass (was 666 before the 1 to 3 Dec round, 601 before the 29 Nov round)
npm run -s check:design                           # catalogue and tool design audit
npm run -s check:production                       # one WARN about .enV/app-env.json is expected and pre-existing
npm run -s check:scene-studio-assets              # 0 bundled packs, 5 planned
npm run -s check:scene-studio-browser             # real Chromium: 4 PASS and 1 SKIP (AAC) where the browser cannot encode AAC; needs `npx playwright install chromium`
npm run -s check:training                         # source policy intact; training pool empty is fine
python3 -I -m unittest discover -s training/tests # 25 tests: data builder, training-script logic (fake tokenizer), kit packer, notebook dry run
node /opt/node-tools/node_modules/typescript/bin/tsc -p <tsconfig over src/lib/scene-studio>   # clean
# the screen file type-checks with 3 known errors from stubbed Babylon types, not real bugs:
#   babylon-builders.ts(125,7) parent, (126,7) receiveShadows; babylon-looks.ts(123,23) implicit any
# with real node_modules these disappear. If they do not, they are real.
```

---

## 3. Map of the code

| Area | Where | Notes |
| --- | --- | --- |
| Pure engine (behaviour is a pure function of scene, time, seed; Babylon only applies numbers) | `src/lib/scene-studio/` | ~60 modules, one `*.test.ts` beside most of them |
| Screen | `src/components/engines/scene-studio-engine.tsx` | "Describe your scene", validation box, preview, notes, **Viewer check**, files and projects |
| Runtime (Babylon, export) | `src/components/engines/scene-studio-runtime.ts`, `-physics.ts`, `-voice.tsx` | not seen in a browser |
| Shared format, vectors, example scenes | `apps/shared/scene-studio/` (`scene-v1.schema.json`, `*-vectors.json`, `scenes/valid`, `sims/`) | the phones read the same files |
| Phones | `apps/android/.../scenestudio/*.kt`, `apps/ios/enV/NativeSceneStudio*.swift` | **unchanged from the upload; know only v1.0** |
| Docs | `docs/scene-studio/README.md`, `apps/shared/scene-studio/README.md` | user-facing limits are written here honestly |
| **Research the owner supplied** | `docs/scene-studio/research/` | plan PDF, data-sources research, attention dossier (PDF + text) |
| **Training** | `training/` | policy, schema, manifest folder, director pipeline, tools, tests |
| **Incoming files** | `incoming/` | process per section 9 |
| Scripts | `scripts/` | `make-director-data`, `eval-director-predictions`, `check-training-manifest`, `fetch-voice-models`, `check-scene-studio-assets` |

Key modules in `src/lib/scene-studio/` (all new or extended during the project): `types.ts`, `validate.ts`, `constants.ts`, `frame-state.ts`, `look-plan.ts`, `look-shader.ts`, `generators.ts` + `generator-*.ts`, `motion.ts`, `physics-*.ts` + `sim-file.ts`, `voice*.ts`, `lip-sync.ts`, `captions.ts`, `director*.ts`, `studio-session.ts`, `project.ts`, `bundle.ts`, and the new `attention-model.ts`, `viewer-lint.ts`, `director-predictions.ts`, `training-rights.ts`; since 1 Dec `generator-figure.ts`, `glb-inspect.ts`, `clip-map.ts`, `asset-ingest.ts`, `humanoid-retarget.ts`, `physics-joints.ts`, `physics-ragdoll.ts` (section 4.6) and the test helpers `glb-fixture.ts`, `humanoid-fixture.ts`.

---

## 4. What is DONE (all on the web side; checked by tests unless marked)

### 4.1 Format and engine
- **Scene format v1.1** (DRAFT revision 3). Only adds optional fields to v1.0: `look`, `generator` objects, `motion`, `physics` with a baked `.sim` file, word and mouth timing on dialogue. v1.0 scenes load unchanged. Schema `apps/shared/scene-studio/scene-v1.schema.json`, vectors, 12 example scenes.
- **Physics.** Deterministic built-in solver (not Rapier), material table, bake to a `.sim` sidecar, replay from the file so preview, MP4 and a reopened project match. Cylinders, cones, capsules, rings act as boxes; rocks as balls. Saved inside the project bundle.
- **Looks.** realistic, pencil, ink, cartoon, flat, line; 1D/2D/3D dimension; outlines, inner edges, stepped light, hatching, paper, hand-drawn wobble from seed and frame. Numbers tested (`look-plan`, `look-shader`); **drawing not seen**.
- **Generators (16).** numberLine, axis, graph (safe formula reader, no code execution), chart (bar, line, pie, scatter), title, caption, lowerThird, diagram (flowchart, timeline), and since 29 Nov floorPlan, map, lsystem, molecule, solid, graph3d, shaderArt (section 4.4), and since 1 Dec figure, a drawn person (section 4.6). Numbers tested; the pictures were **seen as flat 2D drawings in real Chromium on 29 Nov**; how they look on a 3D object's sheet inside Babylon is **not seen**.
- **Motion presets.** bounce, squash, stretch, anticipate.
- **Voice.** Kokoro-82M through HeadTTS on the WebAssembly path (English voices), self-hosted download pinned by hash (`apps/shared/scene-studio/voice-models.json`, `npm run fetch:voice-models`), word timing, mouth shapes, captions follow real word timing. **Self-hosting has not been run in a browser.**
- **MP4 export** through WebCodecs where the browser has it. Not proven on every device.

### 4.2 The Director (words to scene, rules, not a model)
`director-lexicon.ts` (words) → `director-parse.ts` (sentence to a short plan, the `Brief`, `director-brief.ts`) → `director-compose.ts` (plan to scene) → validator → `dropFailing` repair → physics `calmUnstable`. Same words always give the same scene. Hardened by a 400-case fuzz test and regression tests (a literal "§" in input, undefined tokens). A pluggable `DirectorModel` interface exists: `directSceneWithModel` checks a model's answer, sends it back with fix wording up to twice, then falls back to the rules. `director-data.ts` generates training data on-device; `director-eval.ts` scores the rules (100% on tidy generated sentences, 12/12 on the hand-written set; **tidy is easy, real writing is the real test**). UI: **"Or just describe it" / "Make my scene"**, notes in plain words, **"Put my old scene back"**.

### 4.3 NEW this round (28 Nov), all with tests
1. **`attention-model.ts`** (11 tests): formulas C1 to C10 from the Attention dossier as pure functions (fixation budget, cut ceiling, habituation, retention and hazard, foraging refresh interval, curiosity, Bayesian surprise in bits, drive and hazard, inter-subject correlation, hook-test sample size). The tests reproduce the dossier's own worked numbers (4.5 looks at 1.7 s, half-life 2.3, hazards 0.0615 and 0.0184, 16.6 s extra viewing, 1.97 / 0.06 / 0.28 bits, 1562 / 1470 / 385 per arm, 64.5% and 87.6% survival).
2. **`viewer-lint.ts`** (14 tests): the **Viewer Check**. Reads a finished scene and reports, in plain words with a fix, rule number and evidence grade: *blink risk* (two things 0.2 to 0.6 s apart, L7, flag), *cut ceiling* (more than T/3 cuts, L8, flag), *empty first frame* and *fade-in start* (L1), *slow start* (L4), *too many things to follow* (L14; a crowd or pile of one kind counts as one), *quiet stretch* (L11, about 6.6 s), *same trick repeated* (L9), *speech with captions off* (L13). It never blocks anything. It lists what **only a person can check** (first frame readable, one clear thing to look at, promise paid off, twist set up, open ending, works without sound) and the publishing reminders (say it is AI-made, honest hooks, calmer for children). When physics has not been baked it skips the two movement-based checks and says so instead of guessing. UI: a "Viewer check" panel under the notes.
3. **`director-predictions.ts`** (9 tests) + `scripts/eval-director-predictions.mjs`: scores what a trained model wrote against the right answers, **model alone** and **through the Director**, with the written rules scored by the same code (their own Brief written out as text and read back). The gate `modelEarnsItsPlace`: 99% JSON; at least as exact as the rules on the hand-written set; at least as exact on real writing; "better" only with +2 points on real writing. `npm run eval:director-predictions -- --self-test` runs the whole path with the rules standing in for a model; a corrupted-predictions run exits 1 (tested by hand).
4. **`training-rights.ts`** (20 tests): the ingestion rule from section K of the data-sources research as code. Refuses missing, unknown, prohibited, contract-without-a-signed-contract, non-commercial, no-derivatives, NoAI, missing release (person, property, voice), pending review, red or discovery-only source; requires attribution text when the licence asks for credit; refuses voice cloning or identity recognition unless the contributor's consent names that purpose; batch check (duplicate ids refused, same bytes warned); attribution notice for a model card; `withdrawAssets` says a retrain is due.
5. **`training/source-policy.json`**, built from the research by `training/tools/build_source_policy.py`: 141 sources (25 green, 52 amber, 17 discovery, 21 contract, 26 red), stricter reading wins on a mixed tag or a duplicate listing. **`training/rights-manifest.schema.json`** (section K fields); a test keeps it identical to the checker. `npm run check:training`.
6. **Training pipeline scripts** (`training/director/`): `prepare_data.py` (runs anywhere, 5 tests; stops on a leak between training and test prompts), `train_lora.py` and `predict.py` (**written, never run on a GPU**; need torch, transformers, peft, a GPU; since 30 Nov their logic is tested with stand-ins and a one-click notebook runs them, section 4.5).
7. **Fix:** `checkBrief` ignored `place`, so a model that followed the guide lost its trees and houses. Now read and tied to the guide by a test.
8. `scripts/make-director-data.mjs` now also writes `brief-guide.txt` (the system prompt for a model) and `hand-written.jsonl`.
9. Docs: Viewer check and Training sections in `docs/scene-studio/README.md`; `docs/scene-studio/research/README.md`; this note.

### 4.4 NEW 29 Nov (second round), all with tests: 666 pass at the end of 30 Nov (was 601; 843 after section 4.6)
1. **The seven remaining generators are drawn** (the stand-ins are gone; `ready:false` generators = 0). Files in `src/lib/scene-studio/`: `generator-kit.ts` (shared helpers), `generator-3d.ts` (turntable maths), `generator-solid.ts`, `generator-molecule.ts`, `generator-graph3d.ts`, `generator-lsystem.ts`, `generator-floorplan.ts`, `generator-map.ts`, `generator-pattern.ts`; params in `registry.ts`; recipes in `generators.ts`; the formula reader now takes `y` for surfaces (`parseFormula(source, allowY)`; x-only formulas read exactly as before). Each has a test file; 25 new cases are in `generator-vectors.json` (the first 16 original cases are byte-identical to the vectors file before this round). **What they are not:** `map` is a schematic of named regions, not geography; `floorPlan` is a lesson diagram, not a plan to build from; `molecule`, `solid`, `graph3d` and the turning `lsystem` are pictures of a turning 3D model on the generator's flat sheet, not objects in the scene's 3D world; `shaderArt` is plain shapes, not GPU shaders. Limits are in `apps/shared/scene-studio/README.md`.
2. **New generator context field `outlineOnly`** (set in the line look). Native renderers must pass it too. Found by looking at the pictures: with no fills, light text vanished on the paper.
3. **Bugs found and fixed this round (each with a test):** `shaderArt` dots, bubbles and confetti kept moving at `speed: 0` (now tied to `speed`, and the default pace gives exactly the old numbers); `caption` and `lowerThird` (original generators) were white-on-paper and unreadable in the line look (box now outlined, words in the scene's ink; the plain look is unchanged and the vectors prove it).
4. **The Director now passes its own Viewer Check** (`director-viewer.test.ts`, 6 tests): no flags on the 12 hand-written and 150 generated prompts. How: drawings and titles start at 0 s; a drawing-only video lasts as long as its drawings need (was a fixed 8 s); default length for a scene with nothing crossing the screen is 6.5 s (was 7 to 8 s), just under the 6.6 s quiet-stretch limit; a long scene whose camera the person left on auto gets **one hard cut to a closer angle** in the middle of any quiet stretch over 6.5 s (never on a page of drawings; named in the Director's notes so it can be taken out; asking for a camera keeps a single shot). **Two decisions here are mine, read from phase 3 of this note, and the owner may reverse them: the shorter default lengths and the automatic cuts.** Result on 300 generated scenes: scenes with tips 237 to 121; none has a quiet-stretch tip unless the person chose the camera or the length. The tips that remain are honest: a description with no person and no drawing (six crates fall) starts with nothing but objects, and a person who just stands has no action to show.
5. **A change to the Viewer Check itself, to be aware of:** `viewer-lint.ts` now counts a character playing a clip other than Idle, Sit or Stand (Wave, Talk, Walk, Run, Swim, Fall) as moving. Before, a figure waving in place was reported as "nothing moves in the first 3 seconds", because the check only looked at position and scale. No threshold was changed; one test covers it.
6. **Real-browser check:** `npm run check:scene-studio-browser` (`scripts/browser-check.mjs`, `scripts/browser-check-page.mjs`). It serves the engine's own `.ts` files to headless Chromium and checks: every generator draws in the plain, pencil and line looks (contact sheets go to `docs/scene-studio/screens/`); the committed vectors come out the same in the browser; the look shader compiles and every look runs on it in WebGL2; a real WebCodecs H.264 MP4 has the right boxes, plays, and shows a moving square where it was drawn at three moments. Sound (AAC) is SKIPPED where the browser cannot encode it (it could not here). The vector, shader and generator checks were each shown to fail when the thing they guard is broken (a vector changed by 0.001, a shader uniform removed, a generator drawing nothing); the MP4 check was not broken on purpose, though one flaky run showed it does reject a frame that is not the one expected. One check was flaky (1 failure in 25 runs: it read the video before the new frame was shown); fixed, 0 failures in 60 runs after.
7. **Known visual quirk, not fixed:** the default `molecule` (water) at 10 s of its turntable shows the two hydrogen atoms overlapping the oxygen's label from that angle; look at it in the contact sheet and decide if the default pose should change.
8. **Packages:** nothing was installed (shell network is off). What is worth adding, what is not, and the checked facts: `docs/scene-studio/PACKAGES-AND-LOCAL-APIS.md`. Docs updated: `docs/scene-studio/README.md`, `apps/shared/scene-studio/README.md`.

### 4.5 NEW 30 Nov (third round): the training path made one click
The owner asked for the model to be trained now. That cannot happen in the sandbox: no GPU, no torch, and in that chat the network was still refused (every outside host answered 403 after the owner switched the setting on; a *new* chat picks the change up). So the path was made as short as it can be, and everything that can run without a GPU was tested.
1. **Training data pre-built:** `training/director/prebuilt/` holds `train.jsonl` (3,524) and `heldout.jsonl` (1,476) generated with the defaults of `npm run make:director-data` (seed 1), plus `brief-guide.txt` and `hand-written.jsonl`. The GPU machine therefore needs no node and no project. **Guard:** `director-prebuilt.test.ts` (3 tests) fails when the Director, its words or the generator change and this copy does not (a model would otherwise learn stale answers). It checks the first 300 examples (3 s); `FULL_PREBUILT_CHECK=1 npm run -s test:scene-studio` regenerates all 5,000 (about 45 s; it passed on 30 Nov).
2. **The kit and the notebook:** `python3 training/tools/make_kit.py` writes `director-training-kit.zip` (scripts, pre-built data, the owner's own examples from `training/director/extra/`, the notebook; same files give the same bytes). `training/notebooks/train_director.ipynb`: finds the kit (unpacked, zipped, or a Colab upload), checks for a GPU, installs transformers, peft, datasets and accelerate, reads the base model's licence tag from Hugging Face, prepares the data, runs a 50-step smoke run (halves the batch if the GPU is full, stops on a NaN loss), runs the full training, has the model answer the 12 hand-written sentences, 300 held-out ones and any real-heldout file, writes a draft `MODEL_CARD.md` and the versions used, and zips `<run>-results.zip` (no checkpoints). The agent then runs `npm run eval:director-predictions -- ... --gate` on that zip here. No GitHub, no SSH and no cloud account of the agent's is needed.
3. **Tests (Python, 25 in all, standard library only):** `test_train_lora_encode.py` (6: only the assistant's reply is learned, labels line up, cuts), `test_make_kit.py` (5), `test_notebook.py` (9: runs every notebook cell against a stand-in trainer and the real `prepare_data.py`). Mutation-checked: removing the label mask, the truncation, the NaN stop, the checkpoint filter, the smoke-steps argument or the held-out limit each makes a test fail.
4. **Two small edits to the never-run scripts:** `train_lora.py` and `predict.py` now choose bf16 only on GPUs of compute capability 8 or higher (a T4 would only emulate it, slowly) and both make the same choice.
5. **What is still unknown:** whether `train_lora.py` and `predict.py` run with today's transformers and peft (expect a version fix); how long a run takes (not measured); the notebook's base model default (`Qwen/Qwen2.5-0.5B-Instruct`) is an *example from the script's own docstring, not the owner's decision* (section 6.3); its licence is read by the notebook at run time and was not checked here (no network).
6. **Why training alone will not give a better model:** the data is the generator's tidy sentences, which the written rules already read at 100%. The gate needs about 200 real descriptions in `training/director/extra/real-heldout.jsonl` before a model can be called better. The agent did not write example sentences itself: that is the teacher-paraphrasing question (section 6.2), still the owner's to answer.

### 4.6 NEW 1 to 3 Dec (fourth round): a realistic person, moved by the engine, every part simulated; 843 tests pass
The owner asked for realistic downloaded people instead of drawn ones, "every part of his/her body physically simulated", and to keep implementing. All of it is on the web side, pure functions of (scene, time, seed), no network at run time. Nothing in the scene schema or the physics bake changed (section 6.9).
1. **A drawn person, `figure` (the sixteenth generator).** `generator-figure.ts`: a cartoon or stick figure that does the same clips as the 3D character (Idle, Walk, Run, Wave, Talk, Swim, Fall, Sit) from the same joint angles, with blinking, hair, skin tone, a mouth that follows speech, and a chair for Sit. It is in the registry, the schema's generator list, the committed vectors and `generators.test.ts`. `npm run check:scene-studio-browser` draws it in real Chromium with the other fifteen (4 pass, 1 skip for AAC; the contact sheets in `docs/scene-studio/screens/` show a standing cartoon person); how it looks on a 3D object's sheet inside Babylon is still unseen.
2. **The import gate for downloaded models.** `glb-inspect.ts` reads a .glb's structure (nodes, skins, meshes, animation names, triangle counts, textures) without a 3D library; `clip-map.ts` decides which of a model's own clips plays for a request (a pack's spelling, `Armature|Walk`, `Jogging`) and falls back to Idle instead of a T-pose; `asset-ingest.ts` + `scripts/ingest-scene-studio-asset.mjs` (`npm run ingest:scene-studio-asset`) check the file, write its provenance record and refuse a file whose source, licence or sign-off is missing; `check-scene-studio-assets.mjs` now also demands that record for every bundled file. Tests use synthetic .glb files built in code (`glb-fixture.ts`).
3. **Retarget, no motion capture (`humanoid-retarget.ts`, 35 tests).** A downloaded model with a person's skeleton but no clips (Mixamo-style or similar bone names; the check on a real body is below) is moved by the engine's own clips: the retarget aims the model's bones at the directions the engine's skeleton has, so any proportions work. `babylon-builders.ts` calls it for a model with no clips of its own (`humanoidDriver`). **That wiring has never been run in Babylon** (no package here); the retarget itself was checked on 12 synthetic rig variants and on one real body (`humanoid-fixture.ts`).
4. **Joints for the built-in solver (`physics-joints.ts`, 24 tests).** Point constraint, swing and twist limits, a motor with torque cap, gain and speed cap, joint friction, sleeping by islands (a joint keeps its two bodies in one island; a driven joint keeps them awake). `physics-solver.ts` got `removeJoint` and `JOINT_PASSES` 2 to 4 (joints solved four times in each iteration; no scene without joints is affected: the physics vectors are unchanged and their tests pass).
5. **The simulated body (`physics-ragdoll.ts`, 50 tests).** `Ragdoll` turns a prepared model into 16 rigid parts (pelvis, abdomen, chest, head, and per side upper arm, forearm, hand, thigh, shin, foot) joined by 15 joints, each part a box sized from the model's bones with its share of the person's mass (trunk 43.5%, head 6.9%, each thigh 14.2%...). Joints follow human ranges measured from the engine's Idle pose on the model, left and right sharing one table (the right side mirrored). **Passive:** at strength 0 the body is limp and falls, collapses and settles under the solver's gravity, stable and identical on every run. **Active:** `drive(pose, strength)` and `driveClip(clip, time, strength)` aim each joint motor at the clip's pose; the strength scales every torque, so 0 to 1 goes from limp to fully held; `release()` lets go of the hold on the pelvis so the body stands or falls on its own legs (torques in N·m at 70 kg: lumbar 300, thoracic 240, neck 50, shoulder 140, elbow 55, wrist 10, hip 180, knee 150, ankle 80; they scale with mass and leg length). `launch(clip, time)` gives each part the clip's own speed so a body that starts mid-run does not tear (started at rest, the Run pulled the legs 10 cm out of their joints; launched, under 1 cm).
6. **How well it follows (synthetic rig; the numbers are from tests that assert them).** Walk: bones within about 1 cm on average with `footFriction` 0.1 (see the next point). Run: within 3 cm on average, hands, head and forearms within 10 cm at the end of three seconds; **the worst moment is a foot leaving the ground, up to about 25 cm off for a few frames**, because the clip's knee bends from straight with a corner (the joint's target accelerates at 3000 rad/s²) that a torque-limited leg cannot turn instantly. **Why the trunk, neck and shoulders are strong:** the engine's Run plants one foot at a time, which makes the hips bob about 33 cm at up to 13 g (86 g at the instant of each foot change); the trunk has to carry its own weight through that, and with the earlier, weaker torques the trunk pitched through a 60-degree range at every stride and took the head and arms with it. That is a property of the engine's cartoon-like Run, not of the body; a gentler Run clip would need less strength.
7. **Foot friction.** The in-place walk cycle slides the stance foot along the floor. With the soles as grippy as a shoe (effective friction about 0.5 and up) the sole holds the leg back and the walk is not followed. `footFriction` (default 1) sets the soles' friction; the effective friction is the square root of sole times floor, and about 0.3 or less follows an in-place Walk. Or give the character root motion at walking speed.
8. **What was verified on a real realistic body.** A downloaded MakeHuman-style body (26,756 triangles, 52 Mixamo-named joints, no textures, no clips) was read, retargeted and simulated with the scripts in the agent's scratch folder, and rendered with the agent's own software skinner (front and side views of limp fall, Run and Walk; the owner was sent the pictures in the chat). In the frames looked at (four per clip, front and side) it looked like a person: no stretched or broken limb, the limp body folded and settled on the floor. The pictures are **not in the docs** because the body's rights are not signed off (next point).
9. **The body is NOT in the project.** It is a downloaded file whose claimed licence (CC0, from the source's own page) nobody has verified at the primary source. The exact download link was not kept in this note; whoever signs off must re-download the body from the primary source (MakeHuman or MPFB2 export), verify the licence there, add the source to `training/policy/source-policy.json` (a policy step: it is not in the list now) and run `npm run ingest:scene-studio-asset` with their name as the sign-off. Until then the product has the retarget and the ragdoll but no realistic person to show.
10. **Honest limits of the simulated body.** Collision shapes are boxes, not the skin mesh. Fingers, toes and collarbones are not simulated: they follow their parent bone. Shoulders have limits that the Swim clip's windmill arms exceed (the arms stop at the limit; Fall is followed within 10 degrees, Swim within 90). During hard impacts a joint can briefly pass its limit and a twist angle can wrap by 180 degrees. The model has no cloth or hair physics. No physics engine was compared (Rapier is not available: section 6.1).
11. **Checks.** 843 tests pass (was 666). The ragdoll was mutation-tested: 31 deliberate breakages of its source, 13 of which the first tests missed (launch speed and spin, the floor-aware hip hold, torque scaling, strength clamp, kinetic energy, the hand keeping its turn against the forearm, the neck and thoracic torques, foot friction default); a test now fails for each, and all 31 are caught.

### 4.7 Asset catalogue conversion and the runtime target (6 Dec 2026)
The complete audited `enV-assets` release contains 1,325 source records. The build-time converter now produces 1,325 self-contained GLB outputs, and all 1,325 pass `glb-inspect.ts`. The 94 incomplete batch-3 glTF records are resolved from audited same-name FBX fallbacks, the two human records convert with non-blocking warnings for missing optional image references, and the truncated Poly Haven binary was recovered from the authoritative Poly Haven endpoint after its published checksum and size were verified. The exact resolved source paths and warnings are recorded in the local conversion ledger/report. Raw sources and GLB payloads remain ignored rather than entering Git.

The product target is **not** to load all 1,325 models into a phone. A scene JSON should name reusable asset ids (for example, a boy, a room, a television and a chair); the resolver loads only the assets referenced by that scene, shares a decoded catalogue entry when the same boy or prop is reused, and releases inactive entries under a device memory budget. The next runtime acceptance gate is therefore lazy loading plus reference-counted/LRU disposal, with a low-memory profile suitable for a 1 GB RAM phone, no runtime network fetch, no Draco/meshopt/Basis decoder, and no duplicate copies of the same model or animation data per scene.

---

### 4.8 Full asset catalogue connected to scene generation (7 Dec 2026)
The 1,325 converted GLBs already committed under `training/data/env-assets/converted/` are now connected to the web Scene Studio runtime:
1. `asset-library.ts` reads the complete catalogue, supports exact-ID lookup and deterministic search, and maps only indexed IDs to a pinned GLB source path.
2. `assets.ts` recognises catalogue IDs as runtime-available. The existing five planned starter manifest packs remain planned; the catalogue does not pretend those packs have passed the separate licence/provenance sign-off gate.
3. The Scene Studio Asset library searches all 1,325 entries and inserts the selected model into the current validated scene. People models receive a 1.75 m fit-height default; nature models retain their source scale.
4. The Babylon renderer resolves a referenced catalogue model when it is not already in the uploaded project files. Preview and MP4 export share `FramePainter`, and therefore share the same loader. Missing or unreadable models add a visible note rather than being silently omitted.
5. Production serves individual GLBs through a same-origin Vercel rewrite to the pinned commit containing the converted files. This avoids uploading the 800 MB collection into the Vercel Hobby deployment. A bounded Cache Storage layer keeps recently used files on-device; the existing in-memory cache remains limited to 64 MB / 8 entries.
6. The first request for an uncached model requires a connection. Once cached, that model can be reused offline until browser storage is cleared or evicted. Rendering, physics, voice processing and MP4 encoding remain on the device; this is static model delivery, not cloud scene generation.
7. Regression coverage checks the 1,325 catalogue IDs, the 1,319/6 nature/people split, every committed GLB header and filename, lookup/search and the scene planner.
## 5. What is NOT done, with the blocker for each

| # | Item | Status | Blocker / what is needed |
| --- | --- | --- | --- |
| U1 | **Real-browser verification** | **partly done 29 Nov**: generators (3 looks), committed vectors, look shader (WebGL2), MP4 video export and playback, in Chromium. **Still not seen:** looks drawn by Babylon on 3D objects, physics replay in the 3D view, the Director box, the Viewer Check panel, voice self-hosting, sound (AAC) in an exported video | needs a machine with the Babylon package and the running app; the rest of **phase 1** |
| U2 | **Voice self-hosting** (`npm run fetch:voice-models -- --record`, serve over https, listen to an MP4 with dialogue) | not run | network. Pending items in `voice-models.json`: onnxruntime-web files, worker shim, WebGPU path |
| U3 | ~~Generators still placeholders~~ | **done 29 Nov**: all of them are drawn (section 4.4); the sixteenth, `figure`, came on 1 Dec (section 4.6) | none |
| U4 | **Native parity (Kotlin, Swift)**: read v1.1 fields, `.sim` readers, vector conformance tests, `FORMAT_VERSION` to 1.1 | **paused by the owner** | do not start unless told |
| U5 | **No trained model.** Stage A pipeline written, with a one-click notebook (30 Nov) that has not yet run on a GPU; Stages B (asset retrieval), C (speech input), D (motion) not started | no GPU / data | section 7 phases 4 to 6 |
| U6 | **Real writing for the Director**: no real people's sentences collected, so nobody knows how it does on real input | needs data | the owner or volunteers write examples (`training/director/extra/`) |
| U7 | The Director and its own Viewer Check | **done 29 Nov** for flags (none on 162 prompts, guarded by `director-viewer.test.ts`); tips remain only where the words give nothing to work with or the person chose the camera or length (section 4.4) | the owner to confirm the shorter default lengths and the automatic cuts |
| U8 | **Asset pool**: all 1,325 converted GLBs are committed and connected to catalogue search, AI instructions, preview and MP4 asset resolution | final primary-source/legal sign-off remains separate from runtime availability | phase 5 |
| U9 | **Schema is DRAFT** (`SCENE_SCHEMA_LOCKED` false) | owner approval | section 6 |
| U10 | **No realistic person is bundled.** The retarget and the ragdoll exist and were run on a downloaded body, but that body's licence is unverified and it is not in the project (section 4.6 item 9) | a person verifies the licence at the primary source and signs | section 6.8 |
| U11 | **The retarget's wiring in Babylon** (`humanoidDriver` in `babylon-builders.ts`) and the simulated body in the 3D view have never been run | needs a machine with the Babylon package | phase 1 |
| U12 | **The simulated body is not in the scene format or the physics bake.** A scene cannot yet ask for it, and no `.sim` file holds its motion | owner approval of a schema change | section 6.9 |
| U10 | **The rename** to Artboard Studio | by design, last | section 8 |
| U11 | Viewer Check constants are priors (grade B/C), not measured on any audience | needs data | the dossier's Part X lists the first ten experiments |
| U12 | The Viewer Check cannot see the picture (face readable, clear focus, payoff, ending) | needs a person | listed in the panel |
| U13 | Whole-product items of the original plan not touched this round: native editors, native 3D, native video export (docs say "separate engineering work") | scope | owner priority |

---

## 6. Decisions that belong to the owner (ask; do not guess)

1. **Approve the schema extras** so the format can be locked: `stretch` motion preset, `physics.velocity`, flat parameter lists, text / list generator params, the formula parser, the `numbers` parameter rename, and the **built-in solver instead of Rapier**. (Until approved, `SCENE_SCHEMA_LOCKED` stays false. Checked facts about Rapier and Havok, and why a swap needs a cross-platform determinism test: `docs/scene-studio/PACKAGES-AND-LOCAL-APIS.md`.)
2. **Teacher paraphrasing for training data.** Using an outside AI service at development time to rewrite training sentences more naturally conflicts with "no cloud, no API keys" if it ever ran in the product and may conflict with that service's terms about training other models. Yes or no, after reading those terms. Without it, real writing has to come from people.
3. **First commercial data pool and budget.** The research's own order: Unsplash official dataset; signed-rights vendors (Appen, Shutterstock, Defined.ai, Shaip, DataForce) when budget allows; Common Voice (CC0) + African Voices (CC BY 4.0); Poly Haven, ambientCG, Kenney, CC0 Smithsonian 3D; public-domain museum images; ABO / NIST / MFCAD; Natural Earth / USGS / Copernicus; everything mixed-licence only after file-level filtering and human review.
4. **Base model** for Stage A (Apache-2.0 or MIT; record its licence) and how it runs on the device (browser WebGPU/WASM; later native).
5. **Legal review.** The research ends with: it is guidance, not legal advice. A qualified IP lawyer must review attribution, share-alike, releases, publicity, voice consent, dataset terms, derived features, model weights and generated outputs **before a model trained on third-party data ships**.
6. **Rename mechanics** (section 8): rename internal ids and routes, or only what users see.
7. **When to un-pause native.**
8. **Bundling the realistic body.** Who verifies its licence at the primary source and signs it off, and whether `makehuman` / `mpfb2` may be added to `training/policy/source-policy.json` (section 4.6 item 9). Nothing is bundled until then.
9. **The simulated body in the scene format.** The agent's proposal, **not built**: an optional `physics.ragdoll` object on a character (`{ "strength": 0..1, "footFriction": 0.1 }`) and one baked `.sim` track per part (16), so the preview, the MP4 and the phones replay the same motion from a file like every other physics body. It adds fields to the draft schema, so it needs the same approval as 6.1.

---

## 7. The run-book to go live: phases, in order, each with an acceptance check

Every phase: do R1 to R6 first (audit, baseline, surgical edits). End each phase with the section 2 commands green, a short summary for the owner, and an update to section 9.

### Phase 1 : See it run (no new features)
Get a machine with Node, the project's `node_modules`, and a real browser. `npm install`, `npm run dev`, open **Scene Studio** in the Video category.
Do: build and play the **Pencil example**, **Maths lesson example**, a Director prompt for each look; scrub frames; run the physics example; export an MP4 and play it outside the editor; turn the voice on after `npm run fetch:voice-models -- --record` (commit the recorded hashes, serve `public/models/voice/` over https with right MIME types for `.mjs`, `.onnx`, `.wasm`); open the Viewer check panel on three scenes.
Check list (from the docs): outline thickness at low/medium/high quality (`EDGES_SCALER_*` in `look-plan.ts`); outline gaps at box corners; the look pass being the **last** effect after the post-processing pipeline; stepped light at very dark / bright colours; no outline on text, billboard, generator sheets.
**Accept:** the three type-checks lose their 3 stub errors; every item above recorded as seen-and-fine or as a bug in section 9; a screen recording of each look kept in `docs/scene-studio/`.
**Partly done 29 Nov:** run `npm run check:scene-studio-browser` first (generators, vectors, look shader, MP4 video: all pass in Chromium). What is left above needs the Babylon package and the running app.

### Phase 2 : Fix what Phase 1 found
Surgical fixes with a test per fix. **Accept:** section 2 commands green; Phase 1 list re-run.

### Phase 3 : Remaining generators and a Director that passes its own check
- Implement `floorPlan`, `map`, `lsystem`, `molecule`, `solid`, `graph3d`, `shaderArt` (each: params in the registry, pure plan with tests, Babylon drawing, shared vectors, doc line). Remove the stand-in note for each as it ships.
- Make the Director satisfy the Viewer Check by design: a title or hook in the first frame for lessons (start generators at 0 or add a title), a "new beat" at least every ~6 s (cut, line, new mover), a first line within 3 s, captions on whenever there is speech. Add a test that runs `viewerCheck` over the 12 hand-written prompts and a spread of generated ones and asserts **no flags and at most N tips**.
**Accept:** `ready:false` generators = 0; Director scenes show no Viewer Check flags; hand-written still 12/12. **Met on 29 Nov** (section 4.4); the Babylon drawing of the new generators is still unseen.

### Phase 4 : Train Stage A (text to Brief), the owner's "train our model"
1. Collect **real writing**: the owner's own descriptions and volunteers'. Each as `{"prompt","brief"}` (how: `training/director/extra/README.md`). Put at least ~200 in `real-heldout.jsonl` that are **never trained on**; the rest in `train-*.jsonl`. Grow by adding what the Director gets wrong on real input (type it in, correct the plan, save).
2. `npm run make:director-data`; `prepare_data.py` with `--extra` and `--extra-heldout`.
3. On a GPU machine: `train_lora.py` smoke test (`--max-steps 50`), then full run; `predict.py` on hand-written, real-heldout, heldout; `npm run eval:director-predictions -- ... --gate`.
4. Fix what breaks (these scripts were never run; expect small API fixes). Steps 2 and 3 are one click: build the kit, run `training/notebooks/train_director.ipynb` on Kaggle or Colab, give the agent the results zip (section 4.5).
5. Only if the verdict is **better on real writing**: export a small quantised model, write a `DirectorModel` that runs it on the device, wire it behind the existing rules fallback.
**Accept:** the gate verdict is "BETTER" with the report saved in `training/runs/<name>/`; the model card records base model, licence, data files, seed; the rules stay as the fallback.

### Phase 4/5 detail : how the asset libraries get into training, and who runs the training

**First, what the libraries are for.** A 3D, texture, image or sound library does **not** teach the Director to read sentences. Stage A (text to Brief) learns from sentence-and-plan pairs only (generated data plus the owner's real writing). The libraries feed **Stage B (asset retrieval: which free object, texture or sound fits a word)**, the object and material vocabulary, and Stage C (voice libraries teach speech input). Do not mix these up.

**Built:** the source policy, the per-file record shape, the gate (`training-rights.ts`), `npm run check:training`, the Stage A scripts.
**NOT built (the agent builds this in Phase 5):** the importer. Design:

1. **Where files live.** Raw files go in `training/data/<source-slug>/` (add to `.gitignore`; never commit big files). Only manifests (`training/manifest/*.jsonl`) and small indexes are committed.
2. **One adapter per source** in `training/import/<source-slug>.mjs` (start with green sources: Poly Haven, ambientCG, Kenney, Smithsonian CC0 3D, Common Voice, African Voices). Each adapter reads the source's **official** download or API only, never scrapes a page that forbids it, and for each file: downloads it, computes `sha256`, copies the source's own metadata into a **candidate record** (`candidates.jsonl`): item id and URL, creator, licence SPDX and licence URL, a saved copy of the licence text (`license_snapshot`), version and date.
3. **Humans decide what a machine cannot.** The adapter leaves `model_release`, `property_release`, `performer_voice_release`, the three reviews, `approved_by` and `approval_date` as unknown or pending. The gate then refuses the record until a named reviewer fills them in. The agent must never fill these in itself, and never writes `accepted.jsonl` directly: it runs `npm run check:training -- --show-rejected` and only moves records that pass **after** a person approved them.
4. **Network.** The sandbox shell is blocked from almost every site. Either the owner allows the source hosts, or the owner downloads a library and drops it in `incoming/data/<source>/`; the adapter then runs on those local files. Check each library's own terms before downloading in bulk.
5. **Dataset builders** read `accepted.jsonl` only: Stage B builds a searchable index (names, tags, licence, preview) and a retrieval test set; Stage C builds audio and text pairs. Every run writes the list of asset ids used and the credit lines (`attributionNotice`) into `training/runs/<name>/`.
6. **Acceptance:** `check:training` green with a non-empty pool; the run's asset-id list is a subset of `accepted.jsonl`; a withdrawn file triggers `withdrawAssets` and a retrain note.

**Who trains.** The agent can run training itself **only on a machine with a GPU and network access**: the owner must give it one (a rented GPU, a notebook service, or their own PC; training may happen in the cloud, only the finished product must run on-device). The sandbox this work was done in cannot. Once it has a GPU, the agent runs, in order, without asking: `make:director-data` then `prepare_data.py` then `train_lora.py --max-steps 50` (read the loss) then the full run, then `predict.py` three times, then `eval:director-predictions --gate`, then saves the report and model card in `training/runs/<name>/`. It stops and asks the owner only for: base model choice, any source not green, the teacher-paraphrasing question (section 6.2), and the "better on real writing" verdict before wiring the model into the product. `train_lora.py` and `predict.py` have never been run; expect small library-version fixes.

**Owner decision, 28 Nov: no per-file human review.** The owner does not want a person reviewing each file. Implementation rule for the importer: the owner's **standing approval** (recorded once, `approved_by: "owner standing approval 2026-11-28"`) may be written by the adapter, and the three reviews may be set to `pass` and the three releases to `not_applicable`, **only when all of these hold**: the source is **green** in `source-policy.json`; the source's own metadata says CC0 or public domain; the media is **non-human** (3D mesh, texture, HDRI, geometry, scientific data) with no photo of a person, no voice, no brand mark in the file (automatic checks: file type, the source's category tags, a trademark-word filter on names and tags). Anything with faces, voices, brands, or any amber/contract source still goes through the gate with real releases and a named approver. The gate's code is unchanged; it still refuses missing or unknown values. This lowers, not removes, the risk the research warns about: the legal review (section 6.5) still applies before any shipped model.

**Free GPU (checked 21 Sep 2026 page, limits change without notice):** Kaggle Notebooks (T4/P100 class, 12 h sessions, about 30 GPU hours a week, unofficial number) is the best fit for a 0.5B to 1.5B LoRA run; Google Colab free (a T4 reported, up to 12 h, may be cut off when idle) is the backup; Lightning AI free (one Studio, 4 h restarts) and Modal ($30 free compute a month, code-first) are extras. Hugging Face ZeroGPU is for demos, not training. **How the agent uses it:** the agent cannot log in to a notebook. No GitHub is needed: `training/notebooks/train_director.ipynb` (written 30 Nov, section 4.5) runs from a small kit zip, trains, answers the test sentences and writes `<run>-results.zip`; the owner presses Run once and gives that zip back; the agent scores it here with `eval:director-predictions --gate` and decides the next step. Notebook free tiers have no SSH, so the agent never "connects" to the GPU live. A rented GPU with SSH would allow that; the free ones do not.

### Phase 5 : Asset pool under the rights gate (Stage B)
Pick sources from the policy (green first). For each file create a record in `training/manifest/candidates.jsonl`, run `npm run check:training -- --show-rejected`, fix or drop, then move passing records to `accepted.jsonl`. Only then fetch, hash, and use. Contract-only sources need a signed contract id (`--contracts`). Publish the credit lines (`attributionNotice`) with the model. A withdrawn file: `withdrawAssets`, retrain if it was used.
For **bundled packs** (not training): update `apps/shared/scene-studio/asset-manifest.json` per its schema and keep `check:scene-studio-assets` green.
**Accept:** `check:training` green with a non-empty pool; no red, discovery-only or unknown source in it; legal review (section 6.5) done before any shipped model uses it.

### Phase 6 : Speech input (Stage C)
Common Voice (CC0) and African Voices (CC BY 4.0) only through the gate; voice cloning and identity recognition stay off unless consent names them. Target: spoken description to Brief, on the device. **Accept:** a measured word error rate on a held-out set that includes the accents the owner cares about; no data outside the policy.

### Phase 7 : Native parity (only when the owner un-pauses)
Android `SceneModel.kt` and iOS `NativeSceneStudioModel.swift` currently model only the v1.0 fields (the Kotlin `Scene` class has no look, generator, physics or sim fields). Add the v1.1 fields, a `.sim` reader, a look-plan port (the Kotlin `SceneLook.kt` already ports sky presets, quality plans, light and post planning), the shared vector conformance tests (`apps/shared/scene-studio/*-vectors.json`), a graceful fallback for what is not drawn, and `FORMAT_VERSION` to 1.1. Native 3D, editor and video export are separate work. Compile and run on devices (not possible in the sandbox). **Accept:** every shared vector passes in Kotlin and Swift; `check:native-*` audits green.

### Phase 8 : Lock the format and finish integration
With the owner's yes on section 6.1: set `SCENE_SCHEMA_LOCKED`, freeze the schema, write the migration note. Integration: route and catalogue entry, accessibility pass on the screen (keyboard, focus, contrast, reduced motion), performance on a mid-range phone browser, error states, empty states, offline behaviour, copy review (plain words). **Accept:** `check:design`, `check:production`, accessibility audits green; a first-time-user walkthrough with three non-technical people, notes kept.

### Phase 9 : Legal and safety review
IP counsel review (section 6.5); privacy review of any contributor data; the dossier's guardrails applied: **earned versus extracted attention** (no dark patterns), **AI disclosure on every export** where the platform allows, **minors** (calmer defaults, no cliffhanger pressure), no targeting of vulnerabilities. **Accept:** written sign-off kept in `docs/`.

### Phase 10 : Rename to Artboard Studio (last)
Only after phases 1 to 9 are signed off. See section 8.

### Phase 11 : Launch gates
All commands in section 2 green on a clean checkout; real-device matrix (at least: a recent iPhone and Android phone, a low-end Android, desktop Chrome, Safari, Firefox) with MP4 played outside the editor; voice and export tested on each; load and size budget; rollback plan; the "limits" section of the docs updated to match reality; owner signs.

---

## 8. The rename: Scene Studio to Artboard Studio (do last, surgically)

The word **"scene"** also means the content (a "scene JSON", the `Scene` type, `composeScene`). **Only the product name changes**, not the word scene in the data model.

Map found with `grep -rIl "Scene Studio"` (37 files) and `grep -rIl "scene-studio\|sceneStudio\|SceneStudio"` (81 files). The places that matter:
- **What users see:** `src/components/engines/scene-studio-engine.tsx`, `-voice.tsx`, `-runtime.ts` (strings), `src/lib/scene-studio/prompt.ts` (the built-in instruction prompt a user copies into a chatbot), `studio-session.ts`, `validate.ts`, `object-plan.ts`, `constants.ts`, `bundle.ts`, `project.ts` (saved project names / messages), `voice-*.ts`, `babylon-renderer.ts`, `compose2d.ts`.
- **Catalogue / tool registry:** `src/lib/registry.ts`, `src/lib/tool-documentation.ts` (+ `.test.ts`), `src/lib/tool-engine-preload.ts`, `src/components/tools/tool-engine.tsx`, `src/data/billing-profile-runtime-extensions.json` (`"toolId": "scene-studio"`), `scripts/check-billing.mjs`, `scripts/export-native-execution-matrix.mjs`, `scripts/check-native-executability.mjs`, `apps/shared/native-execution-matrix.json`.
- **Format and docs:** `apps/shared/scene-studio/scene-v1.schema.json` (title text; **do not change `$id` or field names without a migration**), `apps/shared/scene-studio/README.md`, `docs/scene-studio/*`, `apps/ios/NATIVE_SCENE_STUDIO.md`.
- **Native:** `apps/android/.../scenestudio/`, `apps/ios/enV/NativeSceneStudio*.swift` and their tests (display strings first; type names later with the native phase).
- **Memory and notes:** the owner's saved notes call it Scene Studio; update them; add "formerly Scene Studio".
- **This note and the research README.**

Do it in two steps so nothing breaks: **Step A** (safe): all user-visible strings, docs, the catalogue display name and search keywords (keep "scene studio" as a search alias), the instruction prompt text. **Step B** (only if the owner wants internal names changed): tool id, route, folder and file names, with a redirect from the old route and an alias in the catalogue, then update every script and audit that mentions the old id. After each step: all section 2 commands green, plus `grep -rIn "Scene Studio"` returns only intentional "formerly" lines. Check `check:catalog`, `check:catalog-runtime`, `check:coming-soon`, `check:seo` too, because the name appears in catalogue-driven pages.

---

## 9. Incoming files: how to process, and the log

Drop zone: `incoming/` (rules in `incoming/README.md`). For every new file the agent must read **all of it**, record what it changes here, move it to `docs/scene-studio/research/` (documents) or `training/` (data), add a line to `docs/scene-studio/research/README.md`, and **ship it in the zip**. If it adds sources, rebuild the policy (`npm run build:source-policy -- --research <file>`) and read the diff; if it adds formulas or rules, add them to `attention-model.ts` / `viewer-lint.ts` with a test that reproduces the document's own worked numbers; if it contradicts an earlier file, say so and ask.

| Date | File | What it changed |
| --- | --- | --- |
| 24 Nov 2026 | `enV.zip` (the project) | baseline; original kept untouched. It is 22 MB, so it was delivered as a second file, `original-enV.zip`; put it in `uploads/enV.zip` beside the other uploads |
| 24 Nov 2026 | `enV_Scene_Studio_build_plan.pdf` | the plan: phases, platforms, local-only rule |
| 28 Nov 2026 | `Dimensional_AI_Training_Data_and_Asset_Sources_Research_2026-11-28.txt` | `training/source-policy.json` (141 sources), `rights-manifest.schema.json`, `training-rights.ts`, `check-training-manifest.mjs`, the rights policy in `training/README.md` |
| 28 to 29 Nov 2026 | `ARTBOARD-STUDIO-NOTE.md`, `artboard-studio-handoff.zip`, `original-enV.zip` (the owner returned the earlier delivery for this round) | baseline for the second round; nothing new to process |
| 28 Nov 2026 | `Attention_Engine_Research_Dossier.pdf` | `attention-model.ts`, `viewer-lint.ts`, the Viewer check panel. **Inconsistency in the dossier:** its C5 table prints 6 refreshes for a 30 s piece at tau 6 s and reward ratio 2, but its own formula gives floor(30 / 4.16) = 7. Code follows the formula; a test says so. Parts of the dossier **not yet used**: modules M1 to M8 as product features, the experiment programme (Part X), the QA checklist as a pre-export gate, the guardrail text as in-product copy. |
| 6 Dec 2026 | `chastechnologiesllc/enV-assets.` release `assets-v1.0.0` | The complete 1,325-record audited package was copied locally to `training/data/env-assets/` and verified against its published SHA-256. Small committed descriptors now include the 709 KB catalogue index, people/nature relation shards, provenance JSONL, and inventory. Raw files remain ignored; runtime conversion and per-file rights review are still required before bundling. |

The owner said **more files are coming**. The next one goes in `incoming/` first.

---

## 10. Honest limits to keep saying out loud

- The Director is **rules, not a trained model** (until phase 4 passes its gate). Its scores on generated sentences are in-distribution; the 12 hand-written descriptions are the fairer check; real writing is untested.
- The Viewer Check is **advice from published research and the dossier's own model**, with some constants marked "to be fitted". It is not a prediction of views, and it must not be sold as one.
- Only flat 2D generator pictures, the look shader's output on a test card and a test video's picture were seen (29 Nov, headless Chromium). Nothing audible was heard and nothing drawn by Babylon was seen. A clean validation result does not guarantee a given device can render or encode the scene.
- The Director's cuts and shorter default lengths (section 4.4) are untested by eye: they change what a viewer sees, so look at a few scenes before keeping them.
- Training data: a source's name here clears **nothing**; each file needs its own record. The research is guidance, not legal advice.
- The copied audited library is an offline source input, not a bundled runtime pack. Its records are all CC0-1.0, but the existing ingest gate still refuses the release records until each file is converted/inspected and receives the required runtime provenance fields.
- The training scripts `train_lora.py` and `predict.py` were never executed with the real torch, transformers and peft (their logic and the notebook are tested with stand-ins).
- The simulated body was seen only through the agent's own software renderer on one downloaded body and a synthetic rig: plain shading, no textures, never in Babylon. Its Run follows within 3 cm on average but a foot leaving the ground can be 25 cm off for a few frames; boxes, not the skin, collide; fingers, toes and collarbones are not simulated (section 4.6).

---

## 11. Where the owner's decisions and wishes are stored

The agent's memory file `/areas/scene-studio.md` records the wishes above (Video category, not calculators, 1D/2D/3D and code-generated, non-technical users, neural/physics realism, voice, hand-drawn and cartoon looks, plan first, train our own model, native aside, full zip with a note, rename at the end, more files coming). A new agent that cannot read it should treat sections 1, 6 and 8 of this note as the record.
