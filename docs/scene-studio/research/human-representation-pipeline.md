# Scene Studio human representation and character pipeline

**Status date:** 8 December 2026  
**Scope:** enV Scene Studio / Director. This document describes the intended production contract and distinguishes implemented paths from work still requiring evidence.

## 1. Design rule: one human intent, several render adapters

A person's description must become one canonical character intent before it becomes a drawing or a model. The Director should not create unrelated “2D people” and “3D people” with separate identity, proportions, clothing and movement.

The canonical intent needs to preserve:

- identity within the scene (stable subject ID, name only when supplied, and relationships to other subjects);
- explicitly described appearance (skin tone words or exact colour, hair silhouette/colour, face and eye attributes, clothing layers/colours, accessories, body proportions and distinguishing visible details);
- body action and timing (pose, locomotion, hand gesture, gaze, expression, speech and contact with props);
- presentation choices (dimension, art medium, camera, lighting and output framing).

Dimension and drawing medium are independent. “2D pencil” means a flat composition with a graphite treatment; “3D ink” means a spatial scene with an ink rendering treatment. “1D” is a constrained one-axis composition, while “line” is a sparse stroke/contour style. The Director must not collapse these choices into one enum.

The user's explicit appearance words must win over defaults. An omitted trait stays unspecified and uses a documented neutral renderer default. The system must never infer skin tone, ethnicity, age, body shape or identity from a person's name, role or setting.

## 2. Render adapters

### 1D and line

Represent a person as an ordered set of joints and connected strokes, with explicit stroke width, caps, joins and optional fill disabled. Keep the same skeleton topology and shared pose data as other renderers. The 1D adapter constrains composition to the requested axis; the line adapter controls how the body is drawn.

The current 1D/line human output uses the procedural figure generator and its shared character pose clips. This is a useful stick-figure foundation, not a complete 1D modelling language.

### 2D: vector, pencil, ink and illustration

Use a layered drawing representation rather than flattening the human into a single image. Separate far/near limbs, torso, head, face, hair, clothing and accessories so occlusion and animation remain controllable. The procedural figure generator already computes a 3D pose and projects it to front, three-quarter or side views; it shares pose clips with the 3D built-in character.

The scene-level look renderer already provides pencil hatching/paper grain, ink contrast, toon bands and line wobble. This is the correct place for the medium treatment; dimension remains a separate choice. Longer-term work is needed for richer silhouette/garment/face geometry, line-weight variation, paper/stroke texture and hand-authored-looking line deformation without random frame-to-frame flicker.

For a full animation, drawing data needs stable topology across frames. Grease Pencil is a useful architectural reference because its strokes are points in 3D space and can be used for traditional 2D animation, cut-out animation, storyboards and motion graphics, with keyframed strokes, materials and modifiers.

### 3D: rigged mesh, materials and facial controls

Use the bundled GLB human assets as the realistic base when their actual file structure supports the requested detail. A model must be inspected for:

- skin/skeleton joint names and hierarchy;
- rest transforms and inverse-bind matrices;
- clip names, duration and animated node/channel paths;
- mesh/primitive to material assignments;
- material names, PBR factors, alpha mode and texture references;
- morph-target names and weight animation channels;
- bounds, triangle count, extension and offline-loading requirements.

glTF skinning relies on ordered joint indices and matching inverse-bind matrices; that is not equivalent to merely finding a list of bones. Morph targets are mesh deltas and can be animated through the weights channel. Babylon's retargeting guidance also requires matching bone/transform names and a valid rest pose; unmatched animation targets are not magically retargeted.

The current code can map a humanoid skeleton by bone names and drive compatible no-clip rigs with shared Scene Studio poses. If a model has its own clip groups, those clips are used. The 8 December 2026 GLB audit establishes that the six files are not six interchangeable full-body people. Assets 01 and 02 are complete skinned humanoids with 65 joints each and compatible Scene Studio humanoid mappings, but neither contains animation clips, facial morph targets or separate skin/shirt/trouser material slots. Their material sets are named Hair, Eyes and Superhero_Male/Female. Assets 03–06 have no skins or skeletons; each is a small, single-mesh static component whose sole material is named MI_Hair_1 or MI_Hair_2. They remain in the library, but must not be selected as whole human bodies. The catalogue now classifies 01/02 as humanoid bodies and 03–06 as static human components. The two full-body models can receive shared Scene Studio poses through their compatible skeletons; their authored textures remain intact except for explicitly verified material channels such as hair. A part-level material mapping must be based on the material/primitive metadata emitted by the GLB audit and reviewed per asset.

## 3. Motion and consistency

One action description should be resolved into one normalized pose/action track. Renderers consume the same timing and pose intent:

1. Director resolves the user's action and any target/contact relation.
2. Motion system emits time-sampled body joints, root movement and optional hand/face channels.
3. The 1D/2D adapter projects those joints into strokes or layered shapes.
4. The 3D adapter maps the same pose into the target humanoid rig, compensating for its rest pose and preserving bone lengths.
5. When a clip, rig, face morph or hand control is unavailable, the renderer records a clear limitation and uses a supported fallback; it must not silently leave a walking subject frozen in a bind/T-pose.

For higher-fidelity motion capture or reference-driven animation, MediaPipe Holistic is a useful dataset/authoring reference: its current output exposes 33 pose landmarks, 478 face landmarks and 21 landmarks for each hand, with world-space body landmarks. This is a possible authoring/calibration source, not a mandatory model dependency in the low-memory runtime.

## 4. AI and deterministic composition

The natural-language AI step should only return a compact, strict-schema Director Brief. It must not return executable code or arbitrary scene JSON. The local deterministic composer validates the brief, chooses assets and render adapters, applies the common motion representation and runs scene validation.

The local rule parser remains available for offline use. The explicit AI build action improves open-ended descriptions; model failure must fall back to the local parser and communicate that limitation rather than pretending the full description was understood.

## 5. Validation matrix

Every meaningful change to the human pipeline should exercise combinations, not a single happy path:

| Dimension | Look | Human adapter | Required checks |
|---|---|---|---|
| 1D | line | joint strokes | one-axis layout, no fills, gestures and timing |
| 2D | line | stick/contour figure | stable topology and pose projection |
| 2D | pencil | layered procedural drawing + pencil pass | paper grain/hatching, readable face and clothing |
| 2D | ink | layered procedural drawing + ink pass | contrast, line-weight and silhouette |
| 2D | cartoon/flat | layered/vector figure | explicit traits, occlusion, expressions |
| 2D | realistic | orthographic GLB | camera framing and asset correctness |
| 3D | realistic | rigged GLB | rig compatibility, materials, motion and bounds |
| 3D | pencil/ink | rigged GLB + scene look pass | geometry preserved; style does not replace dimension |

Include at least two people with distinct traits, named and unnamed subjects, left/right facing, seated/standing, overlapping bodies, contact with props, speech and facial expressions. Keep deterministic seeds and timestamps for reproducible renders.

## 6. Immediate implementation order

1. **Audit before mapping:** inspect every bundled human GLB for material slots, primitive assignments, morph targets and animation channels. Preserve literal names and report unknowns. Current evidence supports two full skinned bodies and four static hair-material components; keep all six available but use only the two full bodies as human subjects.
2. **Canonical appearance:** use a shared typed appearance vocabulary and distinct skin-tone mapping, then pass it through both rule parsing and AI Brief validation.
3. **3D appearance adapters:** implement conservative, explicit mapping from verified material slots to skin/hair/garment colours. Unknown slots remain unchanged and are reported.
4. **Richer procedural figure:** add controlled body proportions, face/eye/mouth details, garment silhouettes, accessories, hand poses and optional profile/three-quarter controls, retaining shared pose topology.
5. **Rig quality:** verify each selected GLB with the exact retarget mapper, document unsupported bones/face controls, and select a compatible alternative or built-in rig where needed.
6. **Prompt coverage:** curate natural-language examples and adversarial pairs (e.g. “dark-skinned person” vs “person in a dark night scene”) and check both local and AI paths.
7. **Device budget:** measure scene preparation, draw time, texture memory and animation cost at low/medium/high quality. Keep the runtime independent from remote landmark or training services.

## Research references

- Blender Manual, Grease Pencil introduction: https://docs.blender.org/manual/en/latest/grease_pencil/introduction.html
- Khronos glTF 2.0 specification, skins: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#skins
- Khronos glTF 2.0 specification, morph targets: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#morph-targets
- Babylon.js, Animation Retargeting: https://doc.babylonjs.com/features/featuresDeepDive/animation/animationRetargeting
- Google AI Edge, MediaPipe Holistic Landmarker: https://developers.google.com/edge/mediapipe/solutions/vision/holistic_landmarker

These references establish data/rendering constraints; they do not prove that any particular bundled model has a specific rig, material slot or facial control. That proof comes from the checked-in GLB audit.
