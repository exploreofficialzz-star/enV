#!/usr/bin/env node
/** Validate converted Scene Studio GLBs and write a compact conversion report. */
import { existsSync, readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { inspectGlb } from "../src/lib/scene-studio/glb-inspect.ts";

const root = resolve(process.cwd());
const progressPath = resolve(process.env.SCENE_STUDIO_CONVERSION_PROGRESS ?? "training/data/env-assets/converted/conversion-progress.json");
const jsonPath = resolve(process.env.SCENE_STUDIO_CONVERSION_REPORT ?? "docs/scene-studio/asset-conversion-report.json");
const markdownPath = jsonPath.replace(/\.json$/u, ".md");
const progress = JSON.parse(readFileSync(progressPath, "utf8"));
const records = Object.values(progress.records ?? {});
const batchOf = (record) => (String(record.source ?? "").match(/[/\\]batch(\d+)[/\\]/u)?.[1] ?? "unknown");
const formatOf = (record) => String(record.source ?? "").split(".").pop()?.toLowerCase() || "unknown";
const relativeSource = (record) => record.source ? relative(root, record.source) : null;
const counts = (rows) => rows.reduce((out, row) => {
  const batch = batchOf(row); const format = formatOf(row);
  out.total += 1;
  out.byBatch[batch] ??= { total: 0, converted: 0, failed: 0, blocked: 0, pending: 0 };
  out.byFormat[format] ??= { total: 0, converted: 0, failed: 0, blocked: 0, pending: 0 };
  for (const bucket of [out.byBatch[batch], out.byFormat[format]]) { bucket.total += 1; bucket[row.status] = (bucket[row.status] ?? 0) + 1; }
  out[row.status] = (out[row.status] ?? 0) + 1;
  return out;
}, { total: 0, converted: 0, failed: 0, blocked: 0, pending: 0, byBatch: {}, byFormat: {} });

const validation = [];
for (const record of records) {
  const output = resolve(record.output);
  if (!existsSync(output)) continue;
  const report = inspectGlb(new Uint8Array(readFileSync(output)));
  validation.push({ id: record.id, status: report.ok ? "valid" : "invalid", bytes: statSync(output).size, problems: report.problems, warnings: report.warnings, externalUris: report.externalUris, extensionsRequired: report.extensionsRequired, meshes: report.counts.meshes, triangles: report.triangles });
}
const invalid = validation.filter((row) => row.status === "invalid");
const summary = counts(records);
const blocked = records.filter((row) => row.status === "blocked").map((row) => ({ id: row.id, batch: batchOf(row), format: formatOf(row), source: relativeSource(row), error: row.error }));
const failed = records.filter((row) => row.status === "failed").map((row) => ({ id: row.id, batch: batchOf(row), format: formatOf(row), source: relativeSource(row), error: row.error }));
const conversionWarnings = records.filter((row) => Array.isArray(row.warnings) && row.warnings.length > 0).map((row) => ({ id: row.id, source: relativeSource(row), warnings: row.warnings }));
const report = {
  version: 1,
  source: "enV-assets assets-v1.0.0",
  progressUpdated: progress.updated ?? null,
  total: records.length,
  counts: summary,
  validation: { converted: validation.length, valid: validation.length - invalid.length, invalid: invalid.length, invalidRecords: invalid },
  blocked,
  failed,
  conversionWarnings,
};
mkdirSync(dirname(jsonPath), { recursive: true });
writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
const lines = [
  "# Scene Studio asset conversion report",
  "",
  `Source: ${report.source}. This report describes the build-time conversion only; raw source files and GLB payloads are intentionally not committed.`,
  "",
  "## Result",
  "",
  `- Audited records: **${report.total}**`,
  `- Converted records: **${summary.converted}**; produced outputs: **${validation.length}**; structurally valid outputs: **${report.validation.valid}**; invalid: **${report.validation.invalid}**`,
  `- Blocked: **${summary.blocked}**; conversion errors: **${summary.failed}**; pending: **${summary.pending}**`,
  "",
  "## Counts by batch",
  "",
  "| Batch | Total | Converted | Blocked | Failed | Pending |",
  "| --- | ---: | ---: | ---: | ---: | ---: |",
  ...Object.entries(summary.byBatch).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([key, value]) => `| ${key} | ${value.total} | ${value.converted} | ${value.blocked} | ${value.failed} | ${value.pending} |`),
  "",
  "## Counts by source format",
  "",
  "| Format | Total | Converted | Blocked | Failed | Pending |",
  "| --- | ---: | ---: | ---: | ---: | ---: |",
  ...Object.entries(summary.byFormat).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `| ${key} | ${value.total} | ${value.converted} | ${value.blocked} | ${value.failed} | ${value.pending} |`),
  "",
  "## Blocked records",
  "",
  blocked.length ? "The following source records were not converted because their supplied source files are incomplete. No replacement geometry was invented." : "None.",
  "",
  ...blocked.map((row) => `- \`${row.id}\` — ${row.error} (${row.source})`),
  "",
  "## Validation",
  "",
  "Every produced GLB was checked with `src/lib/scene-studio/glb-inspect.ts` for GLB 2.0 structure, embedded resources, unsupported required extensions, and mesh presence.",
  "",
  invalid.length ? `Invalid outputs: ${invalid.map((row) => `\`${row.id}\``).join(", ")}` : "All produced GLBs passed the structural validator.",
  "",
  "## Non-blocking source warnings",
  "",
  ...(conversionWarnings.length ? conversionWarnings.flatMap((row) => row.warnings.map((warning) => `- \`${row.id}\` — ${warning} (${row.source})`)) : ["None."]),
];
writeFileSync(markdownPath, `${lines.join("\n").replace(/\n+$/u, "")}\n`);
console.log(JSON.stringify({ jsonPath, markdownPath, counts: summary, validation: report.validation }, null, 2));
if (invalid.length) process.exitCode = 1;
