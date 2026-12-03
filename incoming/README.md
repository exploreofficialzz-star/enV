# incoming/

Drop new research files, data lists, specs or screenshots here. Nothing in this folder is built, shipped or trained on. The next agent processes it, then moves the file to `docs/scene-studio/research/` (documents) or `training/` (data), and records what it changed in `ARTBOARD-STUDIO-NOTE.md` section 9.

For each new file the agent must: (1) read all of it; (2) say in the note what it changes (a new rule, a new source, a new requirement); (3) if it is a source list, rebuild `training/source-policy.json` with `npm run build:source-policy -- --research <file>` and read the diff; if it is a formula or rule list, add it to `attention-model.ts` / `viewer-lint.ts` with a test that reproduces the document's own worked numbers; (4) if it contradicts an earlier file, say so and ask the owner; never silently pick one.
