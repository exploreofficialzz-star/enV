// Imports downloaded 3D models (.glb) into the Scene Studio asset library, after checking them.
//
// It inspects each file (can the app load it on a phone with no network? is it rigged? which clips does it have?), checks the licence
// against the manifest's allow-list and the source against training/source-policy.json, and only then (with --write) copies the file
// into public/scene-studio/library/<pack>/, writes <file>.provenance.json beside it and updates apps/shared/scene-studio/asset-manifest.json.
// Without --write nothing is changed: it prints what it found and what it would do.
//
// Example (a pack someone downloaded from the page named in --source-url, licence read by a person on --verified-on):
//   npm run ingest:scene-studio-asset -- --pack quaternius-characters --author Quaternius --license CC0-1.0 \
//     --source-url https://quaternius.com/packs/... --license-proof https://quaternius.com/... --verified-on 2026-12-01 \
//     --source-slug quaternius --signed-off-by "Owner" --signed-off-on 2026-12-01 --rights-note "Pack page says CC0" \
//     --glb incoming/assets/Casual.glb=library/character_casual --glb incoming/assets/Officer.glb=library/character_officer --write
//
// The dates, links and sign-off are claims a person makes about where the files came from; this script records them, it never invents them.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { checkManifest } from "../src/lib/scene-studio/assets.ts";
import { checkProvenance, manifestTextWithPack, planIngest, renderPack } from "../src/lib/scene-studio/asset-ingest.ts";
import { clipCoverage } from "../src/lib/scene-studio/clip-map.ts";
import { looksHumanoid } from "../src/lib/scene-studio/glb-inspect.ts";

const root = new URL("../", import.meta.url).pathname;
const manifestPath = join(root, "apps/shared/scene-studio/asset-manifest.json");
const libraryRoot = join(root, "public/scene-studio/library/");
const policyPath = join(root, "training/source-policy.json");

const USAGE = `Usage: npm run ingest:scene-studio-asset -- [options] --glb <file.glb>=<library/name> [--glb ...]

  --pack <id>             pack to put the files in (an existing pack, or a new one)
  --pack-name <text>      name of the pack (required when the pack is new)
  --author <text>         who made the files
  --license <spdx>        e.g. CC0-1.0, CC-BY-4.0 (must be on the manifest's allow-list)
  --attribution <text>    credit line (required for licences that ask for credit, e.g. CC-BY-4.0)
  --source-url <https>    the page the files were downloaded from
  --license-proof <https> the page or text that states the licence, so someone can re-check it
  --verified-on <date>    the day a person read that licence page (YYYY-MM-DD); never filled in for you
  --source-slug <slug>    the source's key in training/source-policy.json (e.g. quaternius, kenneyassets)
  --signed-off-by <name>  \\
  --signed-off-on <date>   > required when the source is amber in the policy
  --rights-note <text>    /  what was checked
  --tags <a,b,c>          tags for files not already listed in the pack
  --write                 really import (without it nothing is changed)
`;

let parsed;
try {
  parsed = parseArgs({
    options: {
      pack: { type: "string" },
      "pack-name": { type: "string" },
      author: { type: "string" },
      license: { type: "string" },
      attribution: { type: "string" },
      "source-url": { type: "string" },
      "license-proof": { type: "string" },
      "verified-on": { type: "string" },
      "source-slug": { type: "string" },
      "signed-off-by": { type: "string" },
      "signed-off-on": { type: "string" },
      "rights-note": { type: "string" },
      tags: { type: "string" },
      glb: { type: "string", multiple: true },
      write: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
    allowPositionals: false,
  });
} catch (e) {
  console.error(`${e instanceof Error ? e.message : String(e)}\n\n${USAGE}`);
  process.exit(2);
}
const v = parsed.values;
if (v.help) {
  console.log(USAGE);
  process.exit(0);
}
const missing = ["pack", "author", "license", "source-url", "license-proof", "verified-on", "source-slug"].filter((k) => !v[k]);
if (missing.length || !v.glb?.length) {
  console.error(`Missing: ${[...missing.map((m) => `--${m}`), ...(v.glb?.length ? [] : ["--glb"])].join(", ")}\n\n${USAGE}`);
  process.exit(2);
}

const manifestText = readFileSync(manifestPath, "utf8");
const manifest = JSON.parse(manifestText);
const policy = JSON.parse(readFileSync(policyPath, "utf8"));
const tags = (v.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean);

const items = [];
for (const spec of v.glb) {
  const cut = spec.lastIndexOf("=");
  const path = cut > 0 ? spec.slice(0, cut) : spec;
  const id = cut > 0 ? spec.slice(cut + 1) : "";
  if (!id) {
    console.error(`--glb needs the form <file.glb>=<library/name>, got "${spec}".`);
    process.exit(2);
  }
  if (!existsSync(path) || !statSync(path).isFile()) {
    console.error(`File not found: ${path}`);
    process.exit(2);
  }
  const data = new Uint8Array(readFileSync(path));
  items.push({ data, sha256: createHash("sha256").update(data).digest("hex"), id, tags, path });
}

const plan = planIngest(
  manifest,
  items,
  {
    packId: v.pack,
    packName: v["pack-name"],
    author: v.author,
    license: v.license,
    sourceUrl: v["source-url"],
    licenseProof: v["license-proof"],
    verifiedOn: v["verified-on"],
    attribution: v.attribution,
    sourceSlug: v["source-slug"],
    rightsStatus: policy.strictest_by_slug?.[v["source-slug"]],
    signedOffBy: v["signed-off-by"],
    signedOffOn: v["signed-off-on"],
    rightsNote: v["rights-note"],
    ingestedOn: new Date().toISOString().slice(0, 10),
  },
  {
    inspectFile(relativePath) {
      const full = join(libraryRoot, relativePath);
      if (!existsSync(full)) return null;
      const data = readFileSync(full);
      return { sha256: createHash("sha256").update(data).digest("hex"), bytes: data.byteLength };
    },
  },
);

// what was found
plan.reports.forEach((r, i) => {
  const item = items[i];
  const cover = clipCoverage(r.animations.map((a) => a.name));
  console.log(`\n${item.path}  ->  ${item.id}`);
  console.log(`  ${(r.bytes / 1024).toFixed(0)} KB, ${r.triangles.toLocaleString("en-US")} triangles, ${r.counts.meshes} mesh(es), ${r.counts.textures} texture(s), ${r.generator ?? "unknown tool"}`);
  console.log(`  skeleton: ${r.joints > 0 ? `${r.joints} joints${looksHumanoid(r.jointNames) ? " (humanoid names)" : ""}` : "none"}`);
  console.log(`  clips in file: ${r.animations.length ? r.animations.map((a) => `${a.name} (${a.seconds}s)`).join(", ") : "none"}`);
  if (r.animations.length) console.log(`  engine clips covered: ${Object.entries(cover.found).map(([k, n]) => `${k}=${n}`).join(", ") || "none"}${cover.missing.length ? `; missing (play Idle): ${cover.missing.join(", ")}` : ""}`);
});
for (const w of plan.warnings) console.log(`\n  warning: ${w}`);
if (plan.problems.length) {
  console.error("\nNot imported. These must be fixed first:");
  for (const p of plan.problems) console.error(`  - ${p}`);
  console.error("\nNothing was written.");
  process.exit(1);
}

const packBlock = renderPack(plan.pack).join("\n");
const nextText = manifestTextWithPack(manifestText, plan.pack);
if (!v.write) {
  console.log(`\nDry run: the files pass. With --write this would store ${plan.files.map((f) => `public/scene-studio/library/${f}`).join(", ")}, add a .provenance.json beside each, and set this in the manifest:\n\n${packBlock}\n\nRun again with --write to import.`);
  process.exit(0);
}
if (nextText === undefined) {
  console.error(`\nThe manifest is not laid out the way this script edits it. Nothing was written. Replace the "${plan.pack.id}" pack in apps/shared/scene-studio/asset-manifest.json by hand with:\n\n${packBlock}`);
  process.exit(1);
}

for (const [i, file] of plan.files.entries()) {
  const full = join(libraryRoot, file);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, items[i].data);
  writeFileSync(`${full}.provenance.json`, `${JSON.stringify(plan.provenance[i], null, 2)}\n`);
}
writeFileSync(manifestPath, nextText);

// check the result from disk, the way the build will
const after = JSON.parse(readFileSync(manifestPath, "utf8"));
const problems = [
  ...checkManifest(after, {
    inspectFile(relativePath) {
      const full = join(libraryRoot, relativePath);
      if (!existsSync(full)) return null;
      const data = readFileSync(full);
      return { sha256: createHash("sha256").update(data).digest("hex"), bytes: data.byteLength };
    },
  }),
  ...checkProvenance(after, (file) => {
    const full = join(libraryRoot, `${file}.provenance.json`);
    return existsSync(full) ? JSON.parse(readFileSync(full, "utf8")) : null;
  }),
];
if (problems.length) {
  console.error("\nImported, but the check that the build runs found problems:");
  for (const p of problems) console.error(`  - ${[p.pack, p.asset].filter(Boolean).join(" / ")}: ${p.message}`);
  process.exit(1);
}
console.log(`\nImported ${plan.files.length} file(s) into pack "${plan.pack.id}". Scenes can now use: ${plan.pack.assets.map((a) => a.id).join(", ")}.`);
if (plan.pack.attribution) console.log(`Credits will include: ${plan.pack.attribution}`);
console.log("Next: npm run check:scene-studio-assets, then look at the model in the 3D preview before shipping (the library's looks and clip names were checked here only by reading the file).");
