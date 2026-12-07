# Scene Studio asset conversion report

Source: enV-assets assets-v1.0.0. This report describes the build-time conversion only; raw source files and GLB payloads are intentionally not committed.

## Result

- Audited records: **1325**
- Converted records: **1325**; produced outputs: **1325**; structurally valid outputs: **1325**; invalid: **0**
- Blocked: **0**; conversion errors: **0**; pending: **0**

## Counts by batch

| Batch | Total | Converted | Blocked | Failed | Pending |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 100 | 100 | 0 | 0 | 0 |
| 2 | 500 | 500 | 0 | 0 | 0 |
| 3 | 500 | 500 | 0 | 0 | 0 |
| 4 | 225 | 225 | 0 | 0 | 0 |

## Counts by source format

| Format | Total | Converted | Blocked | Failed | Pending |
| --- | ---: | ---: | ---: | ---: | ---: |
| fbx | 672 | 672 | 0 | 0 | 0 |
| gltf | 208 | 208 | 0 | 0 | 0 |
| obj | 445 | 445 | 0 | 0 | 0 |

## Blocked records

None.


## Validation

Every produced GLB was checked with `src/lib/scene-studio/glb-inspect.ts` for GLB 2.0 structure, embedded resources, unsupported required extensions, and mesh presence.

All produced GLBs passed the structural validator.

## Non-blocking source warnings

- `people/human_01` — missing external image resource: T_Hair_1_Normal_png.png (training/data/env-assets/package/scene_studio_audited_library/batch1/people-human-01/Superhero_Male_FullBody.gltf)
- `people/human_01` — missing external image resource: T_Eye_Normal_png.png (training/data/env-assets/package/scene_studio_audited_library/batch1/people-human-01/Superhero_Male_FullBody.gltf)
- `people/human_02` — missing external image resource: T_Eye_Normal_png.png (training/data/env-assets/package/scene_studio_audited_library/batch1/people-human-02/Superhero_Female_FullBody.gltf)
