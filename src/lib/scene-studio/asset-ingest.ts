/**
 * The import gate for downloaded 3D models: decides whether a .glb may enter the asset library, and writes the manifest entry and the
 * record of where it came from.
 *
 * A file passes only when ALL of these hold (each failure says why in plain words):
 *   - it is a sound GLB the engine can load on a phone with nothing downloaded (`glb-inspect.ts`: no Draco/meshopt/Basis, nothing
 *     outside the file, at least one mesh)
 *   - a model tagged person / human / rigged really has a skeleton and at least one animation clip
 *   - its licence is on the manifest's allow-list and the same as its pack's
 *   - its source is in `training/source-policy.json`: green passes; amber (a pack-by-pack licence, such as Quaternius, or
 *     per-asset licences, such as the Khronos samples) needs a named person's sign-off recorded; red, contract and discovery
 *     sources are refused
 *   - the resulting manifest still passes `checkManifest`, the same gate `npm run check:scene-studio-assets` runs
 *
 * Nothing here decides the law: "verified on" and "signed off by" are claims by a person, recorded so they can be re-checked.
 * Pure (bytes and records in, plan out); the script `scripts/ingest-scene-studio-asset.mjs` does the file reading and writing.
 */
import { checkManifest } from "./assets.ts";
import type { AssetKind, AssetManifest, AssetPack, LibraryAsset, ManifestEnv, ManifestProblem } from "./assets.ts";
import { clipCoverage } from "./clip-map.ts";
import { inspectGlb, looksHumanoid } from "./glb-inspect.ts";
import type { GlbReport } from "./glb-inspect.ts";
import { CLIP_NAMES } from "./character-poses.ts";

export type RightsStatus = "green" | "amber" | "red" | "contract" | "discovery";
export const RIGHTS_STATUSES: readonly string[] = ["green", "amber", "red", "contract", "discovery"];

/** One file to import. */
export interface IngestItem {
  /** The bytes of the .glb. */
  data: Uint8Array;
  sha256: string;
  /** The name scenes use, e.g. "library/character_casual". */
  id: string;
  /** Used when the asset is not already listed in the pack. */
  tags: string[];
}

/** What a person tells the gate about where the files came from. */
export interface IngestRequest {
  packId: string;
  /** Needed only when the pack does not exist yet. */
  packName?: string;
  author: string;
  /** SPDX id, e.g. "CC0-1.0". */
  license: string;
  /** An https link to the page the files were downloaded from. */
  sourceUrl: string;
  /** An https link to the licence text or the page that states the licence, so someone can re-check it. */
  licenseProof: string;
  /** The day a person looked at that page (YYYY-MM-DD). Never defaulted: it is a claim someone makes. */
  verifiedOn: string;
  attribution?: string;
  /** Key into `strictest_by_slug` of training/source-policy.json. */
  sourceSlug: string;
  /** That source's status, looked up by the caller; undefined when the slug is not in the policy. */
  rightsStatus: RightsStatus | undefined;
  signedOffBy?: string;
  signedOffOn?: string;
  rightsNote?: string;
  /** Today's date, recorded as the import day. */
  ingestedOn: string;
}

/** The record stored next to each bundled file (`<file>.provenance.json`). */
export interface Provenance {
  asset: string;
  file: string;
  sha256: string;
  bytes: number;
  packId: string;
  author: string;
  license: string;
  sourceUrl: string;
  licenseProof: string;
  verifiedOn: string;
  sourceSlug: string;
  rightsStatus: RightsStatus;
  signedOffBy?: string;
  signedOffOn?: string;
  rightsNote?: string;
  ingestedOn: string;
  inspected: { triangles: number; joints: number; animations: string[]; generator?: string; copyright?: string };
}

export interface IngestResult {
  /** Anything here blocks the import; nothing may be written. */
  problems: string[];
  warnings: string[];
  /** One inspection report per item, in order. */
  reports: GlbReport[];
  /** The pack as it will be after the import. Absent when the request is too broken to build one. */
  pack?: AssetPack;
  manifest?: AssetManifest;
  provenance: Provenance[];
  /** Path (relative to the library folder) each item's bytes must be stored at. */
  files: string[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ASSET_ID = /^library\/[a-z0-9][a-z0-9_]*$/;
const PACK_ID = /^[a-z0-9][a-z0-9-]*$/;
const SHA256 = /^[0-9a-f]{64}$/;
const RIG_TAGS = ["person", "human", "character", "rigged"];

function isRealDate(s: string): boolean {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Decides an import. Never writes anything and never throws on bad input. */
export function planIngest(manifest: AssetManifest, items: readonly IngestItem[], req: IngestRequest, env: ManifestEnv = {}): IngestResult {
  const result: IngestResult = { problems: [], warnings: [], reports: [], provenance: [], files: [] };
  const fail = (m: string) => result.problems.push(m);
  const warn = (m: string) => result.warnings.push(m);

  if (items.length === 0) fail("No files to import.");
  if (!PACK_ID.test(req.packId)) fail(`Pack id "${req.packId}" must be lower-case letters, digits and hyphens, e.g. "quaternius-characters".`);
  if (!req.author.trim()) fail("Say who made the files (author).");
  if (!/^https:\/\//.test(req.sourceUrl)) fail("sourceUrl must be an https link to the page the files were downloaded from.");
  if (!/^https:\/\//.test(req.licenseProof)) fail("licenseProof must be an https link to the licence text or the page that states it, so someone can re-check it.");
  if (!isRealDate(req.verifiedOn)) fail("verifiedOn must be the day a person checked the licence page, written YYYY-MM-DD. It is never filled in automatically.");
  if (!isRealDate(req.ingestedOn)) fail("ingestedOn must be a date written YYYY-MM-DD.");
  if (!manifest.licenseAllowlist.includes(req.license)) fail(`Licence "${req.license}" is not on the allow-list (${manifest.licenseAllowlist.join(", ")}).`);
  if (manifest.attributionRequired.includes(req.license) && !req.attribution?.trim()) fail(`Licence ${req.license} requires attribution text (say who must be credited and how).`);

  // rights: the source policy decides who may sign off
  if (req.rightsStatus === undefined) fail(`Source "${req.sourceSlug}" is not in training/source-policy.json. Add it there first (npm run build:source-policy), so its rights are recorded.`);
  else if (!RIGHTS_STATUSES.includes(req.rightsStatus)) fail(`Unknown rights status "${String(req.rightsStatus)}".`);
  else if (req.rightsStatus === "amber") {
    if (!req.signedOffBy?.trim() || !req.signedOffOn || !isRealDate(req.signedOffOn) || !req.rightsNote?.trim()) {
      fail(`Source "${req.sourceSlug}" is amber in training/source-policy.json (conditional: the licence depends on the pack or the file). A person must check this pack's own licence page and record who signed off (signedOffBy), the day (signedOffOn, YYYY-MM-DD) and what was checked (rightsNote).`);
    }
  } else if (req.rightsStatus !== "green") {
    fail(`Source "${req.sourceSlug}" is ${req.rightsStatus} in training/source-policy.json, which does not clear files for the library. Change the policy first if that is wrong.`);
  }

  const existing = manifest.packs.find((p) => p.id === req.packId);
  if (existing && existing.license !== req.license) fail(`Pack "${req.packId}" is ${existing.license}; these files are ${req.license}. Files with a different licence go in their own pack.`);
  if (!existing && !req.packName?.trim()) fail(`Pack "${req.packId}" does not exist yet: give it a name (packName) so it is listed properly.`);

  // each file
  const entries: LibraryAsset[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const report = inspectGlb(item.data);
    result.reports.push(report);
    const label = item.id;
    if (!ASSET_ID.test(item.id)) fail(`Asset id "${item.id}" must look like library/name_with_underscores (lower case).`);
    if (seen.has(item.id)) fail(`Asset id "${item.id}" appears twice in this import.`);
    seen.add(item.id);
    if (!SHA256.test(item.sha256)) fail(`${label}: the sha256 is not 64 hex characters.`);
    for (const p of report.problems) fail(`${label}: ${p}`);
    for (const w of report.warnings) warn(`${label}: ${w}`);
    const elsewhere = manifest.packs.find((p) => p.id !== req.packId && p.assets.some((a) => a.id === item.id));
    if (elsewhere) fail(`${label}: that name already belongs to pack "${elsewhere.id}".`);

    const listed = existing?.assets.find((a) => a.id === item.id);
    const tags = listed?.tags ?? item.tags;
    if (tags.length === 0) warn(`${label}: no tags, so the AI instructions cannot say what this model is. Add some (--tags).`);
    const rigged = tags.some((t) => RIG_TAGS.includes(t));
    if (rigged && report.ok) {
      if (report.counts.skins === 0) fail(`${label}: tagged ${tags.filter((t) => RIG_TAGS.includes(t)).join("/")} but the file has no skeleton, so no body clip can play. Download the rigged version.`);
      else if (report.animations.length === 0) fail(`${label}: tagged ${tags.filter((t) => RIG_TAGS.includes(t)).join("/")} but the file has no animation clips, so it would stay in a T-pose.`);
      else if (!looksHumanoid(report.jointNames)) warn(`${label}: the skeleton's joint names do not look like a person's (${report.jointNames.slice(0, 4).join(", ")} ...); check this is the right model.`);
    }
    const coverage = clipCoverage(report.animations.map((a) => a.name));
    if (report.animations.length > 0 && Object.keys(coverage.found).length === 0) {
      warn(`${label}: none of its clip names (${report.animations.map((a) => a.name).join(", ")}) means one of ${CLIP_NAMES.join(", ")}, so a scene's "clip" cannot pick them. Rename the clips in the file (Blender: Action Editor) or name them in the scene exactly.`);
    } else if (coverage.missing.length > 0 && rigged) {
      warn(`${label}: no clip for ${coverage.missing.join(", ")}; those play Idle instead.`);
    }

    const fileName = `${item.id.slice("library/".length)}.glb`;
    const file = `${req.packId}/${fileName}`;
    result.files.push(file);
    const entry: LibraryAsset = { id: item.id, kind: "model" as AssetKind, file, sha256: item.sha256, bytes: item.data.byteLength, tags: [...tags] };
    const clips = CLIP_NAMES.filter((c) => coverage.found[c] !== undefined);
    if (clips.length > 0) entry.clips = clips;
    entries.push(entry);
    result.provenance.push({
      asset: item.id,
      file,
      sha256: item.sha256,
      bytes: item.data.byteLength,
      packId: req.packId,
      author: req.author,
      license: req.license,
      sourceUrl: req.sourceUrl,
      licenseProof: req.licenseProof,
      verifiedOn: req.verifiedOn,
      sourceSlug: req.sourceSlug,
      rightsStatus: (req.rightsStatus ?? "discovery") as RightsStatus,
      ...(req.signedOffBy ? { signedOffBy: req.signedOffBy } : {}),
      ...(req.signedOffOn ? { signedOffOn: req.signedOffOn } : {}),
      ...(req.rightsNote ? { rightsNote: req.rightsNote } : {}),
      ingestedOn: req.ingestedOn,
      inspected: {
        triangles: report.triangles,
        joints: report.joints,
        animations: report.animations.map((a) => a.name),
        ...(report.generator ? { generator: report.generator } : {}),
        ...(report.copyright ? { copyright: report.copyright } : {}),
      },
    });
  }

  // the pack after the import. A bundled pack needs a file for every asset it lists, so a planned pack can only be switched to bundled
  // by an import that covers all of its assets.
  if (items.length > 0 && PACK_ID.test(req.packId)) {
    const base: AssetPack = existing
      ? { ...existing, assets: [...existing.assets] }
      : { id: req.packId, name: (req.packName ?? "").trim(), author: req.author, source: req.sourceUrl, license: req.license, status: "planned", assets: [] };
    for (const entry of entries) {
      const at = base.assets.findIndex((a) => a.id === entry.id);
      if (at >= 0) base.assets[at] = entry;
      else base.assets.push(entry);
    }
    const unfilled = base.assets.filter((a) => !entries.some((e) => e.id === a.id) && !(existing?.status === "bundled" && a.file));
    if (unfilled.length > 0) {
      fail(`Pack "${req.packId}" also lists ${unfilled.map((a) => a.id).join(", ")}, which have no file yet. A bundled pack needs a file for every asset: import them in the same run, or put these files in a new pack.`);
    }
    const next: AssetPack = {
      ...base,
      ...(manifest.attributionRequired.includes(req.license) && req.attribution?.trim() ? { attribution: req.attribution.trim() } : existing?.attribution ? { attribution: existing.attribution } : {}),
      status: "bundled",
      licenseProof: req.licenseProof,
      verifiedOn: req.verifiedOn,
    };
    result.pack = next;
    result.manifest = { ...manifest, packs: existing ? manifest.packs.map((p) => (p.id === req.packId ? next : p)) : [...manifest.packs, next] };
    if (unfilled.length === 0) {
      const files = new Map(entries.map((e) => [e.file as string, { sha256: e.sha256 as string, bytes: e.bytes as number }]));
      const gate: ManifestProblem[] = checkManifest(result.manifest, { inspectFile: (path) => files.get(path) ?? env.inspectFile?.(path) ?? null });
      for (const p of gate) fail(`Manifest check: ${[p.pack, p.asset].filter(Boolean).join(" / ")}: ${p.message}`);
    }
  }
  return result;
}

/** Problems with the provenance records of a manifest's bundled assets. Used by `npm run check:scene-studio-assets`. */
export function checkProvenance(manifest: AssetManifest, read: (file: string) => Provenance | null): ManifestProblem[] {
  const problems: ManifestProblem[] = [];
  for (const pack of manifest.packs) {
    if (pack.status !== "bundled") continue;
    for (const a of pack.assets) {
      if (!a.file) continue;
      const add = (message: string) => problems.push({ pack: pack.id, asset: a.id, message });
      const p = read(a.file);
      if (!p) {
        add(`No provenance record (${a.file}.provenance.json). Import files with scripts/ingest-scene-studio-asset.mjs so their source and rights are recorded.`);
        continue;
      }
      if (p.asset !== a.id) add(`The provenance record is for "${p.asset}", not this asset.`);
      if (p.sha256 !== a.sha256) add("The provenance record was made for a different file (sha256 differs).");
      if (p.license !== pack.license) add(`The provenance record says ${p.license} but the pack says ${pack.license}.`);
      if (!RIGHTS_STATUSES.includes(p.rightsStatus)) add(`Unknown rights status "${String(p.rightsStatus)}".`);
      else if (p.rightsStatus === "amber" && (!p.signedOffBy?.trim() || !p.signedOffOn || !p.rightsNote?.trim())) add("The source is amber but nobody has signed it off (signedOffBy, signedOffOn, rightsNote).");
      else if (p.rightsStatus !== "green" && p.rightsStatus !== "amber") add(`The source is ${p.rightsStatus}, which does not clear files for the library.`);
      if (!/^https:\/\//.test(p.licenseProof) || !isRealDate(p.verifiedOn)) add("The provenance record needs a licenseProof link and a verifiedOn date.");
    }
  }
  return problems;
}

// ---- manifest text ---------------------------------------------------------------------------------------------------------------

const q = (v: string) => JSON.stringify(v);
const strList = (v: readonly string[]) => `[${v.map(q).join(", ")}]`;

/** One asset on one line, in the manifest's own style. */
export function renderAsset(a: LibraryAsset): string {
  const parts = [`"id": ${q(a.id)}`, `"kind": ${q(a.kind)}`];
  if (a.file !== undefined) parts.push(`"file": ${q(a.file)}`);
  if (a.sha256 !== undefined) parts.push(`"sha256": ${q(a.sha256)}`);
  if (a.bytes !== undefined) parts.push(`"bytes": ${a.bytes}`);
  parts.push(`"tags": ${strList(a.tags)}`);
  if (a.clips !== undefined) parts.push(`"clips": ${strList(a.clips)}`);
  return `{ ${parts.join(", ")} }`;
}

/** A pack as the lines the manifest file uses (four-space indent, no trailing comma). */
export function renderPack(p: AssetPack): string[] {
  const lines = ["    {", `      "id": ${q(p.id)},`, `      "name": ${q(p.name)},`, `      "author": ${q(p.author)},`, `      "source": ${q(p.source)},`, `      "license": ${q(p.license)},`];
  if (p.attribution !== undefined) lines.push(`      "attribution": ${q(p.attribution)},`);
  lines.push(`      "status": ${q(p.status)},`);
  if (p.licenseProof !== undefined) lines.push(`      "licenseProof": ${q(p.licenseProof)},`);
  if (p.verifiedOn !== undefined) lines.push(`      "verifiedOn": ${q(p.verifiedOn)},`);
  lines.push('      "assets": [');
  p.assets.forEach((a, i) => lines.push(`        ${renderAsset(a)}${i < p.assets.length - 1 ? "," : ""}`));
  lines.push("      ]", "    }");
  return lines;
}

/**
 * The manifest text with one pack replaced (or added at the end), every other line untouched. Returns undefined when the file is not
 * laid out the way this expects (four-space pack objects inside a "packs" array); the caller then prints the pack for pasting.
 */
export function manifestTextWithPack(text: string, pack: AssetPack): string | undefined {
  const lines = text.split("\n");
  const starts: number[] = [];
  lines.forEach((l, i) => {
    if (l === "    {") starts.push(i);
  });
  const blocks = starts.map((s) => {
    let e = s + 1;
    while (e < lines.length && lines[e] !== "    }" && lines[e] !== "    },") e++;
    return { start: s, end: e };
  });
  if (blocks.some((b) => b.end >= lines.length)) return undefined;
  const at = blocks.findIndex((b) => lines[b.start + 1] === `      "id": ${q(pack.id)},`);
  const rendered = renderPack(pack);
  if (at >= 0) {
    const b = blocks[at] as { start: number; end: number };
    const comma = lines[b.end] === "    }," ? "," : "";
    const copy = [...lines];
    copy.splice(b.start, b.end - b.start + 1, ...rendered.slice(0, -1), `    }${comma}`);
    return copy.join("\n");
  }
  const last = blocks[blocks.length - 1];
  if (!last || lines[last.end] !== "    }") return undefined;
  const copy = [...lines];
  copy[last.end] = "    },";
  copy.splice(last.end + 1, 0, ...rendered);
  return copy.join("\n");
}
