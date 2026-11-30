/**
 * Studio-look compositor. Instead of recording the raw camera feed, the live studio draws every frame
 * onto a canvas (camera + live pitch ribbon + meters + spectrum + karaoke lyrics) and records the canvas.
 * Everything is drawn on this device from live audio analysis; nothing is rendered on a server.
 */
import { formatCents, hzToMidi, noteName, readTuner } from "./music-theory.ts";
import type { ActiveLyrics } from "./lyrics.ts";
import type { VoiceChainMeters } from "./voice-chain.ts";

export type LookSceneId = "studio-booth" | "pro-console" | "neon-stage" | "lyric-video" | "minimal";
export type LookAspect = "16:9" | "9:16" | "1:1";
export type LookGrade = "none" | "warm" | "cool" | "noir" | "vivid";

export interface LookSettings {
  scene: LookSceneId;
  aspect: LookAspect;
  /** CSS hex colour, #rrggbb. */
  accent: string;
  grade: LookGrade;
  title: string;
  subtitle: string;
  showPitch: boolean;
  showMeters: boolean;
  showLyrics: boolean;
  mirrorCamera: boolean;
}

export const DEFAULT_LOOK: LookSettings = {
  scene: "studio-booth", aspect: "16:9", accent: "#22d3ee", grade: "none", title: "", subtitle: "",
  showPitch: true, showMeters: true, showLyrics: true, mirrorCamera: true,
};

export const LOOK_SCENES: ReadonlyArray<{ id: LookSceneId; label: string; description: string }> = [
  { id: "studio-booth", label: "Studio Booth", description: "Camera card over a soft blurred set, with live pitch, meters and spectrum beside you." },
  { id: "pro-console", label: "Pro Console", description: "Dark control-room look with LED meters, tuner needle and a framed camera." },
  { id: "neon-stage", label: "Neon Stage", description: "Full-frame camera with stage lights, audio-reactive beams and a glowing spectrum." },
  { id: "lyric-video", label: "Lyric Video", description: "Big karaoke lyrics on an animated backdrop with you in a pulsing circle." },
  { id: "minimal", label: "Minimal", description: "Mostly camera with a slim waveform and recording badge." },
];

export const LOOK_GRADES: ReadonlyArray<{ id: LookGrade; label: string }> = [
  { id: "none", label: "Natural" }, { id: "warm", label: "Warm" }, { id: "cool", label: "Cool" }, { id: "noir", label: "Noir" }, { id: "vivid", label: "Vivid" },
];

export const LOOK_ASPECTS: ReadonlyArray<{ id: LookAspect; label: string; hint: string }> = [
  { id: "16:9", label: "Landscape 16:9", hint: "YouTube and desktop" },
  { id: "9:16", label: "Vertical 9:16", hint: "Reels, Shorts and TikTok" },
  { id: "1:1", label: "Square 1:1", hint: "Feeds" },
];

const HEX = /^#[0-9a-fA-F]{6}$/;

export function normalizeLook(input: unknown): LookSettings {
  const source = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const scene = LOOK_SCENES.some((item) => item.id === source.scene) ? (source.scene as LookSceneId) : DEFAULT_LOOK.scene;
  const aspect = LOOK_ASPECTS.some((item) => item.id === source.aspect) ? (source.aspect as LookAspect) : DEFAULT_LOOK.aspect;
  const grade = LOOK_GRADES.some((item) => item.id === source.grade) ? (source.grade as LookGrade) : DEFAULT_LOOK.grade;
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "");
  const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
  return {
    scene, aspect, grade,
    accent: typeof source.accent === "string" && HEX.test(source.accent) ? source.accent.toLowerCase() : DEFAULT_LOOK.accent,
    title: text(source.title, 60), subtitle: text(source.subtitle, 80),
    showPitch: flag(source.showPitch, true), showMeters: flag(source.showMeters, true),
    showLyrics: flag(source.showLyrics, true), mirrorCamera: flag(source.mirrorCamera, true),
  };
}

export function canvasSize(aspect: LookAspect): { width: number; height: number } {
  if (aspect === "9:16") return { width: 720, height: 1280 };
  if (aspect === "1:1") return { width: 960, height: 960 };
  return { width: 1280, height: 720 };
}

export interface Rect { x: number; y: number; w: number; h: number }

/** Source crop that fills the destination without distortion (CSS object-fit: cover). */
export function coverRect(srcW: number, srcH: number, dstW: number, dstH: number): { sx: number; sy: number; sw: number; sh: number } {
  if (!(srcW > 0 && srcH > 0 && dstW > 0 && dstH > 0)) return { sx: 0, sy: 0, sw: Math.max(1, srcW), sh: Math.max(1, srcH) };
  const srcRatio = srcW / srcH, dstRatio = dstW / dstH;
  if (srcRatio > dstRatio) {
    const sw = srcH * dstRatio;
    return { sx: (srcW - sw) / 2, sy: 0, sw, sh: srcH };
  }
  const sh = srcW / dstRatio;
  return { sx: 0, sy: (srcH - sh) / 2, sw: srcW, sh };
}

export interface SceneLayout {
  stage: Rect;
  pitch: Rect;
  meters: Rect;
  spectrum: Rect;
  lyrics: Rect;
  badge: Rect;
}

const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

export function sceneLayout(aspect: LookAspect, width: number, height: number): SceneLayout {
  if (aspect === "9:16") {
    return {
      stage: r(0.04 * width, 0.05 * height, 0.92 * width, 0.44 * height), pitch: r(0.04 * width, 0.51 * height, 0.92 * width, 0.16 * height),
      meters: r(0.04 * width, 0.685 * height, 0.92 * width, 0.07 * height), spectrum: r(0.04 * width, 0.765 * height, 0.92 * width, 0.07 * height),
      lyrics: r(0.04 * width, 0.85 * height, 0.92 * width, 0.12 * height), badge: r(0.04 * width, 0.012 * height, 0.92 * width, 0.03 * height),
    };
  }
  if (aspect === "1:1") {
    return {
      stage: r(0.04 * width, 0.07 * height, 0.92 * width, 0.53 * height), pitch: r(0.04 * width, 0.62 * height, 0.6 * width, 0.22 * height),
      meters: r(0.67 * width, 0.62 * height, 0.29 * width, 0.1 * height), spectrum: r(0.67 * width, 0.74 * height, 0.29 * width, 0.1 * height),
      lyrics: r(0.04 * width, 0.86 * height, 0.92 * width, 0.11 * height), badge: r(0.04 * width, 0.015 * height, 0.92 * width, 0.04 * height),
    };
  }
  return {
    stage: r(0.03 * width, 0.09 * height, 0.62 * width, 0.7 * height), pitch: r(0.68 * width, 0.09 * height, 0.29 * width, 0.36 * height),
    meters: r(0.68 * width, 0.47 * height, 0.29 * width, 0.14 * height), spectrum: r(0.68 * width, 0.63 * height, 0.29 * width, 0.16 * height),
    lyrics: r(0.03 * width, 0.83 * height, 0.94 * width, 0.13 * height), badge: r(0.03 * width, 0.015 * height, 0.94 * width, 0.05 * height),
  };
}

/* ------------------------------------------------------------------ */
/* State helpers                                                       */
/* ------------------------------------------------------------------ */

export interface OffscreenLike {
  width: number;
  height: number;
  getContext(contextId: "2d"): CanvasRenderingContext2D | null;
}

/** Fast-attack, slow-release level follower in dB (VU-style ballistics). */
export class LevelFollower {
  value = -90;
  update(db: number, dtMs: number): number {
    const target = Number.isFinite(db) ? Math.max(-90, Math.min(6, db)) : -90;
    const rate = target > this.value ? 1 - Math.exp(-dtMs / 20) : 1 - Math.exp(-dtMs / 260);
    this.value += (target - this.value) * rate;
    return this.value;
  }
}

export interface TrailPoint { t: number; sung: number | null; out: number | null; target: number | null }

/** Rolling history of sung pitch, corrected pitch and target note for the pitch ribbon. */
export class PitchTrail {
  points: TrailPoint[] = [];
  low = 57;
  high = 69;
  readonly windowMs: number;
  constructor(windowMs = 6000) { this.windowMs = windowMs; }

  push(t: number, sungMidi: number | null, outMidi: number | null, targetMidi: number | null) {
    this.points.push({ t, sung: sungMidi, out: outMidi, target: targetMidi });
    const cutoff = t - this.windowMs;
    while (this.points.length > 1 && this.points[0]!.t < cutoff) this.points.shift();
    if (this.points.length > 600) this.points.splice(0, this.points.length - 600);
  }

  clear() { this.points.length = 0; }

  /** Smoothly track a vertical semitone window that always spans at least one octave. */
  updateRange() {
    let min = Infinity, max = -Infinity;
    for (const p of this.points) for (const v of [p.sung, p.out, p.target]) if (v !== null) { if (v < min) min = v; if (v > max) max = v; }
    if (min === Infinity) return;
    let low = Math.floor(min) - 2, high = Math.ceil(max) + 2;
    if (high - low < 12) { const mid = (low + high) / 2; low = Math.floor(mid - 6); high = low + 12; }
    this.low += (low - this.low) * 0.12;
    this.high += (high - this.high) * 0.12;
  }
}

/** Keeps a few recent camera frames so the picture can be delayed to match processed-audio latency. */
export class FrameDelayLine {
  private slots: Array<{ canvas: OffscreenLike; time: number }> = [];
  private next = 0;
  private createCanvas: (w: number, h: number) => OffscreenLike;
  readonly capacity: number;
  constructor(createCanvas: (w: number, h: number) => OffscreenLike, capacity = 6) {
    this.createCanvas = createCanvas;
    this.capacity = capacity;
  }

  push(source: CanvasImageSource, width: number, height: number, nowMs: number) {
    if (!(width > 0 && height > 0)) return;
    let slot = this.slots[this.next];
    if (!slot) { slot = { canvas: this.createCanvas(width, height), time: nowMs }; this.slots[this.next] = slot; }
    if (slot.canvas.width !== width || slot.canvas.height !== height) { slot.canvas.width = width; slot.canvas.height = height; }
    const context = slot.canvas.getContext("2d");
    if (!context) return;
    context.drawImage(source, 0, 0, width, height);
    slot.time = nowMs;
    this.next = (this.next + 1) % this.capacity;
  }

  /** Newest frame that is at least `delayMs` old; falls back to the oldest frame during start-up. */
  pick(nowMs: number, delayMs: number): OffscreenLike | null {
    let best: { canvas: OffscreenLike; time: number } | null = null;
    let oldest: { canvas: OffscreenLike; time: number } | null = null;
    for (const slot of this.slots) {
      if (!slot) continue;
      if (!oldest || slot.time < oldest.time) oldest = slot;
      if (slot.time <= nowMs - delayMs && (!best || slot.time > best.time)) best = slot;
    }
    return (best ?? oldest)?.canvas ?? null;
  }
}

export interface CompositorState {
  followers: { input: LevelFollower };
  trail: PitchTrail;
  bass: number;
  lastTime: number;
  createCanvas?: (w: number, h: number) => OffscreenLike;
  blur?: OffscreenLike;
}

export function createCompositorState(createCanvas?: (w: number, h: number) => OffscreenLike): CompositorState {
  return { followers: { input: new LevelFollower() }, trail: new PitchTrail(), bass: 0, lastTime: 0, createCanvas };
}

export interface FrameInputs {
  nowMs: number;
  camera: { source: CanvasImageSource; width: number; height: number } | null;
  /** getByteFrequencyData from the mix analyser. */
  spectrum: Uint8Array | null;
  /** getByteTimeDomainData from the mix analyser. */
  waveform: Uint8Array | null;
  meters: VoiceChainMeters | null;
  tuneEnabled: boolean;
  lyrics: ActiveLyrics | null;
  recording: boolean;
  elapsedSeconds: number;
  presetLabel: string;
  keyLabel: string;
  /** Pitch reference for tuner readouts. */
  referenceA: number;
}

/* ------------------------------------------------------------------ */
/* Drawing primitives                                                  */
/* ------------------------------------------------------------------ */

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function withAlpha(hex: string, alpha: number): string {
  const value = HEX.test(hex) ? hex : DEFAULT_LOOK.accent;
  const red = parseInt(value.slice(1, 3), 16), green = parseInt(value.slice(3, 5), 16), blue = parseInt(value.slice(5, 7), 16);
  return `rgba(${red},${green},${blue},${Math.max(0, Math.min(1, alpha))})`;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  const rad = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, maxWidth: number, startPx: number, minPx: number): number {
  let size = startPx;
  while (size > minPx) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  ctx.font = `${weight} ${size}px ${FONT}`;
  return size;
}

function glassPanel(ctx: CanvasRenderingContext2D, rect: Rect, accent: string, radius: number, alpha = 0.55) {
  roundedRect(ctx, rect.x, rect.y, rect.w, rect.h, radius);
  ctx.fillStyle = `rgba(8,12,22,${alpha})`;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = withAlpha(accent, 0.35);
  ctx.stroke();
}

function drawCameraImage(ctx: CanvasRenderingContext2D, camera: FrameInputs["camera"], rect: Rect, mirror: boolean) {
  if (!camera || !(camera.width > 0 && camera.height > 0)) {
    ctx.fillStyle = "#05070c";
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    return;
  }
  const crop = coverRect(camera.width, camera.height, rect.w, rect.h);
  ctx.save();
  if (mirror) { ctx.translate(rect.x + rect.w, rect.y); ctx.scale(-1, 1); ctx.drawImage(camera.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, rect.w, rect.h); }
  else ctx.drawImage(camera.source, crop.sx, crop.sy, crop.sw, crop.sh, rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}

/** Cheap blur that works in every browser: draw tiny, then scale up with smoothing. */
function drawBlurredBackdrop(ctx: CanvasRenderingContext2D, state: CompositorState, camera: FrameInputs["camera"], width: number, height: number, mirror: boolean) {
  const small = state.createCanvas ? (state.blur ?? (state.blur = state.createCanvas(48, Math.max(8, Math.round((48 * height) / width))))) : null;
  const smallContext = small?.getContext("2d");
  if (small && smallContext && camera && camera.width > 0) {
    const crop = coverRect(camera.width, camera.height, small.width, small.height);
    smallContext.save();
    if (mirror) { smallContext.translate(small.width, 0); smallContext.scale(-1, 1); }
    smallContext.drawImage(camera.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, small.width, small.height);
    smallContext.restore();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small as unknown as CanvasImageSource, 0, 0, width, height);
  } else {
    ctx.fillStyle = "#070b14";
    ctx.fillRect(0, 0, width, height);
  }
}

function drawVignette(ctx: CanvasRenderingContext2D, width: number, height: number, strength: number) {
  const gradient = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.35, width / 2, height / 2, Math.max(width, height) * 0.75);
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

function applyGrade(ctx: CanvasRenderingContext2D, grade: LookGrade, rect: Rect) {
  if (grade === "none") return;
  const tints: Record<Exclude<LookGrade, "none">, { color: string; mode: GlobalCompositeOperation }> = {
    warm: { color: "rgba(255,150,70,0.16)", mode: "soft-light" },
    cool: { color: "rgba(70,140,255,0.18)", mode: "soft-light" },
    noir: { color: "rgba(20,20,20,0.55)", mode: "saturation" },
    vivid: { color: "rgba(255,0,170,0.10)", mode: "overlay" },
  };
  const tint = tints[grade];
  ctx.save();
  ctx.globalCompositeOperation = tint.mode;
  ctx.fillStyle = tint.color;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}

export function spectrumBarLevels(data: Uint8Array | null, count: number): number[] {
  const levels = new Array<number>(count).fill(0);
  if (!data || !data.length) return levels;
  const usable = Math.max(count, Math.floor(data.length * 0.75));
  for (let i = 0; i < count; i++) {
    const from = Math.max(0, Math.floor(Math.pow(usable, i / count)) - 1);
    const to = Math.max(from + 1, Math.floor(Math.pow(usable, (i + 1) / count)));
    let peak = 0;
    for (let bin = from; bin < Math.min(data.length, to); bin++) peak = Math.max(peak, data[bin] ?? 0);
    levels[i] = peak / 255;
  }
  return levels;
}

function drawSpectrum(ctx: CanvasRenderingContext2D, rect: Rect, data: Uint8Array | null, accent: string, count = 36, mirrorUp = false) {
  const levels = spectrumBarLevels(data, count);
  const gap = Math.max(1, (rect.w / count) * 0.2);
  const barWidth = rect.w / count - gap;
  const gradient = ctx.createLinearGradient(0, rect.y + rect.h, 0, rect.y);
  gradient.addColorStop(0, withAlpha(accent, 0.35));
  gradient.addColorStop(1, withAlpha(accent, 0.95));
  ctx.fillStyle = gradient;
  for (let i = 0; i < count; i++) {
    const height = Math.max(2, levels[i]! * rect.h);
    const x = rect.x + i * (barWidth + gap);
    if (mirrorUp) ctx.fillRect(x, rect.y, barWidth, height);
    else ctx.fillRect(x, rect.y + rect.h - height, barWidth, height);
  }
}

function drawWaveform(ctx: CanvasRenderingContext2D, rect: Rect, data: Uint8Array | null, accent: string) {
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = withAlpha(accent, 0.9);
  ctx.shadowColor = withAlpha(accent, 0.8);
  ctx.shadowBlur = 8;
  ctx.beginPath();
  const mid = rect.y + rect.h / 2;
  if (!data || data.length < 2) { ctx.moveTo(rect.x, mid); ctx.lineTo(rect.x + rect.w, mid); }
  else {
    const step = Math.max(1, Math.floor(data.length / 256));
    for (let i = 0, n = 0; i < data.length; i += step, n++) {
      const x = rect.x + (i / (data.length - 1)) * rect.w;
      const y = mid + ((((data[i] ?? 128) - 128) / 128) * rect.h) / 2;
      if (n === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function drawPitchRibbon(ctx: CanvasRenderingContext2D, rect: Rect, trail: PitchTrail, nowMs: number, accent: string, tuneEnabled: boolean) {
  glassPanel(ctx, rect, accent, 14);
  ctx.save();
  roundedRect(ctx, rect.x, rect.y, rect.w, rect.h, 14);
  ctx.clip();
  trail.updateRange();
  const low = trail.low, high = trail.high, span = Math.max(1, high - low);
  const yFor = (midi: number) => rect.y + rect.h - ((midi - low) / span) * rect.h;
  const labelWidth = Math.min(34, rect.w * 0.12);
  const fontPx = Math.max(10, Math.min(14, rect.h / 9));
  ctx.font = `600 ${fontPx}px ${FONT}`;
  ctx.textBaseline = "middle";
  for (let midi = Math.ceil(low); midi <= Math.floor(high); midi++) {
    const y = yFor(midi);
    const natural = ![1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);
    ctx.strokeStyle = natural ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(rect.x + labelWidth, y); ctx.lineTo(rect.x + rect.w, y); ctx.stroke();
    if (natural && span <= 26 && y > rect.y + fontPx * 0.8 && y < rect.y + rect.h - fontPx * 0.8) { ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.textAlign = "left"; ctx.fillText(noteName(midi), rect.x + 6, y); }
  }
  const xFor = (t: number) => rect.x + labelWidth + (1 - (nowMs - t) / trail.windowMs) * (rect.w - labelWidth);
  const strokeLine = (select: (p: TrailPoint) => number | null, color: string, width: number, glow: boolean, stepped = false) => {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = "round"; ctx.lineCap = "round";
    if (glow) { ctx.shadowColor = color; ctx.shadowBlur = 10; }
    let open = false, lastY = 0;
    ctx.beginPath();
    for (const point of trail.points) {
      const v = select(point);
      if (v === null) { open = false; continue; }
      const x = xFor(point.t), y = yFor(v);
      if (!open) { ctx.moveTo(x, y); open = true; }
      else { if (stepped) ctx.lineTo(x, lastY); ctx.lineTo(x, y); }
      lastY = y;
    }
    ctx.stroke();
    ctx.restore();
  };
  if (tuneEnabled) strokeLine((p) => p.target, "rgba(255,255,255,0.55)", 3, false, true);
  if (tuneEnabled) strokeLine((p) => p.sung, withAlpha(accent, 0.35), 2, false);
  strokeLine((p) => (tuneEnabled ? p.out : p.sung), accent, 3.5, true);
  ctx.restore();
}

function drawMeters(ctx: CanvasRenderingContext2D, rect: Rect, state: CompositorState, inputs: FrameInputs, accent: string, console_: boolean) {
  glassPanel(ctx, rect, accent, 12, console_ ? 0.8 : 0.55);
  const meters = inputs.meters;
  const pad = Math.max(8, rect.h * 0.1);
  const barRect = { x: rect.x + pad, y: rect.y + pad, w: rect.w * 0.52 - pad, h: Math.max(8, rect.h * 0.22) };
  const level = state.followers.input.value;
  const fraction = Math.max(0, Math.min(1, (level + 60) / 60));
  const segments = 20;
  for (let i = 0; i < segments; i++) {
    const on = (i + 1) / segments <= fraction;
    const hot = i / segments > 0.85, warm = i / segments > 0.65;
    ctx.fillStyle = on ? (hot ? "#ef4444" : warm ? "#f59e0b" : accent) : "rgba(255,255,255,0.08)";
    const width = barRect.w / segments;
    ctx.fillRect(barRect.x + i * width, barRect.y, width - 2, barRect.h);
  }
  ctx.font = `600 ${Math.max(10, rect.h * 0.15)}px ${FONT}`;
  ctx.textBaseline = "top"; ctx.textAlign = "left"; ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.fillText(`IN ${level <= -89 ? "−∞" : level.toFixed(0)} dB`, barRect.x, barRect.y + barRect.h + 4);
  const reduction = meters && meters.noiseReductionDb < -0.5 ? `NR ${meters.noiseReductionDb.toFixed(0)} dB` : "NR off";
  ctx.fillText(reduction, barRect.x, barRect.y + barRect.h + 4 + Math.max(12, rect.h * 0.17));
  const reading = meters && meters.voiced ? readTuner(meters.f0, inputs.referenceA) : null;
  const cx = rect.x + rect.w * 0.8, cy = rect.y + rect.h * 0.45;
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = reading ? "#fff" : "rgba(255,255,255,0.35)";
  ctx.font = `700 ${Math.max(16, rect.h * 0.4)}px ${FONT}`;
  ctx.fillText(reading ? reading.note : "—", cx, cy);
  const needleY = rect.y + rect.h - pad - 4, needleW = rect.w * 0.34;
  ctx.fillStyle = "rgba(255,255,255,0.14)"; ctx.fillRect(cx - needleW / 2, needleY, needleW, 3);
  for (const tick of [-50, -25, 0, 25, 50]) { ctx.fillStyle = tick === 0 ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.3)"; ctx.fillRect(cx + (tick / 50) * (needleW / 2) - 0.5, needleY - (tick === 0 ? 7 : 4), 1.5, tick === 0 ? 7 : 4); }
  if (reading) {
    const cents = Math.max(-50, Math.min(50, reading.cents));
    const inTune = Math.abs(cents) < 8;
    ctx.fillStyle = inTune ? "#34d399" : "#f59e0b";
    const x = cx + (cents / 50) * (needleW / 2);
    ctx.beginPath(); ctx.moveTo(x, needleY - 1); ctx.lineTo(x - 5, needleY + 9); ctx.lineTo(x + 5, needleY + 9); ctx.closePath(); ctx.fill();
    ctx.font = `600 ${Math.max(9, rect.h * 0.13)}px ${FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.fillText(formatCents(reading.cents), cx, rect.y + rect.h * 0.68);
  }
}

/** Small uppercase caption in a panel corner (control-room look). */
function drawPanelLabel(ctx: CanvasRenderingContext2D, rect: Rect, text: string, accent: string) {
  ctx.save();
  ctx.font = `700 ${Math.max(9, Math.min(12, rect.h * 0.075))}px ${FONT}`;
  ctx.textAlign = "right"; ctx.textBaseline = "top";
  ctx.fillStyle = withAlpha(accent, 0.8);
  ctx.fillText(text, rect.x + rect.w - 10, rect.y + 7);
  ctx.restore();
}

/** Broadcast-monitor furniture: bezel, safe-area guides and a camera tag. */
function drawMonitorOverlay(ctx: CanvasRenderingContext2D, stage: Rect, accent: string) {
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.22)"; ctx.lineWidth = 1;
  const safe = { x: stage.x + stage.w * 0.05, y: stage.y + stage.h * 0.05, w: stage.w * 0.9, h: stage.h * 0.9 };
  ctx.setLineDash([6, 6]); ctx.strokeRect(safe.x, safe.y, safe.w, safe.h); ctx.setLineDash([]);
  const mid = { x: stage.x + stage.w / 2, y: stage.y + stage.h / 2 };
  ctx.beginPath(); ctx.moveTo(mid.x - 9, mid.y); ctx.lineTo(mid.x + 9, mid.y); ctx.moveTo(mid.x, mid.y - 9); ctx.lineTo(mid.x, mid.y + 9); ctx.stroke();
  ctx.font = `700 ${Math.max(10, Math.min(13, stage.h * 0.03))}px ${FONT}`; ctx.textAlign = "left"; ctx.textBaseline = "top";
  ctx.fillStyle = "rgba(6,10,20,0.75)"; ctx.fillRect(stage.x + 10, stage.y + 10, 92, 20);
  ctx.fillStyle = withAlpha(accent, 0.95); ctx.fillText("CAM 1 · LIVE", stage.x + 16, stage.y + 14);
  ctx.restore();
}

/** Shown instead of lyrics: the live state of the chain, so the picture explains what you hear. */
function drawStatusFooter(ctx: CanvasRenderingContext2D, rect: Rect, inputs: FrameInputs, accent: string) {
  glassPanel(ctx, rect, accent, 14, 0.5);
  const meters = inputs.meters;
  const chips: Array<{ text: string; on: boolean }> = [
    { text: `KEY ${inputs.keyLabel.toUpperCase()}`, on: true },
    { text: inputs.tuneEnabled ? "AUTOPITCH ON" : "AUTOPITCH OFF", on: inputs.tuneEnabled },
    { text: meters && meters.noiseReductionDb < -0.5 ? `NOISE −${Math.abs(Math.round(meters.noiseReductionDb))} dB` : "NOISE OFF", on: Boolean(meters && meters.noiseReductionDb < -0.5) },
  ];
  if (meters && meters.latencySamples > 0) chips.push({ text: `DELAY ${Math.round((meters.latencySamples / (meters.sampleRate || 48000)) * 1000)} ms`, on: false });
  const size = Math.max(11, Math.min(20, rect.h * 0.3));
  ctx.save();
  ctx.font = `700 ${size}px ${FONT}`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  const gap = size * 0.7, padX = size * 0.8, chipH = size * 1.9;
  const widths = chips.map((chip) => ctx.measureText(chip.text).width + padX * 2);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (chips.length - 1);
  let x = rect.x + Math.max(12, (rect.w - total) / 2);
  const y = rect.y + (rect.h - chipH) / 2;
  chips.forEach((chip, index) => {
    roundedRect(ctx, x, y, widths[index]!, chipH, chipH / 2);
    ctx.fillStyle = chip.on ? withAlpha(accent, 0.22) : "rgba(255,255,255,0.07)"; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = chip.on ? withAlpha(accent, 0.85) : "rgba(255,255,255,0.18)"; ctx.stroke();
    ctx.fillStyle = chip.on ? "#ffffff" : "rgba(255,255,255,0.6)";
    ctx.fillText(chip.text, x + padX, y + chipH / 2 + 1);
    x += widths[index]! + gap;
  });
  ctx.restore();
}

function hasLyrics(look: LookSettings, lyrics: ActiveLyrics | null): boolean {
  return look.showLyrics && Boolean(lyrics && (lyrics.current || lyrics.next));
}

function drawLyrics(ctx: CanvasRenderingContext2D, rect: Rect, lyrics: ActiveLyrics | null, accent: string, big: boolean) {
  if (!lyrics || (!lyrics.current && !lyrics.next)) return;
  ctx.save();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const cx = rect.x + rect.w / 2;
  const maxWidth = rect.w * 0.96;
  if (big) {
    const size = fitFont(ctx, lyrics.current || lyrics.next, 800, maxWidth, Math.round(rect.h * 0.26), 18);
    const cy = rect.y + rect.h / 2;
    ctx.fillStyle = "rgba(255,255,255,0.35)"; fitFont(ctx, lyrics.previous, 600, maxWidth, Math.round(size * 0.55), 12); ctx.fillText(lyrics.previous, cx, cy - size * 1.5);
    fitFont(ctx, lyrics.current || lyrics.next, 800, maxWidth, size, 18);
    ctx.shadowColor = withAlpha(accent, 0.9); ctx.shadowBlur = 18; ctx.fillStyle = "#ffffff";
    ctx.fillText(lyrics.current || lyrics.next, cx, cy);
    ctx.shadowBlur = 0; ctx.fillStyle = "rgba(255,255,255,0.45)"; fitFont(ctx, lyrics.next, 600, maxWidth, Math.round(size * 0.6), 12); ctx.fillText(lyrics.next, cx, cy + size * 1.4);
  } else {
    glassPanel(ctx, rect, accent, 14, 0.5);
    const line = lyrics.current || lyrics.next;
    const size = fitFont(ctx, line, 700, maxWidth - 24, Math.round(rect.h * 0.46), 14);
    const cy = rect.y + rect.h * (lyrics.next && lyrics.current ? 0.4 : 0.5);
    ctx.fillStyle = "rgba(255,255,255,0.35)"; ctx.fillText(line, cx, cy);
    const width = Math.min(maxWidth - 24, ctx.measureText(line).width);
    ctx.save(); ctx.beginPath(); ctx.rect(cx - width / 2, cy - size, width * lyrics.progress, size * 2); ctx.clip();
    ctx.fillStyle = "#ffffff"; ctx.shadowColor = withAlpha(accent, 0.9); ctx.shadowBlur = 10; ctx.fillText(line, cx, cy); ctx.restore();
    if (lyrics.current && lyrics.next) { fitFont(ctx, lyrics.next, 600, maxWidth - 24, Math.round(size * 0.6), 11); ctx.fillStyle = "rgba(255,255,255,0.55)"; ctx.fillText(lyrics.next, cx, rect.y + rect.h * 0.78); }
  }
  ctx.restore();
}

function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function drawBadge(ctx: CanvasRenderingContext2D, rect: Rect, inputs: FrameInputs, look: LookSettings) {
  const size = Math.max(11, Math.min(20, rect.h * 0.7));
  ctx.save();
  ctx.font = `700 ${size}px ${FONT}`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  const pulse = inputs.recording ? 0.6 + 0.4 * Math.sin(inputs.nowMs / 260) : 0.35;
  ctx.fillStyle = `rgba(239,68,68,${pulse})`;
  ctx.beginPath(); ctx.arc(rect.x + size * 0.6, rect.y + rect.h / 2, size * 0.42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.fillText(`${inputs.recording ? "REC" : "READY"}  ${formatClock(inputs.elapsedSeconds)}`, rect.x + size * 1.5, rect.y + rect.h / 2);
  ctx.textAlign = "right"; ctx.fillStyle = withAlpha(look.accent, 0.95);
  ctx.fillText(inputs.presetLabel, rect.x + rect.w, rect.y + rect.h / 2);
  ctx.restore();
}

function drawTitle(ctx: CanvasRenderingContext2D, stage: Rect, look: LookSettings) {
  if (!look.title && !look.subtitle) return;
  const barHeight = Math.max(44, stage.w * 0.045, stage.h * 0.13);
  const width = Math.min(stage.w * 0.8, Math.max(220, stage.w * 0.5));
  const x = stage.x + stage.w * 0.04, y = stage.y + stage.h - barHeight - stage.h * 0.05;
  ctx.save();
  ctx.fillStyle = "rgba(6,10,20,0.72)"; roundedRect(ctx, x, y, width, barHeight, 8); ctx.fill();
  ctx.fillStyle = look.accent; ctx.fillRect(x, y, 5, barHeight);
  ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff";
  if (look.title) { fitFont(ctx, look.title, 800, width - 24, Math.round(barHeight * 0.42), 12); ctx.fillText(look.title, x + 16, y + barHeight * (look.subtitle ? 0.34 : 0.5)); }
  if (look.subtitle) { fitFont(ctx, look.subtitle, 500, width - 24, Math.round(barHeight * 0.3), 10); ctx.fillStyle = "rgba(255,255,255,0.75)"; ctx.fillText(look.subtitle, x + 16, y + barHeight * 0.72); }
  ctx.restore();
}

function drawBeams(ctx: CanvasRenderingContext2D, width: number, height: number, accent: string, energy: number, t: number) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 4; i++) {
    const originX = width * (0.15 + i * 0.23);
    const sway = Math.sin(t / 1600 + i * 1.7) * width * 0.12;
    const gradient = ctx.createLinearGradient(originX, 0, originX + sway, height);
    gradient.addColorStop(0, withAlpha(accent, 0.12 + energy * 0.28));
    gradient.addColorStop(1, withAlpha(accent, 0));
    ctx.fillStyle = gradient;
    ctx.beginPath(); ctx.moveTo(originX - 12, 0); ctx.lineTo(originX + 12, 0); ctx.lineTo(originX + sway + width * 0.12, height); ctx.lineTo(originX + sway - width * 0.12, height); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Scenes                                                              */
/* ------------------------------------------------------------------ */

export function updateCompositorState(state: CompositorState, inputs: FrameInputs, look: LookSettings) {
  const dt = state.lastTime ? Math.min(200, Math.max(1, inputs.nowMs - state.lastTime)) : 16;
  state.lastTime = inputs.nowMs;
  const meters = inputs.meters;
  state.followers.input.update(meters ? meters.inputPeakDb : -90, dt);
  const levels = spectrumBarLevels(inputs.spectrum, 8);
  const bass = levels.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
  state.bass += (bass - state.bass) * (bass > state.bass ? 0.5 : 0.1);
  const sung = meters && meters.voiced && meters.f0 > 0 ? hzToMidi(meters.f0, inputs.referenceA) : null;
  const out = sung !== null && meters ? sung + (inputs.tuneEnabled ? meters.correctionCents / 100 : 0) : null;
  const target = sung !== null && meters && inputs.tuneEnabled ? meters.targetMidi : null;
  if (look.showPitch) state.trail.push(inputs.nowMs, sung, out, target);
}

export function renderFrame(ctx: CanvasRenderingContext2D, width: number, height: number, look: LookSettings, inputs: FrameInputs, state: CompositorState) {
  updateCompositorState(state, inputs, look);
  const layout = sceneLayout(look.aspect, width, height);
  const accent = look.accent;
  const full = r(0, 0, width, height);
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;

  switch (look.scene) {
    case "minimal": {
      drawCameraImage(ctx, inputs.camera, full, look.mirrorCamera);
      applyGrade(ctx, look.grade, full);
      drawVignette(ctx, width, height, 0.35);
      const wave = r(width * 0.04, height * 0.9, width * 0.92, height * 0.07);
      drawWaveform(ctx, wave, inputs.waveform, accent);
      drawBadge(ctx, r(width * 0.04, height * 0.02, width * 0.92, Math.max(24, height * 0.05)), inputs, look);
      drawTitle(ctx, r(0, 0, width, height * 0.77), look);
      if (look.showLyrics) drawLyrics(ctx, r(width * 0.04, height * 0.78, width * 0.92, height * 0.11), inputs.lyrics, accent, false);
      break;
    }
    case "neon-stage": {
      drawCameraImage(ctx, inputs.camera, full, look.mirrorCamera);
      ctx.fillStyle = "rgba(4,6,16,0.35)"; ctx.fillRect(0, 0, width, height);
      applyGrade(ctx, look.grade === "none" ? "vivid" : look.grade, full);
      drawBeams(ctx, width, height, accent, state.bass, inputs.nowMs);
      drawVignette(ctx, width, height, 0.7);
      drawSpectrum(ctx, r(0, height * 0.8, width, height * 0.2), inputs.spectrum, accent, 64);
      if (look.showPitch) drawPitchRibbon(ctx, r(width * 0.04, height * 0.55, width * 0.92, height * 0.2), state.trail, inputs.nowMs, accent, inputs.tuneEnabled);
      drawBadge(ctx, layout.badge, inputs, look);
      drawTitle(ctx, r(0, 0, width, height * (look.aspect === "9:16" ? 0.14 : 0.2)), look);
      if (look.showLyrics) drawLyrics(ctx, r(width * 0.04, height * 0.3, width * 0.92, height * 0.2), inputs.lyrics, accent, true);
      break;
    }
    case "lyric-video": {
      const gradient = ctx.createLinearGradient(0, 0, width, height);
      const shift = (Math.sin(inputs.nowMs / 4000) + 1) / 2;
      gradient.addColorStop(0, withAlpha(accent, 0.55 + shift * 0.2)); gradient.addColorStop(0.55, "#0b1020"); gradient.addColorStop(1, withAlpha(accent, 0.3 + (1 - shift) * 0.2));
      ctx.fillStyle = "#050814"; ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
      drawBeams(ctx, width, height, accent, state.bass * 0.6, inputs.nowMs);
      const lyricsRect = look.aspect === "9:16" ? r(width * 0.05, height * 0.22, width * 0.9, height * 0.3) : r(width * 0.05, height * 0.2, width * 0.9, height * 0.38);
      drawLyrics(ctx, lyricsRect, inputs.lyrics ?? { index: -1, previous: "", current: look.title || "Add lyrics to sing along", next: "", progress: 0 }, accent, true);
      const bubble = Math.min(width, height) * (look.aspect === "9:16" ? 0.34 : 0.32);
      const cx = look.aspect === "9:16" ? width / 2 : width - bubble * 0.7, cy = look.aspect === "9:16" ? height * 0.78 : height - bubble * 0.7;
      const pulse = bubble / 2 + 8 + state.bass * 22;
      ctx.strokeStyle = withAlpha(accent, 0.8); ctx.lineWidth = 5; ctx.shadowColor = accent; ctx.shadowBlur = 20;
      ctx.beginPath(); ctx.arc(cx, cy, pulse, 0, Math.PI * 2); ctx.stroke(); ctx.shadowBlur = 0;
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, bubble / 2, 0, Math.PI * 2); ctx.clip();
      drawCameraImage(ctx, inputs.camera, r(cx - bubble / 2, cy - bubble / 2, bubble, bubble), look.mirrorCamera);
      applyGrade(ctx, look.grade, r(cx - bubble / 2, cy - bubble / 2, bubble, bubble));
      ctx.restore();
      if (look.showPitch) {
        const ribbon = look.aspect === "9:16" ? r(width * 0.05, height * 0.56, width * 0.9, height * 0.12) : r(width * 0.05, height * 0.64, width * 0.55, height * 0.18);
        drawPitchRibbon(ctx, ribbon, state.trail, inputs.nowMs, accent, inputs.tuneEnabled);
      }
      drawBadge(ctx, layout.badge, inputs, look);
      break;
    }
    case "pro-console": {
      ctx.fillStyle = "#0a0c10"; ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = "rgba(255,255,255,0.035)"; ctx.lineWidth = 1;
      for (let x = 0; x < width; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke(); }
      for (let y = 0; y < height; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); }
      // Monitor bezel
      const bezel = r(layout.stage.x - 8, layout.stage.y - 8, layout.stage.w + 16, layout.stage.h + 16);
      roundedRect(ctx, bezel.x, bezel.y, bezel.w, bezel.h, 12); ctx.fillStyle = "#151922"; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(255,255,255,0.12)"; ctx.stroke();
      ctx.save(); roundedRect(ctx, layout.stage.x, layout.stage.y, layout.stage.w, layout.stage.h, 6); ctx.clip();
      drawCameraImage(ctx, inputs.camera, layout.stage, look.mirrorCamera); applyGrade(ctx, look.grade, layout.stage); ctx.restore();
      drawMonitorOverlay(ctx, layout.stage, accent);
      drawTitle(ctx, layout.stage, look);
      if (look.showPitch) { drawPitchRibbon(ctx, layout.pitch, state.trail, inputs.nowMs, accent, inputs.tuneEnabled); drawPanelLabel(ctx, layout.pitch, inputs.tuneEnabled ? `PITCH · ${inputs.keyLabel.toUpperCase()}` : "PITCH", accent); }
      if (look.showMeters) { drawMeters(ctx, layout.meters, state, inputs, accent, true); drawPanelLabel(ctx, layout.meters, "INPUT · TUNER", accent); }
      glassPanel(ctx, layout.spectrum, accent, 12, 0.8); drawSpectrum(ctx, r(layout.spectrum.x + 8, layout.spectrum.y + 8, layout.spectrum.w - 16, layout.spectrum.h - 16), inputs.spectrum, accent, 28); drawPanelLabel(ctx, layout.spectrum, "SPECTRUM", accent);
      if (hasLyrics(look, inputs.lyrics)) drawLyrics(ctx, layout.lyrics, inputs.lyrics, accent, false); else drawStatusFooter(ctx, layout.lyrics, inputs, accent);
      drawBadge(ctx, layout.badge, inputs, look);
      break;
    }
    default: {
      drawBlurredBackdrop(ctx, state, inputs.camera, width, height, look.mirrorCamera);
      ctx.fillStyle = "rgba(5,8,18,0.62)"; ctx.fillRect(0, 0, width, height);
      drawVignette(ctx, width, height, 0.55);
      const glow = 12 + state.bass * 26;
      ctx.save(); ctx.shadowColor = withAlpha(accent, 0.75); ctx.shadowBlur = glow; roundedRect(ctx, layout.stage.x, layout.stage.y, layout.stage.w, layout.stage.h, 18); ctx.fillStyle = "#000"; ctx.fill(); ctx.restore();
      ctx.save(); roundedRect(ctx, layout.stage.x, layout.stage.y, layout.stage.w, layout.stage.h, 18); ctx.clip();
      drawCameraImage(ctx, inputs.camera, layout.stage, look.mirrorCamera); applyGrade(ctx, look.grade, layout.stage); ctx.restore();
      roundedRect(ctx, layout.stage.x, layout.stage.y, layout.stage.w, layout.stage.h, 18); ctx.lineWidth = 2.5; ctx.strokeStyle = withAlpha(accent, 0.85); ctx.stroke();
      drawTitle(ctx, layout.stage, look);
      if (look.showPitch) drawPitchRibbon(ctx, layout.pitch, state.trail, inputs.nowMs, accent, inputs.tuneEnabled);
      if (look.showMeters) drawMeters(ctx, layout.meters, state, inputs, accent, false);
      glassPanel(ctx, layout.spectrum, accent, 12); drawSpectrum(ctx, r(layout.spectrum.x + 8, layout.spectrum.y + 8, layout.spectrum.w - 16, layout.spectrum.h - 16), inputs.spectrum, accent, 28);
      if (hasLyrics(look, inputs.lyrics)) drawLyrics(ctx, layout.lyrics, inputs.lyrics, accent, false); else drawStatusFooter(ctx, layout.lyrics, inputs, accent);
      drawBadge(ctx, layout.badge, inputs, look);
    }
  }
  ctx.restore();
}
