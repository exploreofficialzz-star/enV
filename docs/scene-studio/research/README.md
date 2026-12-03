# Research and plan files the owner supplied

| File | What it is | Used by |
| --- | --- | --- |
| `enV_Scene_Studio_build_plan.pdf` | The original build plan for Scene Studio (web TypeScript + Babylon.js, Android Kotlin, iOS Swift, shared JSON scene format, MP4 export, local only). | Everything; the phase list in `ARTBOARD-STUDIO-NOTE.md` follows it. |
| `Dimensional_AI_Training_Data_and_Asset_Sources_Research_2026-11-28.txt` | 141 data and asset sources with a training-rights status (green / amber / contract / red / discovery), the four permissions, the rights manifest (section K) and the ingestion rule. Research guidance, not legal advice. | `training/source-policy.json`, `training/rights-manifest.schema.json`, `training-rights.ts` |
| `Attention_Engine_Research_Dossier.pdf` (+ `.txt` text copy) | Five layers, laws L1 to L15, formulas C1 to C10, modules M1 to M8, QA checklist, guardrails, evidence grades. | `attention-model.ts`, `viewer-lint.ts` |

One known inconsistency in the dossier: its foraging table (C5) prints 6 refreshes for a 30 s piece with tau = 6 s and a reward ratio of 2, but its own formula gives floor(30 / 4.16) = 7. The code follows the formula; a test says so.
