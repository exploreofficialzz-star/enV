#!/usr/bin/env python3
"""Convert the audited Scene Studio model library to self-contained GLB files.

This script is run by Blender's Python interpreter, not by the application at
runtime. It processes one audited record at a time, keeps a JSON progress file,
and never silently drops a source model.

Example:
  blender -b --python scripts/convert-scene-studio-library.py -- --source-dir training/data/env-assets/package/scene_studio_audited_library --output-dir training/data/env-assets/converted
  blender -b --python scripts/convert-scene-studio-library.py -- --dry-run
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from pathlib import Path

import bpy


def parse_args():
    # Blender passes its own arguments before the second --.
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", default="training/data/env-assets/package/scene_studio_audited_library")
    parser.add_argument("--output-dir", default="training/data/env-assets/converted")
    parser.add_argument("--progress", default=None)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--retry-failed", action="store_true")
    parser.add_argument("--limit", type=int, default=None)
    return parser.parse_args(argv)


def read_json(path: Path):
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def write_json(path: Path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    with temp.open("w", encoding="utf-8") as handle:
        json.dump(value, handle, indent=2, sort_keys=True)
        handle.write("\n")
    temp.replace(path)


def slug(value: str) -> str:
    return "".join(c if c.isalnum() else "_" for c in value.lower()).strip("_")


def source_path(source_dir: Path, record: dict) -> Path | None:
    batch = int(record.get("batch", 0))
    asset_dir = record.get("assetDir")
    candidates = []
    if record.get("assetFile"):
        candidates.append(source_dir / f"batch{batch}" / str(record["assetFile"]))
    for name in record.get("files", []):
        candidates.append(source_dir / f"batch{batch}" / str(name))
    if asset_dir:
        candidates.extend(sorted((source_dir / f"batch{batch}" / str(asset_dir)).glob("*")))
    for candidate in candidates:
        if candidate.is_file() and candidate.suffix.lower() in {".gltf", ".glb", ".obj", ".fbx"}:
            return candidate
    return None


class BlockedSourceError(RuntimeError):
    """The audited source exists, but a required external resource is unusable."""


def source_dependency_error(path: Path) -> str | None:
    """Return a deterministic reason for an incomplete external glTF resource."""
    if path.suffix.lower() != ".gltf":
        return None
    try:
        document = read_json(path)
    except Exception:
        return None
    for kind in ("buffers",):
        for item in document.get(kind, []):
            if not isinstance(item, dict):
                continue
            uri = item.get("uri")
            if not isinstance(uri, str) or uri.startswith("data:"):
                continue
            dependency = (path.parent / uri).resolve()
            if not dependency.is_file():
                return f"missing external {kind[:-1]} resource: {uri}"
            declared = item.get("byteLength") if kind == "buffers" else None
            if isinstance(declared, int) and dependency.stat().st_size < declared:
                return f"truncated external buffer: {uri} ({dependency.stat().st_size} of {declared} bytes)"
    return None


def source_image_warnings(path: Path) -> list[str]:
    """List missing image references without blocking geometry conversion."""
    if path.suffix.lower() != ".gltf":
        return []
    try:
        document = read_json(path)
    except Exception:
        return []
    warnings = []
    for item in document.get("images", []):
        if not isinstance(item, dict):
            continue
        uri = item.get("uri")
        if isinstance(uri, str) and not uri.startswith("data:") and not (path.parent / uri).is_file():
            warnings.append(f"missing external image resource: {uri}")
    return warnings


def resolved_source(source_dir: Path, record: dict) -> tuple[Path | None, str | None]:
    """Resolve the requested source, falling back only to an audited same-name OBJ/FBX."""
    requested = source_path(source_dir, record)
    if requested is None or not source_dependency_error(requested):
        return requested, None
    batch = int(record.get("batch", 0))
    stem = requested.stem.lower()
    alternates = sorted(
        (p for p in (source_dir / f"batch{batch}").rglob("*") if p.is_file() and p.stem.lower() == stem and p.suffix.lower() in {".fbx", ".obj"}),
        key=lambda p: (0 if p.suffix.lower() == ".fbx" else 1, str(p).lower()),
    )
    for alternate in alternates:
        return alternate, f"requested glTF was incomplete; used audited same-name {alternate.suffix.lower()[1:].upper()} fallback"
    return requested, None


def records_from_source(source_dir: Path) -> list[dict]:
    master = read_json(source_dir / "MASTER-MANIFEST.json")
    by_id = {}
    for batch_dir in sorted(source_dir.glob("batch[0-9]*")):
        manifest_path = batch_dir / "manifest.json"
        if not manifest_path.is_file():
            continue
        manifest = read_json(manifest_path)
        for batch_record in manifest.get("records", []):
            by_id[batch_record["id"]] = {**batch_record, "batch": int(batch_dir.name[5:])}
    records = []
    for record in master.get("records", []):
        item = {**record, **by_id.get(record["id"], {})}
        resolved, resolution_note = resolved_source(source_dir, item)
        item["sourcePath"] = str(resolved or "")
        if resolution_note:
            item["sourceResolution"] = resolution_note
        records.append(item)
    return sorted(records, key=lambda item: item["id"])


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.curves, bpy.data.materials, bpy.data.cameras, bpy.data.lights, bpy.data.armatures):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)


def import_model(path: Path):
    suffix = path.suffix.lower()
    if suffix == ".gltf":
        bpy.ops.import_scene.gltf(filepath=str(path))
    elif suffix == ".glb":
        bpy.ops.import_scene.gltf(filepath=str(path))
    elif suffix == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(path), automatic_bone_orientation=False, use_custom_normals=True)
    elif suffix == ".obj":
        if hasattr(bpy.ops.wm, "obj_import"):
            bpy.ops.wm.obj_import(filepath=str(path), forward_axis="NEGATIVE_Z", up_axis="Y")
        else:
            bpy.ops.import_scene.obj(filepath=str(path), axis_forward="-Z", axis_up="Y")
    else:
        raise RuntimeError(f"unsupported source format: {suffix}")


def export_glb(path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_image_format="AUTO",
        export_keep_originals=False,
        export_materials="EXPORT",
        export_animations=True,
        export_skins=True,
        export_all_influences=True,
        export_yup=True,
    )


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def main():
    args = parse_args()
    root = Path.cwd()
    source_dir = (root / args.source_dir).resolve()
    output_dir = (root / args.output_dir).resolve()
    progress_path = (root / args.progress).resolve() if args.progress else output_dir / "conversion-progress.json"
    if not source_dir.is_dir():
        raise SystemExit(f"source directory does not exist: {source_dir}")

    records = records_from_source(source_dir)
    if args.limit is not None:
        records = records[:args.limit]
    state = read_json(progress_path) if progress_path.exists() else {
        "version": 1,
        "source": str(source_dir),
        "output": str(output_dir),
        "blender": bpy.app.version_string,
        "records": {},
    }
    state["blender"] = bpy.app.version_string
    state["recordCount"] = len(records)

    if args.dry_run:
        counts = {"found": 0, "missing": 0}
        for record in records:
            path = Path(record["sourcePath"]) if record["sourcePath"] else None
            key = "found" if path and path.is_file() else "missing"
            counts[key] += 1
            print(f"{record['id']}\t{path or 'MISSING'}")
        print(json.dumps(counts, sort_keys=True))
        return 0

    output_dir.mkdir(parents=True, exist_ok=True)
    completed = 0
    failed = 0
    blocked = 0
    for number, record in enumerate(records, 1):
        asset_id = record["id"]
        source = Path(record["sourcePath"]) if record["sourcePath"] else None
        out = output_dir / f"{slug(asset_id)}.glb"
        old = state["records"].get(asset_id, {})
        if old.get("status") == "converted" and out.is_file():
            completed += 1
            print(f"[{number}/{len(records)}] SKIP {asset_id} (already converted)", flush=True)
            continue
        if old.get("status") in {"failed", "blocked"} and not args.retry_failed:
            failed += 1
            print(f"[{number}/{len(records)}] SKIP {asset_id} (previously failed or blocked; use --retry-failed)", flush=True)
            continue
        started = time.time()
        result = {"id": asset_id, "source": str(source) if source else None, "output": str(out), "started": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        if record.get("sourceResolution"):
            result["sourceResolution"] = record["sourceResolution"]
        try:
            if source is None or not source.is_file():
                raise FileNotFoundError("audited source file was not found")
            dependency_error = source_dependency_error(source)
            if dependency_error:
                raise BlockedSourceError(dependency_error)
            image_warnings = source_image_warnings(source)
            if image_warnings:
                result["warnings"] = image_warnings
            clear_scene()
            import_model(source)
            objects = [obj for obj in bpy.context.scene.objects if obj.type in {"MESH", "ARMATURE", "EMPTY"}]
            if not any(obj.type == "MESH" for obj in objects):
                raise RuntimeError("import produced no mesh object")
            export_glb(out)
            if not out.is_file() or out.stat().st_size < 20:
                raise RuntimeError("Blender did not produce a non-empty GLB")
            result.update({"status": "converted", "bytes": out.stat().st_size, "sha256": sha256(out), "objects": len(objects)})
            completed += 1
            print(f"[{number}/{len(records)}] OK {asset_id} -> {out.name} ({out.stat().st_size} bytes)", flush=True)
        except BlockedSourceError as exc:
            result.update({"status": "blocked", "error": str(exc)})
            blocked += 1
            print(f"[{number}/{len(records)}] BLOCKED {asset_id}: {result['error']}", flush=True)
        except Exception as exc:
            result.update({"status": "failed", "error": f"{type(exc).__name__}: {exc}"})
            failed += 1
            print(f"[{number}/{len(records)}] FAIL {asset_id}: {result['error']}", flush=True)
        finally:
            result["seconds"] = round(time.time() - started, 3)
            state["records"][asset_id] = result
            state["updated"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            write_json(progress_path, state)

    state["summary"] = {"total": len(records), "converted": completed, "failed": failed, "blocked": blocked, "pending": len(records) - completed - failed - blocked}
    write_json(progress_path, state)
    print(json.dumps(state["summary"], sort_keys=True))
    return 0 if failed == 0 and blocked == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
