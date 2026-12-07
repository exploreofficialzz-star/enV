# Full asset audit report

Audited records: **1325**

Verification statuses: `{'verified': 747, 'checksum_verified_structure_limited': 578}`

Formats: `{'gltf': 302, 'fbx': 578, 'obj': 445}`

## What is verified
- Every manifest-listed checksum was recomputed against the master archive copy.
- glTF JSON and OBJ text files were structurally parsed when possible.
- Binary FBX files were inspected for readable structural markers but not fully imported into a DCC.
- Taxonomy, relationships, physics recommendations, and action labels are stored per asset in `AUDITED-CATALOG.json`.

## Important limitations
- `actionsInferredOnly` means the filename or source pack suggests actions such as walk/run; it is not proof that the clip exists.
- `physics` contains engine recommendations, not baked collider or simulation data.
- Human descriptors are conservative. The archive does not prove boy/girl/child/giant morphs, wardrobe fitting, or dance/talk clips unless file evidence supports them.
- Many downloaded files are FBX/OBJ/glTF source models, not normalized GLB files.

## Files
- `AUDITED-CATALOG.json`: full structured audit.
- `AUDITED-CATALOG.jsonl`: one audit record per asset.
- `VERIFICATION-REPORT.json`: machine-readable totals and audit notes.
- `MASTER-MANIFEST.json`: original provenance records.
