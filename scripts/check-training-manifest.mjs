// Checks the training pool: the source policy built from the research, and every record in training/manifest/*.jsonl.
//
//   node --experimental-strip-types scripts/check-training-manifest.mjs [--contracts C-1,C-2] [--purpose scene-understanding] [--noncommercial] [--show-rejected]
//
// Exit 1 when training/source-policy.json is damaged, or any record in training/manifest/accepted*.jsonl fails the gate.
// Records in other files (for example candidates.jsonl) are only reported, so a person can see what is waiting and why.
// An empty pool is fine: nothing has been approved yet. The gate is src/lib/scene-studio/training-rights.ts (section K of the research).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { attributionNotice, checkTrainingBatch } from "../src/lib/scene-studio/training-rights.ts";

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};
const flag = (name) => args.includes(`--${name}`);
let failed = false;
const fail = (message) => {
  failed = true;
  console.error(`FAIL  ${message}`);
};

const policyPath = "training/source-policy.json";
if (!existsSync(policyPath)) {
  fail(`${policyPath} is missing. Build it: python3 training/tools/build_source_policy.py`);
  process.exit(1);
}
const policy = JSON.parse(readFileSync(policyPath, "utf8"));
const statuses = new Set(["green", "amber", "discovery", "contract", "red"]);
if (!Array.isArray(policy.entries) || policy.entries.length < 100) fail("the source policy has fewer than 100 entries");
for (const [i, e] of (policy.entries ?? []).entries()) {
  if (e.number !== i + 1) fail(`source entry ${i + 1} has number ${e.number}`);
  if (!statuses.has(e.status)) fail(`source ${e.name} has status ${e.status}`);
}
console.log(`source policy: ${policy.entries.length} sources, snapshot ${policy.snapshot} (${Object.entries(policy.counts).map(([k, v]) => `${k} ${v}`).join(", ")})`);

const dir = "training/manifest";
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".jsonl")) : [];
const options = {
  policy,
  contracts: (option("contracts") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  purpose: option("purpose") ?? "scene-understanding",
  commercial: !flag("noncommercial"),
};
let total = 0;
const allAccepted = [];
for (const f of files) {
  const rows = readFileSync(join(dir, f), "utf8").split("\n").filter((l) => l.trim() !== "");
  const records = [];
  for (const [i, line] of rows.entries()) {
    try {
      records.push(JSON.parse(line));
    } catch {
      fail(`${f}:${i + 1} is not valid JSON`);
    }
  }
  const batch = checkTrainingBatch(records, options);
  total += records.length;
  const pool = /^accepted/.test(f);
  console.log(`${f}: ${records.length} records, ${batch.accepted.length} pass the gate, ${batch.rejected.length} refused${pool ? " (this is the pool: none may be refused)" : ""}`);
  if (pool) {
    for (const r of batch.rejected) fail(`${f}: ${r.reasons.join(" | ")}`);
    allAccepted.push(...batch.accepted);
  } else if (flag("show-rejected")) for (const r of batch.rejected) console.log(`   refused: ${r.reasons.join(" | ")}`);
  for (const w of batch.warnings) console.log(`   note: ${w}`);
}
if (total === 0) console.log("training pool: empty. Nothing has been approved for training yet.");
else console.log(`credit lines to publish with a model: ${attributionNotice(allAccepted).length}`);
process.exit(failed ? 1 : 0);
