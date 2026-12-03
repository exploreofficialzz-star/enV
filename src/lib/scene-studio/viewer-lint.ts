/**
 * The Viewer Check: the parts of the attention dossier that a computer can check on a finished scene, in plain words.
 *
 * It reads a validated scene (the same one the paste box and the Director produce) and reports what a viewer is likely to
 * miss: two things landing too close together, too many cuts, a slow or empty start, too many things to follow, long quiet
 * stretches, the same trick used over and over, and speech with captions off. It never changes the scene and it never blocks
 * a render; it is advice. Each finding names the dossier's law (L1 to L15), carries the dossier's evidence grade, and says
 * how to fix it.
 *
 * What it does NOT do, on purpose: it cannot tell whether a face reads at a glance, whether the promise in the opening is paid
 * off, or whether the story ends on a good open question. Those need a person, and `needsPerson` lists them so the screen can
 * show them as questions instead of pretending they were checked. The numbers come from `attention-model.ts` and are priors
 * from the dossier, not measurements of any real audience.
 */
import { createFrameSampler } from "./frame-state.ts";
import type { FrameState } from "./frame-state.ts";
import type { SimPlayback } from "./sim-file.ts";
import type { Scene } from "./types.ts";
import { BLINK_WINDOW, MAX_ACTIVE_ENTITIES, MAX_UNRELATED_CUTS_PER_30S, MIN_PAYLOAD_GAP, deviceClassesNeeded, maxUnrelatedCuts, refreshInterval } from "./attention-model.ts";

export type ViewerSeverity = "flag" | "tip";

export interface ViewerFinding {
  /** Stable name of the check, e.g. "blink-risk". */
  id: string;
  /** The dossier's design law, e.g. "L7". */
  law: string;
  /** `flag` is a rule with solid evidence behind it; `tip` rests on a rule of thumb. */
  severity: ViewerSeverity;
  /** The dossier's evidence grade: A (published research), B (industry figure), C (the author's model). */
  grade: string;
  /** Seconds into the scene, when the finding is about a moment. */
  at?: number;
  message: string;
  fix: string;
}

export interface ViewerPass {
  id: string;
  law: string;
  text: string;
}

export interface ViewerFacts {
  duration: number;
  /** Hard cuts (a shot that starts after time 0). */
  cuts: number;
  /** Moments when something new asks for the viewer's eyes (cuts, speech, words, drawn-in content), with near-simultaneous ones merged. */
  moments: number[];
  /** Most things a viewer has to follow at once, and when that first happened. */
  peakThings: { count: number; at: number };
  /** Longest stretch with nothing new, in seconds. */
  longestQuiet: { from: number; to: number; seconds: number };
  /** How often each kind of device (cut, camera move, text card, motion style, sound) is used. */
  devices: Array<{ kind: string; uses: number }>;
}

export interface ViewerReport {
  findings: ViewerFinding[];
  passed: ViewerPass[];
  /** Checks the dossier asks for that only a person can do. */
  needsPerson: string[];
  /** Reminders from the dossier's ethics section that apply to anything published. */
  reminders: string[];
  facts: ViewerFacts;
  /** Plain notes about what the check could not see (for example "physics is not worked out yet"). */
  notes: string[];
}

export interface ViewerOptions {
  /** The baked physics, when it has been run. Without it a falling object looks still to this check. */
  sim?: SimPlayback;
  /** Samples a second (default 4). */
  rate?: number;
}

const NEEDS_PERSON: readonly string[] = [
  "Show the first frame to someone for a quarter of a second. Can they say who is there and what is happening? (L1, L3)",
  "Is there one clear thing to look at in each shot? (L2)",
  "Is the question the opening asks answered, or at least moved forward, before the end? (L12)",
  "Is any twist set up by at least three beats that point the other way? (L6)",
  "Does it end on an open question the viewer would want answered, not a dead stop? (L5, L15)",
  "With the sound off, does it still make sense? (L13)",
];

const REMINDERS: readonly string[] = [
  "Say it is AI-made when you publish it.",
  "The opening should show what the video really delivers. A hook that is not paid off costs trust.",
  "If it is for children, use fewer cuts and no cliffhanger pressure.",
];

/** Generator content that carries words or a drawing for the viewer to read. */
const TEXT_GENERATORS = new Set(["title", "caption", "lowerThird"]);
const SEEN = 0.05;
/** A person playing one of these is standing or sitting, not doing anything; any other clip (Wave, Talk, Walk, Run, Swim, ...) is movement. */
const RESTING_CLIP = /^(idle|sit|stand)/i;

const r2 = (n: number): number => Math.round(n * 100) / 100;
const sec = (n: number): string => `${r2(n)} s`;

interface Moment {
  t: number;
  what: string;
}

/** Everything that asks for a fresh look: cuts, spoken lines, words appearing, content drawing itself in. */
function momentsOf(scene: Scene): Moment[] {
  const out: Moment[] = [];
  for (const shot of scene.shots) if (shot.start > SEEN) out.push({ t: shot.start, what: "a cut" });
  for (const line of scene.dialogue) out.push({ t: line.start, what: `a line from ${line.speaker}` });
  for (const layer of scene.layers) if (layer.visible && layer.text && layer.text.trim() !== "") out.push({ t: layer.start, what: "some words" });
  for (const o of scene.objects) {
    if (o.type !== "generator" || !o.visible) continue;
    const start = o.params.start;
    out.push({ t: typeof start === "number" ? start : 0, what: o.generator ? `a ${o.generator}` : "drawn content" });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** Things landing within the blink window of each other are one moment, not two. */
function mergeMoments(moments: Moment[]): Moment[] {
  const merged: Moment[] = [];
  for (const m of moments) {
    const last = merged[merged.length - 1];
    if (last && m.t - last.t < BLINK_WINDOW[0]) last.what = last.what === m.what || last.what.includes(m.what) ? last.what : `${last.what} and ${m.what}`;
    else merged.push({ ...m });
  }
  return merged;
}

interface Sample {
  time: number;
  state: FrameState;
  /** Keys of everything the viewer has to follow at this moment. */
  things: Set<string>;
  /** Something new began (an object started moving, appeared, or the camera started to move). */
  fresh: boolean;
  cameraMoving: boolean;
  moving: boolean;
}

function sampleScene(scene: Scene, options: ViewerOptions): Sample[] {
  const fps = scene.settings.fps;
  const rate = Math.max(1, options.rate ?? 4);
  const frames = Math.max(1, Math.round(scene.settings.duration * fps));
  const step = Math.max(1, Math.round(fps / rate));
  const sampler = createFrameSampler(scene, { sim: options.sim });
  const samples: Sample[] = [];
  let prev: Sample | undefined;
  const lastFrame = frames - 1;
  for (let f = 0; f <= lastFrame; f += step) {
    const state = sampler(f);
    const things = new Set<string>();
    let moving = false;
    let fresh = false;
    const shown = (o: FrameState["objects"][number]): boolean => o.visible && o.opacity > SEEN;
    const before = prev ? new Map(prev.state.objects.map((o) => [o.id, o])) : undefined;
    const prevLayers = prev ? new Set(prev.state.layers.map((l) => l.id)) : undefined;
    for (const o of state.objects) {
      if (!shown(o) || o.type === "generator") continue;
      const p = before?.get(o.id);
      const moved = p ? Math.hypot(o.position[0] - p.position[0], o.position[1] - p.position[1], o.position[2] - p.position[2]) > 0.01 || Math.hypot(o.scale[0] - p.scale[0], o.scale[1] - p.scale[1], o.scale[2] - p.scale[2]) > 0.01 : false;
      if (moved || (o.type === "character" && o.clip !== undefined && !RESTING_CLIP.test(o.clip))) moving = true;
      // A person counts on their own. A pile or a crowd of the same kind of thing is read as one group (a rule of thumb).
      if (o.type === "character") things.add(o.id);
      else if (moved) things.add(`group:${o.type}`);
      if (p && !shown(p)) fresh = true;
    }
    let cameraMoving = false;
    if (prev) {
      const a = state.camera;
      const b = prev.state.camera;
      const shift = Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1], a.position[2] - b.position[2]);
      const aim = Math.hypot(a.lookAt[0] - b.lookAt[0], a.lookAt[1] - b.lookAt[1], a.lookAt[2] - b.lookAt[2]);
      // Handheld shake moves the camera a few centimetres every frame; only a real move counts.
      cameraMoving = shift > 0.15 || aim > 0.1 || Math.abs(a.fov - b.fov) > 0.5 || a.shotIndex !== b.shotIndex;
    }
    for (const l of state.layers) if (prevLayers && !prevLayers.has(l.id)) fresh = true;
    if (prev) {
      for (const k of things) if (!prev.things.has(k) && k.startsWith("group:")) fresh = true;
      if (cameraMoving && !prev.cameraMoving) fresh = true;
    }
    const sample: Sample = { time: state.time, state, things, fresh, cameraMoving, moving };
    samples.push(sample);
    prev = sample;
  }
  return samples;
}

function deviceUses(scene: Scene): Array<{ kind: string; uses: number }> {
  const count = new Map<string, number>();
  const add = (kind: string, n = 1): void => {
    if (n > 0) count.set(kind, (count.get(kind) ?? 0) + n);
  };
  add("cut", scene.shots.filter((s) => s.start > SEEN).length);
  const targets = new Set(["camera", ...scene.shots.map((s) => s.id)]);
  add("camera move", scene.animations.filter((a) => targets.has(a.target) && a.keyframes.length >= 2 && new Set(a.keyframes.map((k) => JSON.stringify(k.value))).size >= 2).length);
  add("text card", scene.layers.filter((l) => l.visible && l.text && l.text.trim() !== "").length + scene.objects.filter((o) => o.type === "generator" && o.generator && TEXT_GENERATORS.has(o.generator)).length);
  for (const o of scene.objects) if (o.motion) add(`${o.motion} motion`);
  add("sound", scene.audio.length);
  return [...count.entries()].map(([kind, uses]) => ({ kind, uses })).sort((a, b) => b.uses - a.uses || a.kind.localeCompare(b.kind));
}

export function viewerCheck(scene: Scene, options: ViewerOptions = {}): ViewerReport {
  const findings: ViewerFinding[] = [];
  const passed: ViewerPass[] = [];
  const notes: string[] = [];
  const duration = scene.settings.duration;

  // Falling and bouncing things only move once the physics has been run. Until then "nothing moves" would be a guess, so the two
  // checks that depend on movement are skipped and the note says so.
  const physicsUnknown = !options.sim && scene.objects.some((o) => o.physics?.body === "dynamic");
  if (physicsUnknown) {
    notes.push("The physics has not been worked out yet, so falling or bouncing things look still to this check. The slow-start and quiet-stretch checks were skipped. Run the scene once and check again.");
  }

  // ---- L7: two things landing 0.2 to 0.6 s apart ------------------------------------------------------------------
  const moments = mergeMoments(momentsOf(scene));
  let blinkFound = false;
  for (let i = 1; i < moments.length; i++) {
    const gap = moments[i].t - moments[i - 1].t;
    if (gap >= BLINK_WINDOW[0] && gap < MIN_PAYLOAD_GAP) {
      blinkFound = true;
      findings.push({
        id: "blink-risk",
        law: "L7",
        severity: "flag",
        grade: "A",
        at: r2(moments[i].t),
        message: `${moments[i - 1].what} and ${moments[i].what} land ${sec(gap)} apart (at ${sec(moments[i - 1].t)} and ${sec(moments[i].t)}). Right after one thing is noticed, the next one is often missed for about half a second.`,
        fix: `Move one of them so there are at least ${MIN_PAYLOAD_GAP} s between them, or make them start together.`,
      });
    }
  }
  if (!blinkFound) passed.push({ id: "blink-risk", law: "L7", text: `Nothing important lands ${BLINK_WINDOW[0]} to ${MIN_PAYLOAD_GAP} s after something else.` });

  // ---- L8: cut ceiling ----------------------------------------------------------------------------------------------
  const cutTimes = scene.shots.filter((s) => s.start > SEEN).map((s) => s.start).sort((a, b) => a - b);
  const window = Math.min(30, duration);
  const allowed = window >= 30 ? MAX_UNRELATED_CUTS_PER_30S : maxUnrelatedCuts(window);
  let worst = { count: 0, at: 0 };
  for (const c of cutTimes) {
    const n = cutTimes.filter((t) => t >= c && t < c + window).length;
    if (n > worst.count) worst = { count: n, at: c };
  }
  if (worst.count > allowed) {
    findings.push({
      id: "cut-ceiling",
      law: "L8",
      severity: "flag",
      grade: "A",
      at: r2(worst.at),
      message: `${worst.count} cuts in ${sec(window)} starting at ${sec(worst.at)}. More than ${allowed} cuts in that time makes viewers remember less of what they saw.`,
      fix: "Take out cuts, or stay on one shot and move the camera instead. Cuts that stay in the same place and action cost less than jumps to somewhere new.",
    });
  } else passed.push({ id: "cut-ceiling", law: "L8", text: `${cutTimes.length} cut${cutTimes.length === 1 ? "" : "s"}, within the ceiling of ${allowed} for ${sec(window)}.` });

  // ---- the rest need the scene sampled over time -------------------------------------------------------------------
  const samples = sampleScene(scene, options);
  const first = samples[0];

  // L1: the first frame
  const startFindings: ViewerFinding[] = [];
  const hasPerson = first.state.objects.some((o) => o.type === "character" && o.visible && o.opacity > SEEN);
  const hasWords = first.state.layers.some((l) => l.text && l.text.trim() !== "") || scene.objects.some((o) => o.type === "generator" && o.visible && (typeof o.params.start === "number" ? o.params.start : 0) <= SEEN);
  if (!hasPerson && !hasWords) {
    startFindings.push({
      id: "empty-start",
      law: "L1",
      severity: "tip",
      grade: "A/C",
      at: 0,
      message: "The first frame has no person and no words. Viewers decide in a fraction of a second whether to stay, and a face in a clear situation or a line of words gives them something to hold.",
      fix: "Start with a person in the middle of the picture, or put the title or the question on screen from the first frame.",
    });
  }
  const fades = scene.animations.filter((a) => a.property === "opacity" && a.keyframes.length > 0 && a.keyframes[0].time <= SEEN && a.keyframes[0].value === 0);
  if (fades.length > 0) {
    startFindings.push({
      id: "fade-in",
      law: "L1",
      severity: "tip",
      grade: "A/C",
      at: 0,
      message: "The scene fades in from nothing, so the first moments show little. The opening frames are where most viewers decide.",
      fix: "Start fully visible. Use the fade for the end, not the start.",
    });
  }
  findings.push(...startFindings);
  if (startFindings.length === 0) passed.push({ id: "first-frame", law: "L1", text: "The first frame shows a person or words." });

  // L4: something happens in the first 3 seconds
  const early = samples.filter((s) => s.time <= 3);
  const moments3 = moments.some((m) => m.t <= 3);
  const happens = moments3 || early.some((s) => s.moving || s.cameraMoving);
  if (duration > 3 && !happens && !physicsUnknown) {
    findings.push({
      id: "slow-start",
      law: "L4",
      severity: "tip",
      grade: "A/C",
      at: 0,
      message: "Nothing moves and nothing is said in the first 3 seconds. A typical viewer spends under two seconds on one item before deciding to move on.",
      fix: "Put the main action, the first line of speech or the title in the first second or two.",
    });
  } else if (!physicsUnknown) passed.push({ id: "fast-start", law: "L4", text: "Something happens in the first 3 seconds." });

  // L14: too many things to follow at once
  let peak = { count: 0, at: 0 };
  let run = 0;
  let runStart = 0;
  let runMax = 0;
  let overload: { at: number; count: number } | undefined;
  // Crowded for a whole second, not a single busy instant.
  const need = Math.max(2, Math.ceil(options.rate ?? 4));
  for (const s of samples) {
    if (s.things.size > peak.count) peak = { count: s.things.size, at: r2(s.time) };
    if (s.things.size > MAX_ACTIVE_ENTITIES) {
      if (run === 0) {
        runStart = s.time;
        runMax = 0;
      }
      run += 1;
      runMax = Math.max(runMax, s.things.size);
      if (run >= need && !overload) overload = { at: r2(runStart), count: runMax };
    } else run = 0;
  }
  if (overload) {
    findings.push({
      id: "overload",
      law: "L14",
      severity: "tip",
      grade: "A*/C",
      at: overload.at,
      message: `From ${sec(overload.at)} there are ${overload.count} people or groups moving at once. Most people can follow about ${MAX_ACTIVE_ENTITIES} things at a time.`,
      fix: "Show fewer people at once, or hold some still while one acts. A crowd of the same thing counts as one.",
    });
  } else passed.push({ id: "overload", law: "L14", text: `No more than ${MAX_ACTIVE_ENTITIES} things to follow at once.` });

  // L11: long stretches with nothing new
  const events = new Set<number>([0, duration]);
  for (const m of moments) events.add(m.t);
  for (const s of samples) if (s.fresh) events.add(r2(s.time));
  const times = [...events].filter((t) => t >= 0 && t <= duration).sort((a, b) => a - b);
  let quiet = { from: 0, to: 0, seconds: 0 };
  for (let i = 1; i < times.length; i++) {
    const gap = times[i] - times[i - 1];
    if (gap > quiet.seconds) quiet = { from: times[i - 1], to: times[i], seconds: r2(gap) };
  }
  const interval = refreshInterval(6, 3);
  if (physicsUnknown) {
    // skipped: see the note above
  } else if (quiet.seconds > interval) {
    findings.push({
      id: "plateau",
      law: "L11",
      severity: "tip",
      grade: "C",
      at: r2(quiet.from),
      message: `Nothing new happens from ${sec(quiet.from)} to ${sec(quiet.to)} (${sec(quiet.seconds)}). Attention tends to drop after about ${r2(interval)} s of the same thing. This is a rule of thumb, not a proven limit.`,
      fix: "Add something new in that stretch: a cut, a new line, a new thing moving, a change of place or of mood.",
    });
  } else passed.push({ id: "plateau", law: "L11", text: `Something new happens at least every ${r2(interval)} s.` });

  // L9: the same trick again and again
  const devices = deviceUses(scene);
  const total = devices.reduce((n, d) => n + d.uses, 0);
  const worn = devices.filter((d) => d.uses > 3);
  for (const d of worn) {
    findings.push({
      id: "device-repeat",
      law: "L9",
      severity: "tip",
      grade: "C on A",
      message: `The same kind of trick (${d.kind}) is used ${d.uses} times. The effect of a trick fades each time it repeats.`,
      fix: "Use it at most 3 times and swap in a different kind of device for the rest.",
    });
  }
  const kinds = devices.length;
  const wanted = total >= 12 ? deviceClassesNeeded(total) : 0;
  if (wanted > kinds) {
    findings.push({
      id: "few-device-kinds",
      law: "L9",
      severity: "tip",
      grade: "C on A",
      message: `${total} tricks but only ${kinds} kind${kinds === 1 ? "" : "s"}. About ${wanted} different kinds keep each one fresh.`,
      fix: "Mix cuts, camera moves, text cards, motion styles and sound.",
    });
  }
  if (worn.length === 0 && wanted <= kinds) passed.push({ id: "device-mix", law: "L9", text: "No kind of trick is used more than 3 times." });

  // L13: sound-off first
  if (scene.dialogue.length > 0 && !scene.captions.enabled) {
    findings.push({
      id: "muted",
      law: "L13",
      severity: "tip",
      grade: "B/C",
      message: "People speak but the captions are off. Most short videos are watched with the sound off at first.",
      fix: "Turn the captions on so it makes sense without sound.",
    });
  } else if (scene.dialogue.length > 0) passed.push({ id: "muted", law: "L13", text: "Speech has captions, so it works with the sound off." });

  return {
    findings,
    passed,
    needsPerson: [...NEEDS_PERSON],
    reminders: [...REMINDERS],
    facts: {
      duration,
      cuts: cutTimes.length,
      moments: moments.map((m) => r2(m.t)),
      peakThings: peak,
      longestQuiet: quiet,
      devices,
    },
    notes,
  };
}

/** One line for a status strip: how many flags and tips, in plain words. */
export function viewerSummary(report: ViewerReport): string {
  const flags = report.findings.filter((f) => f.severity === "flag").length;
  const tips = report.findings.length - flags;
  if (report.findings.length === 0) return "Nothing to fix. Check the questions below with a person.";
  return [flags > 0 ? `${flags} ${flags === 1 ? "thing" : "things"} to fix` : "", tips > 0 ? `${tips} ${tips === 1 ? "tip" : "tips"}` : ""].filter(Boolean).join(" and ");
}
