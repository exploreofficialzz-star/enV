# enV-assets raw library

This ignored folder contains the complete audited release copied from `chastechnologiesllc/enV-assets.`:

- Release: `assets-v1.0.0`
- Archive: `scene_studio_audited_full_library.zip`
- Archive SHA-256: `f836ca0ec94a624f18c6b9cb33de5110347504be91b53d0f718156bb2be092f3`
- Archive size: 602,727,364 bytes
- Extracted package: `package/scene_studio_audited_library/`
- Source record count: 1,325

The archive and extracted files are deliberately excluded from Git. Run `npm run build:scene-studio-library` after replacing the source package to regenerate the committed catalogue, relation shards, provenance JSONL, and inventory under `apps/shared/scene-studio/` and `training/manifest/`. `npm run test:scene-studio-library` checks that those generated files are current.

No runtime network access is implied by this copy. Runtime bundling remains gated by the existing licence, provenance, format, and conversion checks.
