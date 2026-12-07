# enV-assets raw library

This ignored folder contains the complete audited release copied from `chastechnologiesllc/enV-assets.`:

- Release: `assets-v1.0.0`
- Archive: `scene_studio_audited_full_library.zip`
- Archive SHA-256: `f836ca0ec94a624f18c6b9cb33de5110347504be91b53d0f718156bb2be092f3`
- Archive size: 602,727,364 bytes
- Extracted package: `package/scene_studio_audited_library/`
- Source record count: 1,325

The original archive and extracted source package are deliberately excluded from Git. The converted release contains **1,325 validated GLB 2.0 files** committed under `training/data/env-assets/converted/` (800,150,084 bytes in total; largest file 46,481,748 bytes). Scene Studio references these files by a pinned commit and fetches only models used by the active scene; they are not copied into the Vite application bundle.

Run `npm run build:scene-studio-library` after replacing the source package to regenerate the committed catalogue, relation shards, provenance JSONL, and inventory under `apps/shared/scene-studio/` and `training/manifest/`. `npm run test:scene-studio-library` checks those generated descriptors. The source archive is still kept out of Git, and the existing licence/provenance/format gate still applies to any new assets or packs.
