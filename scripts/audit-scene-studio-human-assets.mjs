#!/usr/bin/env node
/**
 * Inspect every bundled Scene Studio human GLB using the same pure parsers as the app.
 * The report records facts from checked-in model files and never guesses material semantics.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectGlb } from "../src/lib/scene-studio/glb-inspect.ts";
import { bindSkeletonFromGlb, prepareHumanoid } from "../src/lib/scene-studio/humanoid-retarget.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = resolve(root, process.env.ENV_SCENE_STUDIO_HUMAN_AUDIT_DIR ?? "artifacts/scene-studio-human-asset-audit");
const assets = Array.from({ length: 6 }, (_, index) => {
  const number = String(index + 1).padStart(2, "0");
  return {
    id: "library/people_human_" + number,
    path: "training/data/env-assets/converted/people_human_" + number + ".glb",
  };
});

const rows = [];
for (const asset of assets) {
  const filePath = resolve(root, asset.path);
  const bytes = new Uint8Array(await readFile(filePath));
  const report = inspectGlb(bytes);
  const bound = bindSkeletonFromGlb(bytes);
  const prepared = bound.ok ? prepareHumanoid(bound.bind) : { ok: false, reason: bound.reason };
  rows.push({
    id: asset.id,
    path: asset.path,
    bytes: bytes.byteLength,
    validGlb: report.ok,
    problems: report.problems,
    warnings: report.warnings,
    counts: report.counts,
    triangles: report.triangles,
    bounds: report.bounds ?? null,
    skeleton: {
      joints: report.joints,
      names: report.jointNames,
      humanoidMapping: prepared.ok,
      mappingFailure: prepared.ok ? null : prepared.reason,
    },
    animations: report.animations,
    animationChannels: report.animationChannels,
    materials: report.materialDetails,
    materialBindings: report.materialBindings,
    morphTargets: report.morphTargets,
  });
}

for (const row of rows) {
  const hasHairMaterial = row.materials.some((material) => /hair/i.test(material.name));
  const tallEnoughForBody = (row.bounds?.size?.[1] ?? 0) >= 1;
  row.sceneRole = row.validGlb && row.skeleton.humanoidMapping && tallEnoughForBody
    ? "humanoid-body"
    : row.validGlb && row.skeleton.joints === 0 && row.counts.skins === 0 && hasHairMaterial && !tallEnoughForBody
      ? "static-human-component"
      : "unverified-human-asset";
}
const invalid = rows.filter((row) => !row.validGlb);
const output = {
  generatedAt: new Date().toISOString(),
  source: "checked-in GLB files inspected by glb-inspect.ts and humanoid-retarget.ts",
  assets: rows,
};
await mkdir(outputDir, { recursive: true });
const jsonPath = resolve(outputDir, "human-asset-audit.json");
await writeFile(jsonPath, JSON.stringify(output, null, 2) + "\n", "utf8");
const lines = [
  "# Scene Studio bundled human asset audit",
  "",
  "| Asset | Role | GLB valid | Joints | Humanoid mapping | Clips | Materials | Morph targets |",
  "|---|---|---:|---:|---:|---:|---:|---:|",
  ...rows.map((row) => "| " + row.id + " | " + row.sceneRole + " | " + (row.validGlb ? "yes" : "NO") + " | " + row.skeleton.joints + " | " + (row.skeleton.humanoidMapping ? "yes" : "no") + " | " + row.animations.length + " | " + row.materials.length + " | " + row.morphTargets.reduce((n, set) => n + set.names.length, 0) + " |"),
  "",
  "Material names are reported verbatim. They are not treated as skin, hair, shirt or trouser slots unless a reviewed mapping explicitly says so.",
  "",
  "Full report: " + jsonPath,
  "",
];
const markdown = lines.join("\n");
if (process.env.GITHUB_STEP_SUMMARY) {
  await writeFile(process.env.GITHUB_STEP_SUMMARY, markdown + "\n", { flag: "a" });
}
process.stdout.write(markdown);
if (invalid.length) {
  process.stderr.write("\n" + invalid.length + " bundled human GLB file(s) failed structural validation.\n");
  process.exitCode = 1;
}
