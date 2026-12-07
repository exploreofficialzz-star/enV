# Scene Studio asset conversion report

Source: enV-assets assets-v1.0.0. Raw source files remain excluded from Git. The converted GLB payloads are committed under `training/data/env-assets/converted/` and served by Scene Studio through a version-pinned, on-demand loader.

## Result

- Audited records: **1,325** (all 1,325 item-level records list `CC0-1.0` in the audited source manifest)
- Converted records: **1,325**; produced outputs: **1,325**; structurally valid outputs: **1,325**; invalid: **0**
- Committed GLB payload size: **800,150,084 bytes** total; largest individual GLB: **46,481,748 bytes**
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

## Runtime use

Scene Studio's 1,325-entry catalogue resolves exact `library/...` IDs to the converted GLB filenames at a pinned Git commit. The browser downloads only a referenced file, checks its GLB 2.0 magic/version/declared byte length, and then reuses it through the renderer's 64 MiB LRU cache and the browser HTTP cache. Preview and MP4 export use the same renderer path. The catalogue's `bytes` field records the original source-file size, not the converted GLB size; runtime validation therefore uses the GLB header rather than comparing against that source-size field.
