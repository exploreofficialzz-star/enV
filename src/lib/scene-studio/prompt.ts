import { bundledAssets } from "./assets.ts";
import { SCENE_STUDIO_ASSET_COUNT, searchSceneStudioAssets, sceneStudioAssetLabel } from "./asset-catalog.ts";
import type { AssetManifest } from "./assets.ts";
import { CAMERA_PROPERTIES, CAPTION_PLACEMENTS, CAPTION_STYLES, EASINGS, ENVIRONMENT_PRESETS, FONTS, LAYER_PROPERTIES, LAYER_TYPES, LIMITS, LOOK_DIMENSIONS, LOOK_LINE_WEIGHT, LOOK_PRESET_DEFAULTS, LOOK_PRESETS, MOTION_PRESETS, OBJECT_PROPERTIES, PAPER_PRESETS, PHYSICS_BODIES, ROTATION_ORDERS, SCENE_FORMAT_VERSION, TONE_MAPPINGS } from "./constants.ts";
import type { LookPresetName } from "./constants.ts";
import { MATERIAL_NAMES } from "./physics-materials.ts";
import { PHYSICS_TYPES } from "./physics-shapes.ts";
import { BUILDERS, GENERATORS } from "./registry.ts";
import type { ParamSpec } from "./registry.ts";
import type { SceneIssue } from "./types.ts";

/** Small examples shown to the chatbot. A test checks that each one passes the validator. */
export const EXAMPLE_3D = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1080, height: 1920, fps: 30, duration: 8 },
  look: { preset: "realistic", dimension: "3d" },
  camera: { position: [0, 2, 8], lookAt: [0, 1, 0], fov: 45 },
  environment: { preset: "sunset", intensity: 1 },
  post: { bloom: 0.3, vignette: 0.25 },
  objects: [
    { id: "ground", type: "plane", color: "#6b8f5a", size: [40, 40, 1], rotation: [-90, 0, 0] },
    { id: "hero", type: "character", style: "simple", color: "#f4b942", position: [-3, 0, 0], clip: "Walk" },
    { id: "tree1", type: "tree", position: [4, 0, -3], params: { variant: "oak", height: 6 } },
  ],
  animations: [{ target: "hero", property: "position", easing: "linear", keyframes: [{ time: 0, value: [-3, 0, 0] }, { time: 6, value: [3, 0, 0] }] }],
  dialogue: [{ speaker: "hero", text: "What a beautiful evening.", start: 1 }],
  captions: { style: "pop", placement: "bottomCenter" },
  export: { format: "mp4", quality: "high" },
} as const;

export const EXAMPLE_2D = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1080, height: 1920, fps: 30, duration: 5, background: "#101a3a" },
  look: { preset: "flat", dimension: "2d" },
  layers: [
    { id: "title", type: "text", text: "Grand Opening", position: [540, 960], font: "display", fontSize: 120, color: "#ffffff", strokeColor: "#d90429", strokeWidth: 8 },
  ],
  animations: [{ target: "title", property: "opacity", easing: "easeOut", keyframes: [{ time: 0, value: 0 }, { time: 1, value: 1 }] }],
  captions: { enabled: false },
} as const;

/** A 1D mathematical scene: line-only axes, a function trace and a number line. */
export const EXAMPLE_1D = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1920, height: 1080, fps: 30, duration: 6, background: "#ffffff" },
  look: { preset: "ink", dimension: "1d", paper: "white" },
  camera: { type: "orthographic", position: [0, 0, 10], lookAt: [0, 0, 0], fov: 40 },
  objects: [
    { id: "axis", type: "generator", generator: "axis", position: [0, 0, 0], size: [15, 7, 1], params: { xMin: -5, xMax: 5, yMin: -1, yMax: 1, xStep: 1, yStep: 1, grid: false } },
    { id: "number-line", type: "generator", generator: "numberLine", position: [0, -2.5, 0], size: [15, 1.4, 1], params: { from: -5, to: 5, marks: [-2, 0, 3], numbers: true } },
  ],
  captions: { enabled: false },
} as const;

/** A hand-drawn pencil animation: a ball that bounces across a sheet of paper. */
export const EXAMPLE_PENCIL = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1920, height: 1080, fps: 24, duration: 4 },
  look: { preset: "pencil", dimension: "2d" },
  camera: { position: [0, 1.5, 7], lookAt: [0, 1, 0], fov: 40 },
  objects: [
    { id: "ground", type: "plane", color: "#d8d8d4", size: [30, 30, 1], rotation: [-90, 0, 0] },
    { id: "ball", type: "sphere", color: "#e4572e", size: [1, 1, 1], position: [-3, 0.5, 0], motion: "bounce" },
  ],
  animations: [{ target: "ball", property: "position", easing: "linear", keyframes: [{ time: 0, value: [-3, 0.5, 0] }, { time: 4, value: [3, 0.5, 0] }] }],
  captions: { enabled: false },
} as const;

/** A short maths lesson drawn with generators in the flat look: a title, a graph that draws itself, a name tag. Offered as a ready-made example in the screen, not in the chatbot text. */
export const EXAMPLE_LESSON = {
  version: SCENE_FORMAT_VERSION,
  settings: { width: 1280, height: 720, fps: 30, duration: 8, background: "#ffffff" },
  look: { preset: "flat", dimension: "2d" },
  camera: { type: "orthographic", position: [0, 0, 10], lookAt: [0, 0, 0] },
  objects: [
    { id: "heading", type: "generator", generator: "title", position: [0, 3.45, 0], size: [14, 1.5, 1], params: { text: "Squaring a number", draw: 1 } },
    { id: "plot", type: "generator", generator: "graph", position: [0, -0.35, 0], size: [10.5, 5.6, 1], params: { expression: "x^2 - 3", xMin: -4, xMax: 4, yMin: -4, yMax: 10, yStep: 2, start: 1, draw: 3 } },
    { id: "who", type: "generator", generator: "lowerThird", position: [0, 0, 0.1], size: [16.6, 9.33, 1], params: { name: "Ms Okafor", subtitle: "Maths teacher", start: 4.5, draw: 0.6 } },
  ],
  dialogue: [{ speaker: "teacher", text: "Square a number and the answer is never below zero, then take three away.", start: 0.8 }],
  captions: { style: "classic", placement: "bottomCenter" },
} as const;

const LOOK_WORDS: Record<LookPresetName, string> = {
  realistic: "natural materials, believable lighting and solid depth; a photographic or cinematic art treatment",
  cartoon: "expressive shapes, bold outlines, simplified colours and stepped toon shading",
  pencil: "graphite or coloured-pencil marks, paper texture, soft hatching and controlled hand-drawn wobble",
  ink: "strong black-ink contours, crisp silhouettes, deliberate cross-hatching and comic/woodcut contrast",
  flat: "clean vector-like colour areas, simplified shapes and minimal shading",
  line: "unfilled contour and technical linework, with no interior colour fills",
};

const DIMENSION_GUIDE: Record<(typeof LOOK_DIMENSIONS)[number], string> = {
  "1d": "a line-based visual: number lines, axes, curves, traces and outline-only forms; no filled surfaces or perspective depth",
  "2d": "a flat picture plane: layers and filled shapes viewed orthographically, with no perspective convergence",
  "3d": "a spatial world: objects with width, height and depth, perspective camera, real geometry, lighting and spatial staging",
};

const MOTION_WORDS: Record<(typeof MOTION_PRESETS)[number], string> = {
  bounce: "hops up and down and squashes a little when it lands (a ball, a jumping character)",
  squash: "squashes when it hits something and springs back (use it on things that fall or collide)",
  stretch: "stretches in the direction it is moving when it moves fast (a dash, a fall)",
  anticipate: "winds back and crouches a moment before it starts to move, then launches",
};

const fmtParam = (p: ParamSpec): string => {
  switch (p.kind) {
    case "number":
      return `${p.name} (${p.min} to ${p.max}, default ${p.default}): ${p.description}`;
    case "choice":
      return `${p.name} (${p.choices.join(" | ")}, default ${p.default}): ${p.description}`;
    case "boolean":
      return `${p.name} (true or false, default ${p.default}): ${p.description}`;
    case "text":
      return `${p.name} (text up to ${p.maxLength} characters, default ${JSON.stringify(p.default)}): ${p.description}`;
    case "list":
      return `${p.name} (a list of up to ${p.maxItems} ${p.item === "number" ? "numbers" : "words or numbers"}, default ${JSON.stringify(p.default)}): ${p.description}`;
    default:
      return `${p.name} (hex colour, default ${p.default}): ${p.description}`;
  }
};

const list = (xs: readonly string[]) => xs.map((x) => `"${x}"`).join(", ");

export interface InstructionOptions {
  manifest?: AssetManifest;
  /** Names of files the user has uploaded to this project, so the chatbot can use them. */
  uploads?: readonly string[];
  /** Scene description words used to select matching models from the on-demand catalogue. */
  assetQuery?: string;
}

/**
 * The "Copy AI instructions" text. Everything that can change (types, limits, options) is read from the
 * same constants the validator uses, so the instructions cannot drift from what the app accepts.
 */
export function buildAiInstructions(options: InstructionOptions = {}): string {
  const models = options.manifest ? bundledAssets(options.manifest, "model") : [];
  const catalogueModels = searchSceneStudioAssets(options.assetQuery?.trim() || "human tree animal", 36);
  const hdris = options.manifest ? bundledAssets(options.manifest, "hdri") : [];
  const audio = options.manifest ? bundledAssets(options.manifest, "audio") : [];
  const names = (xs: { id: string; clips?: string[] }[]) => (xs.length ? xs.map((a) => (a.clips?.length ? `${a.id} (clips: ${a.clips.join(", ")})` : a.id)).join("\n  ") : "none are bundled yet");
  const out: string[] = [];
  out.push(`You are a scene director for Scene Studio. The person talking to you is not technical. Turn what they describe into ONE JSON scene that Scene Studio will play and turn into a video.

HOW TO ANSWER
- Reply with a single JSON object in one code block, then one short plain sentence about what you made. Nothing else.
- JSON only inside the block: double quotes on every key, no comments, no trailing commas.
- Never ask technical questions. If something is unclear, choose something sensible and mention it in your sentence.
- Never use web addresses. Only use asset names listed below, or names of files the person uploaded.
- Stay inside the limits: at most ${LIMITS.maxObjects} objects, ${LIMITS.maxLayers} layers, ${LIMITS.maxShots} shots, ${LIMITS.maxDialogueLines} dialogue lines, ${LIMITS.maxDurationSeconds} seconds, ${LIMITS.maxFps} fps, ${LIMITS.maxKeyframesPerTrack} keyframes per animation, text up to ${LIMITS.maxTextLength} characters.
- Every field except "version" is optional and has a default, so leave out what you do not need.

THREE INDEPENDENT SPATIAL MODES
The "dimension" chooses the structure of the scene. The "look.preset" independently chooses its artistic treatment. Never infer one from the other when the person has specified both.
- 1D: ${DIMENSION_GUIDE["1d"]}. Use line-compatible generators such as "numberLine", "axis" and "graph"; fills are suppressed even when the chosen art look is pencil, ink, cartoon or realistic.
- 2D: ${DIMENSION_GUIDE["2d"]}. Use 2D "layers" for text, shapes and images, and 2D generators for charts and diagrams.
- 3D: ${DIMENSION_GUIDE["3d"]}. Use "objects", catalogue GLBs, materials, physics, lights and a perspective "camera".
- A 3D scene may also use front-plane 2D "layers" for titles, subtitles, labels and lower-thirds. Keep those as screen-space overlays, not panels placed behind the actors.
- Audio, dialogue and captions can accompany all three dimensions.
- "line art", "line drawing" and "wireframe" are artistic looks, not automatic requests for a 1D scene. "Pencil" and "ink" are artistic looks too, not dimension choices.

TOP-LEVEL FIELDS
"version": "${SCENE_FORMAT_VERSION}" (required)
"settings": { "width": 1080, "height": 1920, "fps": 30, "duration": 8, "background": "#101826", "seed": 1 }  (vertical 9:16 by default; use 1920 x 1080 for landscape)
"camera": { "type": "perspective" | "orthographic", "position": [0, 2, 8], "lookAt": [0, 1, 0], "fov": 45, "shake": { "amount": 0 to 1, "speed": 0.1 to 20 } }  (shake gives a handheld feel)
"shots": [ { "id": "wide", "start": 0, ...same fields as camera } ]  (from "start" seconds a shot replaces the camera: a hard cut. Use shots for film-style editing.)
"lights": [ { "type": ${list(["sun", "ambient", "point"])}, "intensity": 1, "color": "#ffffff", "position": [0, 5, 0], "direction": [-0.4, -1, -0.3] } ]
"environment": { "preset": ${list(ENVIRONMENT_PRESETS)}, "intensity": 1, "skybox": false, "fog": { "color": "#8a9bb0", "density": 0 to 1 } }
"post": { "bloom": 0 to 3, "bloomThreshold": 0 to 1, "vignette": 0 to 1, "grain": 0 to 1, "depthOfField": 0 to 1, "focusDistance": metres, "toneMapping": ${list(TONE_MAPPINGS)}, "exposure": 0.1 to 4, "contrast": 0.5 to 2, "saturation": 0 to 2 }
"objects": [ ... ]   "layers": [ ... ]   "audio": [ ... ]   "animations": [ ... ]
"dialogue": [ { "speaker": "hero", "text": "Hello", "start": 1 } ]   "voices": { "hero": { "voice": "default", "speed": 1 } }
- In the "voices" map, use one entry for each exact dialogue speaker name. The "voice" may be "female", "male", "british female", "british male", "default", or an exact voice id (for example "zoey", "easton", "maeve", "hugh", or a character voice such as "grub-the-ogre"); "speed" is 0.5 to 2.
- Follow natural-language requests such as "use a female narrator", "make the hero male", or "switch between female and male voices for different speakers". Keep each speaker voice stable across all its lines; use "default" when gender is not specified.
"captions": { "enabled": true, "style": ${list(CAPTION_STYLES)}, "placement": ${list(CAPTION_PLACEMENTS)}, "anchorY": 0.1 to 0.95, "fontScale": 0.5 to 2, "wordsPerGroup": 1 to 6, "highlightColor": "#ffd400", "speakerColors": { "hero": "#ffd400" } }  (captions show a few words at a time, timed to the speech)
"export": { "format": "mp4" | "webm", "quality": "low" | "medium" | "high" }

3D WORLD RULES (same as glTF, Blender export and three.js)
- Metres. Right-handed. +Y is up. The camera looks down its own -Z. A model's front faces +Z.
- "position": [x, y, z]. The ground is y = 0. A person is about 1.75 tall.
- Rotation: either "quaternion": [x, y, z, w] or Euler "rotation": [x, y, z] in degrees with "rotationOrder" (one of ${list(ROTATION_ORDERS)}, default "XYZ"). Positive angles turn counter-clockwise looking down the axis toward the origin. To lay a plane flat as a floor use rotation [-90, 0, 0].
- "scale": a number or [x, y, z]. "size": [width, height, depth] in metres for shapes.
- "parent": the id of another object, so it moves with it (for example a hat on a head).
- "material": { "metallic": 0 to 1, "roughness": 0 to 1, "emissive": "#hex", "emissiveIntensity": 0 to 20, "texture": "name", "doubleSided": true or false }
- "clip": the name of an animation to play (for example "Walk"). Change it over time with an animation on "clip".
- Every object needs a unique "id" (letters, digits, _ and -; starts with a letter) and a "type". Objects, layers and shots share one id space. "camera" is reserved.

2D LAYER RULES (same as Lottie, SVG and canvas)
- Pixels. Origin is the top-left corner. +x is right, +y is DOWN. Rotation is in degrees, clockwise.
- Layer types: ${list(LAYER_TYPES)}. Fields: "plane": "front" | "back", "position": [x, y], "size": [w, h], "anchor": [0 to 1, 0 to 1] (default centre), "scale": number or [x, y], "rotation", "opacity" 0 to 1, "start" and "end" in seconds, "color", "text", "font" (${list(FONTS)}), "fontSize", "strokeColor", "strokeWidth", "asset" (for images).
- Layers are drawn in list order; later layers sit on top. "solid" fills the whole canvas.

ANIMATION
"animations": [ { "target": id, "property": name, "easing": ${list(EASINGS)}, "loop": false, "keyframes": [ { "time": seconds, "value": ... } ] } ]
- target is an object id, a layer id, a shot id, or "camera".
- 3D objects can animate: ${list(OBJECT_PROPERTIES)}. Layers: ${list(LAYER_PROPERTIES)} (layer position is [x, y]; layer rotation is one number). Camera and shots: ${list(CAMERA_PROPERTIES)}.
- Keyframe times must not go backwards. Values: position, rotation, lookAt are [x, y, z]; quaternion is [x, y, z, w]; scale is a number or a list; color is "#rrggbb"; opacity is 0 to 1; visible is true or false; clip is a clip name.
- "easeIn" starts slow, "easeOut" ends slow, "easeInOut" does both, "step" jumps. Time is in seconds from the start of the scene.

PHYSICS (things that fall, bounce, slide, float or get pushed; it is worked out for you, so there is nothing to animate)
- Add "physics": { "body": ${list(PHYSICS_BODIES)}, "material": "wood", "velocity": [x, y, z] } to an object. "velocity" is its speed in metres per second at the start and is optional.
- "dynamic" moves by itself under gravity and collisions (a ball, a crate). "static" is fixed and solid (the floor, a wall, a table). "kinematic" is moved only by your own "animations" but is solid, so it can shove dynamic things (a moving platform, a bulldozer blade).
- Anything dynamic needs something solid to land on: give the floor "physics": { "body": "static" } (a box, a plane or a road).
- Never animate the position or rotation of a dynamic object: the physics decides where it goes.
- Physics works on these types: ${PHYSICS_TYPES.join(", ")}. A cylinder, cone, capsule or ring acts like a box and a rock like a ball.
- Weight comes from the material and the size, never from numbers you type. Materials: ${MATERIAL_NAMES.join(", ")}. A "foam" ball is light, an "iron" ball is heavy, "rubber" bounces, "ice" slides.
- A "water" object makes dynamic things float or sink by their material: wood, pine, foam and ice float; iron, steel, stone and lead sink.
- Do not write a "sim" field: Scene Studio works the motion out itself.

LOOK (art treatment, separate from dimension)
"look": { "preset": one of ${list(LOOK_PRESETS)}, "dimension": one of ${list(LOOK_DIMENSIONS)}, "lineWeight": ${LOOK_LINE_WEIGHT.min} to ${LOOK_LINE_WEIGHT.max}, "paper": one of ${list(PAPER_PRESETS)}, "wobble": 0 to 1, "onTwos": true or false }
${LOOK_PRESETS.map((p) => `- "${p}": ${LOOK_WORDS[p]}. Default dimension "${LOOK_PRESET_DEFAULTS[p].dimension}", lineWeight ${LOOK_PRESET_DEFAULTS[p].lineWeight}, paper "${LOOK_PRESET_DEFAULTS[p].paper}", wobble ${LOOK_PRESET_DEFAULTS[p].wobble}.`).join("\n")}
- Every art look is supported in 1D, 2D and 3D. "dimension" is never changed because of the chosen art preset.
- "paper" selects the drawing surface. "wobble" controls hand-drawn line movement; "onTwos" redraws the wobble every second frame.
- In 1D, only linework is drawn and fills are suppressed. In 2D, the camera is orthographic. In 3D, perspective and solid depth remain.
- "line" is the line-art treatment; choosing it does not prevent a 2D or 3D scene. Conversely, dimension "1d" makes output line-only even with pencil, ink or cartoon styling.
- Preserve the user's subjects, movement, colours and timing. Do not change the scene merely to satisfy an art preset.

MOTION (a one-word animation principle on an object; never write keyframes for these)
"motion": one of ${list(MOTION_PRESETS)}, on any object.
${MOTION_PRESETS.map((m) => `- "${m}": ${MOTION_WORDS[m]}.`).join("\n")}
- A motion works on top of the object's own "animations" or "physics", so a bouncing ball can also travel across the scene.

OBJECT TYPES (use exactly these names in "type"; extra settings go in "params")`);
  const drawnGenerators = GENERATORS.filter((g) => g.ready);
  for (const b of BUILDERS) {
    if (b.type === "generator" && drawnGenerators.length === 0) continue; // nothing to offer yet: never send a chatbot to a placeholder
    const bits = [`- "${b.type}": ${b.description}`];
    if (b.uses.length) bits.push(`  uses: ${b.uses.join(", ")}`);
    for (const p of b.params) bits.push(`  params.${fmtParam(p)}`);
    if (b.clips) bits.push(`  built-in clips: ${b.clips.join(", ")}`);
    out.push(bits.join("\n"));
  }
  if (drawnGenerators.length) out.push(`GENERATORS (for type "generator"; "generator" must be exactly one of these names, settings go in "params")\n${drawnGenerators.map((g) => [`- "${g.name}" (${g.dimensions.join(", ")}): ${g.description}`, ...g.params.map((p) => `    params.${fmtParam(p)}`)].join("\n")).join("\n")}\nA generator is drawn on a flat sheet standing in the world like a "plane": "size" is [width, height, 1] in metres (default [8, 4.5, 1]), "position" and "rotation" place it, and "color" tints it. Only these generators exist: never write code.`);
  out.push(`ASSET ADDRESSING AND SCENE REFERENCES (follow exactly)
Bundled manifest models:
  ${names(models)}
On-demand 3D model catalogue (${SCENE_STUDIO_ASSET_COUNT} indexed models; exact ids selected for this description):
  ${catalogueModels.map((asset) => asset.id + " — " + sceneStudioAssetLabel(asset) + " (" + asset.group + ")").join("\n  ") || "no catalogue match; omit the asset id and use a supported built-in shape instead"}
- Keep the two identifiers separate: "id" is your unique name for this instance inside this scene (for example "oak_tree_1"); "asset" is the exact library/file reference that supplies its geometry (for example "library/nature_batch2_0001_birchtree_1"). Never put a library id in the object's "id" field.
- For every visible 3D person, animal, plant, vehicle, piece of furniture, prop or scenery object with a matching catalogue entry, set that exact catalogue id in the object's "asset" field. Use the proper built-in "type" for its behaviour (for example "tree", "character", "car", "box") and put only that builder's supported values in "params". Use type "asset" when there is no more suitable built-in type; type "asset" requires an "asset" field.
- Catalogue ids must be copied exactly, including the "library/" prefix and lower-case spelling. Do not use a display label, shortened file name, guessed id, fabricated path or URL as an asset id.
- The only verified full-body human GLBs are "library/people_human_01" and "library/people_human_02". "library/people_human_03" through "library/people_human_06" are static character components, not complete people; never use them as a whole person. Use the built-in figure generator when a drawn 1D / stylised 2D person is requested.
- Models are loaded on demand only for objects that reference them. Reuse a model id for repeated instances, but give every instance a different object "id"; never put the entire catalogue into one scene.
- Use an uploaded file only by its exact filename from the list below. Do not invent an upload name or fetch remote content.
- Asset fields depend on the asset kind: GLB model -> object "asset"; image -> image layer "asset" or "billboard" object "asset"; texture -> "material.texture"; HDRI -> "environment.hdri"; sound -> "audio[].asset". Do not put audio or image filenames in a model object's "asset" field unless that is the actual uploaded model.
- Every "parent" must name an existing object "id". Every animation "target" must name an existing object, layer, shot or "camera". Every dialogue "speaker" must match the intended character/object id or "narrator". Do not reference a made-up id.
- Keep requested composition, scale, location, facing, actions and timing. Use "clip" only when its clip name is listed for that model; when a model has no verified clip, animate its root position/rotation instead of inventing a clip.
Skies (environment "hdri"):
  ${names(hdris)}
Sounds (for "audio"):
  ${names(audio)}
Uploaded by the person:
  ${options.uploads?.length ? options.uploads.join("\n  ") : "none"}
If no listed model matches, use a supported built-in type or an exact uploaded asset instead.

MAKING IT LOOK GOOD
- Cinematic night scene: environment "night", fog density 0.03 to 0.06, post bloom 0.5 to 0.9, vignette 0.3 to 0.5, grain 0.15 to 0.3, contrast about 1.15, saturation about 0.85, camera shake amount 0.2 to 0.4.
- Bright friendly scene: environment "day" or "sunset", bloom 0.2, saturation 1.1.
- Use "shots" to cut between a wide view and close-ups every 2 to 4 seconds. Animate each shot's position slowly (a push-in) with "easeOut".
- Hand-drawn pencil explainer: look { "preset": "pencil" }, a few simple objects, "motion": "bounce" or "anticipate" on the characters, no sky.
- Funny cartoon: look { "preset": "cartoon" }, bright colours, "motion": "bounce" and "squash" on the main objects.
- Maths or lesson video: look { "preset": "flat" } with "generator" objects (graph, numberLine, chart, title, lowerThird) and a light background.
- Put captions near the lower third: placement "bottomCenter", anchorY about 0.78, wordsPerGroup 3.
- Add "audio" ambience (rain, music) quietly (volume 0.3 to 0.5) under speech.

EXAMPLE (3D)
\`\`\`json
${JSON.stringify(EXAMPLE_3D, null, 2)}
\`\`\`

EXAMPLE (2D)
\`\`\`json
${JSON.stringify(EXAMPLE_2D, null, 2)}
\`\`\`

EXAMPLE (hand-drawn pencil look)
\`\`\`json
${JSON.stringify(EXAMPLE_PENCIL, null, 2)}
\`\`\`

Now wait for the person to describe the scene they want.`);
  return out.join("\n");
}

const MAX_ECHO_CHARS = 60_000;

/**
 * The "Copy fix request" text: tells a chatbot exactly what was wrong, in plain words, with paths and fixes,
 * so it can send back a corrected scene. Warnings are listed separately and never block.
 */
export function buildFixRequest(issues: readonly SceneIssue[], sceneText: string): string {
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  const line = (i: SceneIssue, n: number) => `${n}. At ${i.path}: ${i.message} Fix: ${i.fix}`;
  const parts: string[] = [];
  parts.push(errors.length ? `Scene Studio could not use your scene. It found ${errors.length} problem${errors.length === 1 ? "" : "s"}. Please fix ${errors.length === 1 ? "it" : "them"} and reply with the complete corrected JSON in one code block, nothing else.` : `Scene Studio can use your scene, but it has ${warnings.length} thing${warnings.length === 1 ? "" : "s"} worth fixing. Reply with the complete corrected JSON in one code block, nothing else.`);
  if (errors.length) parts.push(`PROBLEMS\n${errors.map((e, i) => line(e, i + 1)).join("\n")}`);
  if (warnings.length) parts.push(`${errors.length ? "ALSO FIX THESE NOTES" : "NOTES"}\n${warnings.map((w, i) => line(w, i + 1)).join("\n")}`);
  parts.push(sceneText.length <= MAX_ECHO_CHARS ? `YOUR SCENE\n${sceneText.trim()}` : `YOUR SCENE is too long to repeat here; use the one earlier in this conversation.`);
  return parts.join("\n\n");
}
