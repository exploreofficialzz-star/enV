// Prints which Viewer Check findings the Director's scenes get, and how often, by rule.
//   node --experimental-strip-types scripts/report-director-viewer.mjs [count] [seed]
// The 12 hand-written descriptions are always included; `count` more are generated (default 300).
import { checkSpread, tally } from "../src/lib/scene-studio/director-viewer-support.ts";

const count = Number(process.argv[2] ?? 300);
const seed = process.argv[3] === undefined ? undefined : Number(process.argv[3]);
const { hand, generated } = await checkSpread(count, seed);

function show(title, results) {
  const t = tally(results);
  console.log(`\n${title}: ${t.scenes} scenes checked, ${t.scenesWithFlags} with a flag, ${t.scenesWithTips} with a tip, most tips on one scene ${t.mostTips}`);
  for (const r of t.byRule) console.log(`  ${r.severity.padEnd(4)} ${r.law.padEnd(4)} ${r.id.padEnd(16)} ${String(r.scenes).padStart(4)} scenes`);
  for (const w of t.worst.filter((x) => x.findings.length > 0)) console.log(`  e.g. ${JSON.stringify(w.prompt.slice(0, 90))} -> ${w.findings.map((f) => `${f.id}@${f.at ?? "-"}`).join(", ")}`);
}

show("hand-written", hand);
show("generated", generated);
