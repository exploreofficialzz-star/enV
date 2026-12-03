# Training manifest

One JSON object per line, one line per file, in the shape of `../rights-manifest.schema.json` (section K of the research).

- `accepted.jsonl`  the pool a training run may read. **Every record here must pass the gate**, and `npm run check:training` fails if one does not.
- anything else (for example `candidates.jsonl`)  waiting for review; reported, never trained on. `npm run check:training -- --show-rejected` lists why each is refused.

Nothing has been approved yet, so this folder is intentionally empty. A made-up example lives only inside the unit tests (`src/lib/scene-studio/training-rights.test.ts`) and is never on disk here, so it cannot be mistaken for a real record.

Rules in short: who made it, where it came from and the licence must be known; training and fine-tuning must each be allowed; no NC or ND licence; no NoAI marker; releases for people, property and voices; privacy, brand and cultural reviews passed; a named reviewer and date. A contract-only source needs `contract_id` for a contract that is really signed (`--contracts C-1,C-2`).
