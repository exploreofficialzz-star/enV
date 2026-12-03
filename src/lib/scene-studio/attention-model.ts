/**
 * The numbers behind the Viewer Check: how a viewer's attention is spent, as pure functions.
 *
 * Source: "The Attention Engine: research dossier" (26 Nov 2026), kept in docs/scene-studio/research/. Every function below is one
 * of its formulas (Appendix B) and `attention-model.test.ts` reproduces the worked numbers printed in the dossier, so a change here
 * that drifts from the document fails a test.
 *
 * Evidence grades (the dossier's own):
 *   A  from a peer-reviewed paper or review          B  industry or platform-reported figure          C  the author's model, to be fitted
 * The constants are priors, not laws. The dossier says to replace the B and C values with measured ones as soon as there is data
 * (its Part X lists the first ten experiments). Nothing here reads a viewer's body or a platform's analytics.
 */

/** Mean fixation about 300 ms while watching film, so about 3.33 looks a second (grade A). */
export const FIXATIONS_PER_SECOND = 1 / 0.3;
/** Delay before the first eye movement to a new image, seconds (grade A). */
export const FIRST_SACCADE_LATENCY = 0.2;
/** Share of time lost to blinks: about 15 blinks a minute of 0.4 s each (grade A). */
export const BLINK_LOSS = 0.1;
/** Unrelated cuts per 30 s after which memory for the content degrades (grade A, "LC4MP"). */
export const MAX_UNRELATED_CUTS_PER_30S = 10;
/** The attentional blink window after a first target: a second payload 0.2 to 0.5 s later is often missed (grade A). */
export const BLINK_WINDOW: readonly [number, number] = [0.2, 0.5];
/** Smallest gap between two independent payloads that is outside the blink window (the dossier's 0.6 s). */
export const MIN_PAYLOAD_GAP = 0.6;
/** Mean time spent on one mobile feed item, seconds (grade B, platform-reported). */
export const MOBILE_DWELL = 1.7;
/** Working-memory ceiling for who or what the viewer must track at once (a textbook value, "A*"). */
export const MAX_ACTIVE_ENTITIES = 4;
/** Reported retention of viewers who reached 3 s: 65% reach 10 s, 45% reach 30 s (grade B). */
export const RETENTION_FROM_3S = { at10: 0.65, at30: 0.45 } as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** C1. How many effective "looks" a viewer gets in the first `seconds` of a piece: r (t - L0)(1 - b). */
export function fixationBudget(seconds: number, rate = FIXATIONS_PER_SECOND, latency = FIRST_SACCADE_LATENCY, blinkLoss = BLINK_LOSS): number {
  return Math.max(0, rate * (seconds - latency) * (1 - blinkLoss));
}

/** C2. Most unrelated cuts a piece of this length can have: T / 3 (10 per 30 s). */
export const maxUnrelatedCuts = (seconds: number): number => Math.floor(Math.max(0, seconds) / 3 + 1e-9);

/** C3. Response left after `uses` repeats of the same device: R0 exp(-lambda n) (grade C; lambda is a free parameter). */
export const habituatedResponse = (uses: number, lambda: number, start = 1): number => start * Math.exp(-lambda * Math.max(0, uses));
/** Uses before the response halves. */
export const habituationHalfLife = (lambda: number): number => Math.LN2 / lambda;
/** Uses before the response falls to `fraction` of its start (the dossier uses 0.4). */
export const usesUntil = (fraction: number, lambda: number): number => Math.log(1 / clamp(fraction, 1e-6, 1)) / lambda;
/** How many different kinds of device a piece needs so that none is used more than ~3 times at lambda 0.3: K >= N / n40. */
export const deviceClassesNeeded = (uses: number, lambda = 0.3, fraction = 0.4): number => Math.ceil(uses / usesUntil(fraction, lambda) - 1e-9);

/** C4. Hazard (chance of leaving per second) between two survival points: ln(Sa / Sb) / (b - a). */
export const hazardBetween = (survivalA: number, survivalB: number, a: number, b: number): number => Math.log(survivalA / survivalB) / (b - a);

/**
 * C4. Expected extra viewing time after the 3 s mark, per viewer who reached it, up to `horizon` seconds, from the reported
 * retention (65% at 10 s, 45% at 30 s) with a constant hazard in each stretch.
 */
export function expectedViewAfterThree(horizon = 30, at10 = RETENTION_FROM_3S.at10, at30 = RETENTION_FROM_3S.at30): number {
  const h1 = hazardBetween(1, at10, 3, 10);
  const h2 = hazardBetween(at10, at30, 10, 30);
  if (horizon <= 10) return (1 - Math.exp(-h1 * (horizon - 3))) / h1;
  const first = (1 - at10) / h1;
  const reach = Math.exp(-h2 * (horizon - 10));
  return first + (at10 * (1 - reach)) / h2;
}

/** C4. Expected watch time when a share `p3` of viewers survive the first 3 s: 3 (1 + p3) / 2 + p3 x (time after 3 s). */
export const expectedWatchTime = (p3: number, afterThree = expectedViewAfterThree()): number => (3 * (1 + p3)) / 2 + p3 * afterThree;

/** C5. Seconds until the viewer's perceived reward rate falls below the feed's average: tau ln(r0 / r_bar). */
export const refreshInterval = (tau: number, rewardRatio: number): number => tau * Math.log(rewardRatio);
/** C5. How many refreshes (new things to look at) hold a piece of `seconds` length. */
export const refreshesToHold = (seconds: number, interval: number): number => (interval > 0 ? Math.floor(seconds / interval + 1e-9) : 0);

/** C6. Curiosity peaks at moderate confidence: g(k) = 4k(1 - k). */
export const curiosityGain = (confidence: number): number => 4 * clamp(confidence, 0, 1) * (1 - clamp(confidence, 0, 1));
/** C6. Uncertainty about an outcome: u(p) = p (1 - p). */
export const outcomeUncertainty = (p: number): number => clamp(p, 0, 1) * (1 - clamp(p, 0, 1));
/** C6. The belief range in which uncertainty stays at 91% of its peak or better. */
export const CURIOSITY_WINDOW: readonly [number, number] = [0.35, 0.65];
export const inCuriosityWindow = (p: number): boolean => p >= CURIOSITY_WINDOW[0] - 1e-12 && p <= CURIOSITY_WINDOW[1] + 1e-12;

/** C7. Bayesian surprise in bits of a yes/no belief that moved from `prior` to `posterior`: KL(posterior || prior). */
export function surpriseBits(prior: number, posterior: number): number {
  const p = clamp(prior, 1e-9, 1 - 1e-9);
  const q = clamp(posterior, 0, 1);
  const term = (a: number, b: number): number => (a <= 0 ? 0 : a * Math.log2(a / b));
  return term(q, p) + term(1 - q, 1 - p);
}

export interface DriveTerms {
  /** Salience aligned with the story's focus. */
  salience: number;
  surprise: number;
  curiosity: number;
  emotion: number;
  face: number;
  /** Load above the ceiling (already max(0, L - L*)). */
  overload: number;
  habituation: number;
  fatigue: number;
}
export const EQUAL_WEIGHTS: DriveTerms = { salience: 1, surprise: 1, curiosity: 1, emotion: 1, face: 1, overload: 1, habituation: 1, fatigue: 1 };

/** C8. Engagement drive A = wS S + wB B + wC C + wE E + wF F - wL max(0, L - L*) - wH H - wPhi Phi (a grade C hypothesis). */
export function engagementDrive(t: DriveTerms, w: DriveTerms = EQUAL_WEIGHTS): number {
  return w.salience * t.salience + w.surprise * t.surprise + w.curiosity * t.curiosity + w.emotion * t.emotion + w.face * t.face - w.overload * t.overload - w.habituation * t.habituation - w.fatigue * t.fatigue;
}
/** C8. Chance of leaving per second: h0 exp(-beta A). */
export const hazardFromDrive = (drive: number, h0 = 0.08, beta = 1.2): number => h0 * Math.exp(-beta * drive);
/** Share still watching after `seconds` at a constant hazard. */
export const survivalAt = (hazard: number, seconds: number): number => Math.exp(-hazard * Math.max(0, seconds));

/** C9. Mean correlation over every pair of viewers' signals (equal-length series). Use as a relative measure across cuts. */
export function interSubjectCorrelation(series: readonly (readonly number[])[]): number {
  const n = series.length;
  if (n < 2) return 0;
  const corr = (a: readonly number[], b: readonly number[]): number => {
    const len = Math.min(a.length, b.length);
    if (len < 2) return 0;
    let ma = 0;
    let mb = 0;
    for (let i = 0; i < len; i++) {
      ma += a[i];
      mb += b[i];
    }
    ma /= len;
    mb /= len;
    let num = 0;
    let da = 0;
    let db = 0;
    for (let i = 0; i < len; i++) {
      num += (a[i] - ma) * (b[i] - mb);
      da += (a[i] - ma) ** 2;
      db += (b[i] - mb) ** 2;
    }
    return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
  };
  let sum = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) sum += corr(series[i], series[j]);
  return (2 / (n * (n - 1))) * sum;
}

/** C10. Impressions needed in each arm of a hook test to tell survival `p1` from `p2` (two-sided 5%, 80% power). */
export function abSampleSize(p1: number, p2: number, zAlpha = 1.959964, zBeta = 0.841621): number {
  if (p1 === p2) return Infinity;
  return Math.ceil(((zAlpha + zBeta) ** 2 * (p1 * (1 - p1) + p2 * (1 - p2))) / (p1 - p2) ** 2 - 1e-9);
}
