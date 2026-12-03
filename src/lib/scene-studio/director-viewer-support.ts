/**
 * Runs the Viewer Check over what the Director makes, the same way the screen does: describe the scene, work out the
 * physics when things fall (the screen bakes it and hands the playback to `viewerCheck`), then check. Used by
 * director-viewer.test.ts and scripts/report-director-viewer.mjs, so the table a person reads and the test that guards it
 * measure the same thing.
 */
import { directScene } from "./director.ts";
import { generateExamples } from "./director-data.ts";
import { HAND_WRITTEN } from "./director-eval.ts";
import { resolveSim } from "./physics-session.ts";
import { viewerCheck } from "./viewer-lint.ts";
import type { ViewerFinding, ViewerReport } from "./viewer-lint.ts";

export interface CheckedPrompt {
  prompt: string;
  ok: boolean;
  report: ViewerReport | null;
  /** The findings, as "id@time" for reading in a failure message. */
  findings: ViewerFinding[];
}

/** One description, from words to a Viewer Check, with the physics worked out first when things fall. */
export async function checkPrompt(prompt: string): Promise<CheckedPrompt> {
  const out = directScene(prompt);
  if (!out.ok || !out.scene) return { prompt, ok: false, report: null, findings: [] };
  const resolution = await resolveSim(out.scene, new Map());
  const report = viewerCheck(resolution.scene, { sim: resolution.playback ?? undefined });
  return { prompt, ok: true, report, findings: report.findings };
}

export interface Tally {
  scenes: number;
  /** How many scenes each check fired on, by check id and severity. */
  byRule: Array<{ id: string; law: string; severity: string; scenes: number }>;
  scenesWithFlags: number;
  scenesWithTips: number;
  /** The most tips on any one scene. */
  mostTips: number;
  worst: CheckedPrompt[];
}

export function tally(results: readonly CheckedPrompt[]): Tally {
  const rules = new Map<string, { id: string; law: string; severity: string; scenes: number }>();
  let flags = 0;
  let tips = 0;
  let most = 0;
  for (const r of results) {
    if (!r.report) continue;
    const seen = new Set<string>();
    for (const f of r.findings) {
      const key = `${f.id}|${f.severity}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const row = rules.get(key) ?? { id: f.id, law: f.law, severity: f.severity, scenes: 0 };
      row.scenes++;
      rules.set(key, row);
    }
    if (r.findings.some((f) => f.severity === "flag")) flags++;
    const t = r.findings.filter((f) => f.severity === "tip").length;
    if (t > 0) tips++;
    most = Math.max(most, t);
  }
  const checked = results.filter((r) => r.report);
  return {
    scenes: checked.length,
    byRule: [...rules.values()].sort((a, b) => b.scenes - a.scenes || a.id.localeCompare(b.id)),
    scenesWithFlags: flags,
    scenesWithTips: tips,
    mostTips: most,
    worst: [...checked].sort((a, b) => b.findings.length - a.findings.length).slice(0, 5),
  };
}

/** The 12 hand-written descriptions plus `count` generated ones (same seed, same list). */
export async function checkSpread(count: number, seed = 20261128): Promise<{ hand: CheckedPrompt[]; generated: CheckedPrompt[] }> {
  const hand: CheckedPrompt[] = [];
  for (const ex of HAND_WRITTEN) hand.push(await checkPrompt(ex.prompt));
  const generated: CheckedPrompt[] = [];
  for (const ex of generateExamples(count, { seed, check: false })) generated.push(await checkPrompt(ex.prompt));
  return { hand, generated };
}
