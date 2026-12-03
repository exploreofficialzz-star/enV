/**
 * The part of `scripts/browser-check.mjs` that runs INSIDE the browser. The runner serves the engine's own `.ts` files (turned into
 * JavaScript on the fly) and this module imports them by path, so the browser runs exactly the code the tests run. Each check returns
 * { status: "pass" | "fail" | "skip", detail, ... }; nothing here throws out to the runner.
 */
import { GENERATORS } from "/src/lib/scene-studio/registry.ts";
import { drawGenerator } from "/src/lib/scene-studio/generators.ts";
import { drawOps, PLAIN_STYLE } from "/src/lib/scene-studio/generator-draw.ts";
import { parseFormula } from "/src/lib/scene-studio/generator-expr.ts";
import { LOOK_PRESETS, LOOK_PRESET_DEFAULTS } from "/src/lib/scene-studio/constants.ts";
import { planLook } from "/src/lib/scene-studio/look-plan.ts";
import { LOOK_FRAGMENT_SHADER, LOOK_SHADER_UNIFORMS, lookUniforms } from "/src/lib/scene-studio/look-shader.ts";
import { exportMp4, makeWebCodecsAdapters } from "/src/lib/scene-studio/export-video.ts";

const pass = (detail, more = {}) => ({ status: "pass", detail, ...more });
const fail = (detail, more = {}) => ({ status: "fail", detail, ...more });
const skip = (detail, more = {}) => ({ status: "skip", detail, ...more });
const guarded = (name, fn) => async (...args) => {
  try {
    return await fn(...args);
  } catch (e) {
    return fail(`${name} threw: ${e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e}`);
  }
};

/** Every number in a drawing is a real number (a NaN written to JSON becomes null). */
function allFinite(value) {
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(allFinite);
  if (value && typeof value === "object") return Object.values(value).every(allFinite);
  return true;
}

// ---- 1. every generator, in three looks ------------------------------------------------------------------------------------------

const SHEET = { cols: 5, cellW: 384, cellH: 216 };
const PAPER = "#e9e4d8";

const generatorSheets = guarded("generatorSheets", async () => {
  const notReady = GENERATORS.filter((g) => g.ready !== true).map((g) => g.name);
  const problems = [];
  const images = {};
  const share = {};
  for (const look of ["plain", "pencil", "line"]) {
    const rows = Math.ceil(GENERATORS.length / SHEET.cols);
    const canvas = document.createElement("canvas");
    canvas.width = SHEET.cols * SHEET.cellW;
    canvas.height = rows * SHEET.cellH;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    GENERATORS.forEach((spec, i) => {
      const x = (i % SHEET.cols) * SHEET.cellW;
      const y = Math.floor(i / SHEET.cols) * SHEET.cellH;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, SHEET.cellW, SHEET.cellH);
      ctx.clip();
      ctx.translate(x, y);
      ctx.scale(SHEET.cellW / 1280, SHEET.cellH / 720);
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, 1280, 720);
      const drawing = drawGenerator(spec.name, {}, { width: 1280, height: 720, time: 10, seed: 7, ink: "#111111", line: 3, outlineOnly: look === "line" });
      if (!allFinite(JSON.parse(JSON.stringify(drawing.ops)))) problems.push(`${spec.name}: a number is not finite`);
      if (drawing.notes.length > 0) problems.push(`${spec.name}: ${drawing.notes[0]}`);
      const style = look === "line" ? { outlineOnly: true, wobble: null } : look === "pencil" ? { outlineOnly: false, wobble: { seed: 7, amplitudePx: 2.2, wavelengthPx: 40 } } : PLAIN_STYLE;
      drawOps(ctx, drawing.ops, style);
      ctx.restore();
      // how much of the cell is not the paper: something was drawn
      const data = ctx.getImageData(x, y, SHEET.cellW, SHEET.cellH).data;
      let marked = 0;
      for (let p = 0; p < data.length; p += 4) if (Math.abs(data[p] - 0xe9) + Math.abs(data[p + 1] - 0xe4) + Math.abs(data[p + 2] - 0xd8) > 36) marked++;
      const fraction = marked / (SHEET.cellW * SHEET.cellH);
      share[`${look}/${spec.name}`] = Math.round(fraction * 10000) / 100;
      if (fraction < 0.003) problems.push(`${look}/${spec.name}: only ${(fraction * 100).toFixed(2)}% of the picture is drawn on`);
      ctx.fillStyle = "#cc3333";
      ctx.font = "13px sans-serif";
      ctx.fillText(`${spec.name} (${look})`, x + 6, y + SHEET.cellH - 6);
    });
    images[look] = canvas.toDataURL("image/png");
  }
  if (notReady.length > 0) problems.push(`not drawn yet: ${notReady.join(", ")}`);
  return problems.length === 0 ? pass(`${GENERATORS.length} generators draw something in the plain, pencil and line looks, with finite numbers and no notes`, { images, share }) : fail(problems.join("; "), { images, share });
});

// ---- 2. the committed vectors, replayed in this browser ------------------------------------------------------------------------------

function diff(a, b, tolerance, path) {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= tolerance ? null : `${path}: ${a} vs ${b}`;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${path}: ${a.length} items vs ${b.length}`;
    for (let i = 0; i < a.length; i++) {
      const d = diff(a[i], b[i], tolerance, `${path}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.join() !== kb.join()) return `${path}: fields ${ka.join()} vs ${kb.join()}`;
    for (const k of ka) {
      const d = diff(a[k], b[k], tolerance, `${path}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return a === b ? null : `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
}

const vectors = guarded("vectors", async () => {
  const response = await fetch("/apps/shared/scene-studio/generator-vectors.json");
  const file = await response.json();
  const problems = [];
  for (const c of file.cases) {
    const out = drawGenerator(c.generator, c.params, { ...file.canvas, time: c.time });
    const d = diff(JSON.parse(JSON.stringify(out.ops)), c.ops, file.tolerance, `${c.name}.ops`) ?? diff(out.notes, c.notes, 0, `${c.name}.notes`);
    if (d) problems.push(d);
  }
  const rounded = (v) => {
    const r = Math.round(v * 1e9) / 1e9;
    return Number.isFinite(r) ? r : String(r);
  };
  for (const f of file.formulas) {
    const parsed = parseFormula(f.text);
    const got = file.formulaXs.map((x) => (parsed.ok ? rounded(parsed.evaluate(x)) : null));
    const d = diff(got, f.values, 1e-8, `formula ${f.text}`);
    if (d) problems.push(d);
  }
  for (const f of file.formulasXY) {
    const parsed = parseFormula(f.text, true);
    const got = file.formulaXYs.map(([x, y]) => (parsed.ok ? rounded(parsed.evaluate(x, y)) : null));
    const d = diff(got, f.values, 1e-8, `formula ${f.text}`);
    if (d) problems.push(d);
  }
  return problems.length === 0
    ? pass(`${file.cases.length} generator cases and ${file.formulas.length + file.formulasXY.length} formulas give the committed numbers in this browser`)
    : fail(`${problems.length} differ, first: ${problems[0]}`);
});

// ---- 3. the look shader, compiled and run on the graphics card ---------------------------------------------------------------------------

const VERTEX = "attribute vec2 position; varying vec2 vUV; void main(void) { vUV = position * 0.5 + 0.5; gl_Position = vec4(position, 0.0, 1.0); }";

const lookShader = guarded("lookShader", async () => {
  const W = 256;
  const H = 144;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, premultipliedAlpha: false, antialias: false });
  if (!gl) return skip("this browser has no WebGL2");
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`shader did not compile: ${gl.getShaderInfoLog(shader)}`);
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, LOOK_FRAGMENT_SHADER));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`shader did not link: ${gl.getProgramInfoLog(program)}`);
  gl.useProgram(program);
  const missing = LOOK_SHADER_UNIFORMS.filter((name) => gl.getUniformLocation(program, name) === null);
  if (missing.length > 0) throw new Error(`the shader does not use the uniforms ${missing.join(", ")} (the compiler removed them, or the names differ)`);

  // a test card: a gradient, a dark block, a red disc, and a see-through strip down the right
  const card = document.createElement("canvas");
  card.width = W;
  card.height = H;
  const c2 = card.getContext("2d");
  const gradient = c2.createLinearGradient(0, 0, W, 0);
  gradient.addColorStop(0, "#2a6fdb");
  gradient.addColorStop(1, "#f3c969");
  c2.fillStyle = gradient;
  c2.fillRect(0, 0, W * 0.8, H);
  c2.fillStyle = "#1c1c1c";
  c2.fillRect(20, 20, 60, 50);
  c2.fillStyle = "#d83a3a";
  c2.beginPath();
  c2.arc(130, 90, 30, 0, Math.PI * 2);
  c2.fill();
  const cardPixels = c2.getImageData(0, 0, W, H).data;

  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, card);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.uniform1i(gl.getUniformLocation(program, "textureSampler"), 0);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  gl.viewport(0, 0, W, H);

  const render = (uniforms) => {
    for (const name of LOOK_SHADER_UNIFORMS) {
      const where = gl.getUniformLocation(program, name);
      const v = uniforms[name];
      if (typeof v === "number") gl.uniform1f(where, v);
      else if (v.length === 2) gl.uniform2fv(where, v);
      else if (v.length === 3) gl.uniform3fv(where, v);
      else gl.uniform4fv(where, v);
    }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const out = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out);
    // readPixels starts at the bottom row; the card's first row is the top, so flip to compare
    const flipped = new Uint8Array(out.length);
    for (let y = 0; y < H; y++) flipped.set(out.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    return flipped;
  };
  const meanDiff = (a, b) => {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    return sum / a.length;
  };

  const problems = [];
  const summary = {};
  for (const preset of LOOK_PRESETS) {
    const d = LOOK_PRESET_DEFAULTS[preset];
    const plan = planLook({ preset, dimension: d.dimension, lineWeight: d.lineWeight, paper: d.paper, wobble: d.wobble, onTwos: d.onTwos }, { width: W, height: H }, "#f4efe3");
    const uniforms = lookUniforms(plan, { width: W, height: H }, 0, 7, false);
    const first = render(uniforms);
    const second = render(uniforms);
    if (gl.getError() !== gl.NO_ERROR) problems.push(`${preset}: a graphics error was raised`);
    if (meanDiff(first, second) !== 0) problems.push(`${preset}: two renders of the same frame differ`);
    const changed = meanDiff(first, cardPixels);
    summary[preset] = Math.round(changed * 100) / 100;
    if (preset === "realistic") {
      if (changed > 1.5) problems.push(`realistic should leave the picture alone but changed it by ${changed.toFixed(2)}`);
    } else if (changed < 1) problems.push(`${preset} did not change the picture (mean change ${changed.toFixed(2)})`);
    if (uniforms.paperOn > 0.5) {
      // the see-through strip must be filled with the paper colour (plus a little grain)
      const px = (H / 2 | 0) * W * 4 + (W - 10) * 4;
      const paper = uniforms.paperColour.map((v) => v * 255);
      const off = Math.max(...paper.map((v, k) => Math.abs(first[px + k] - v)));
      if (first[px + 3] !== 255 || off > 14) problems.push(`${preset}: the see-through strip is [${[...first.subarray(px, px + 4)]}], not the paper ${paper.map(Math.round)}`);
    }
  }
  return problems.length === 0
    ? pass(`the look shader compiles and links, and all ${LOOK_PRESETS.length} looks run on it (mean change from the test card per look: ${JSON.stringify(summary)})`)
    : fail(problems.join("; "));
});

// ---- 4. a real MP4 from WebCodecs, read back and played ------------------------------------------------------------------------------

function readBoxes(bytes, view, start, end) {
  const out = [];
  let at = start;
  while (at + 8 <= end) {
    let size = view.getUint32(at);
    const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    let header = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) size = end - at;
    if (size < 8) break;
    out.push({ type, start: at, header, end: at + size });
    at += size;
  }
  return out;
}

/** What is inside the file: the top-level boxes, and for each track its kind, sample type and how many samples. */
function describeMp4(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const top = readBoxes(bytes, view, 0, bytes.length);
  const tracks = [];
  const moov = top.find((b) => b.type === "moov");
  if (moov) {
    for (const trak of readBoxes(bytes, view, moov.start + moov.header, moov.end).filter((b) => b.type === "trak")) {
      const mdia = readBoxes(bytes, view, trak.start + trak.header, trak.end).find((b) => b.type === "mdia");
      if (!mdia) continue;
      const parts = readBoxes(bytes, view, mdia.start + mdia.header, mdia.end);
      const hdlr = parts.find((b) => b.type === "hdlr");
      const minf = parts.find((b) => b.type === "minf");
      const stbl = minf && readBoxes(bytes, view, minf.start + minf.header, minf.end).find((b) => b.type === "stbl");
      const sizes = stbl ? readBoxes(bytes, view, stbl.start + stbl.header, stbl.end) : [];
      const stsd = sizes.find((b) => b.type === "stsd");
      const stsz = sizes.find((b) => b.type === "stsz");
      const kindAt = hdlr ? hdlr.start + hdlr.header + 8 : 0;
      tracks.push({
        kind: hdlr ? String.fromCharCode(...bytes.subarray(kindAt, kindAt + 4)) : "?",
        sample: stsd ? String.fromCharCode(...bytes.subarray(stsd.start + stsd.header + 12, stsd.start + stsd.header + 16)) : "?",
        samples: stsz ? view.getUint32(stsz.start + stsz.header + 8) : 0,
      });
    }
  }
  return { boxes: top.map((b) => b.type), tracks };
}

const once = (target, name, ms) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for "${name}" after ${ms} ms`)), ms);
    target.addEventListener(name, () => (clearTimeout(timer), resolve()), { once: true });
    target.addEventListener("error", () => (clearTimeout(timer), reject(new Error(`the video element reported an error (${target.error ? target.error.message : "unknown"})`))), { once: true });
  });

function bytesToBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const W = 320;
const H = 180;
const FPS = 12;
const FRAMES = 24;

async function exportAndPlay(withAudio) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const squareX = (frame) => 20 + frame * 10; // a red square moves 10 pixels per frame, so any frame says where it was drawn
  const source = {
    width: W,
    height: H,
    fps: FPS,
    frameCount: FRAMES,
    async renderFrame(frame) {
      ctx.fillStyle = "#243447";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#e23b3b";
      ctx.fillRect(squareX(frame) - 15, 75, 30, 30);
      return canvas;
    },
  };
  const adapters = makeWebCodecsAdapters(window);
  if (!adapters) return skip("this browser has no VideoEncoder");
  const sampleRate = 44100;
  const audio = withAudio ? { sampleRate, samples: Float32Array.from({ length: sampleRate * 2 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / sampleRate)) } : null;
  const bytes = await exportMp4({ source, audio, quality: "medium", video: adapters.video, audioEncoder: withAudio ? adapters.audio : undefined });
  const info = describeMp4(bytes);
  const problems = [];
  if (info.boxes.join() !== "ftyp,moov,mdat" && info.boxes.join() !== "ftyp,mdat,moov") problems.push(`unexpected boxes ${info.boxes.join()}`);
  const video = info.tracks.find((t) => t.kind === "vide");
  if (!video || video.sample !== "avc1" || video.samples !== FRAMES) problems.push(`video track is ${JSON.stringify(video)}, expected avc1 with ${FRAMES} samples`);
  if (withAudio && !info.tracks.some((t) => t.kind === "soun" && t.sample === "mp4a" && t.samples > 0)) problems.push(`no AAC track: ${JSON.stringify(info.tracks)}`);

  const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
  const player = document.createElement("video");
  player.muted = true;
  player.preload = "auto";
  player.src = url;
  document.body.append(player);
  try {
    await once(player, "loadedmetadata", 10000);
    if (Math.abs(player.duration - FRAMES / FPS) > 0.25) problems.push(`it plays for ${player.duration.toFixed(2)} s, not ${(FRAMES / FPS).toFixed(2)}`);
    if (player.videoWidth !== W || player.videoHeight !== H) problems.push(`it is ${player.videoWidth}x${player.videoHeight}, not ${W}x${H}`);
    // `seeked` can fire a moment before the new picture is on screen, so read the frame again until it shows the square (at most 2 s):
    // it can only get there if the decoded frame really has the square where it was drawn
    const locate = () => {
      ctx.drawImage(player, 0, 0, W, H);
      const data = ctx.getImageData(0, 0, W, H).data;
      let sum = 0;
      let count = 0;
      for (let p = 0; p < data.length; p += 4) {
        if (data[p] > 170 && data[p + 1] < 110 && data[p + 2] < 110) {
          sum += (p / 4) % W;
          count++;
        }
      }
      return { count, centre: count > 0 ? sum / count : -1 };
    };
    for (const frame of [3, 12, 20]) {
      player.currentTime = (frame + 0.5) / FPS;
      await once(player, "seeked", 10000);
      let seen = locate();
      for (let tries = 0; tries < 40 && (seen.count < 300 || Math.abs(seen.centre - squareX(frame)) > 16); tries++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        seen = locate();
      }
      if (seen.count < 300 || Math.abs(seen.centre - squareX(frame)) > 16) problems.push(`frame ${frame}: the red square is at x=${seen.centre.toFixed(0)} (${seen.count} px), expected about ${squareX(frame)}`);
    }
  } finally {
    player.remove();
    URL.revokeObjectURL(url);
  }
  return problems.length === 0
    ? pass(`${bytes.length} bytes, ${info.boxes.join(" ")}, ${info.tracks.map((t) => `${t.kind}/${t.sample}/${t.samples}`).join(" ")}; it plays for ${FRAMES / FPS} s and the moving square is where it was drawn at three different moments`, { base64: withAudio ? undefined : bytesToBase64(bytes) })
    : fail(problems.join("; "));
}

const mp4Video = guarded("mp4Video", () => exportAndPlay(false));

const mp4Audio = guarded("mp4Audio", async () => {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return skip("this browser has no AudioEncoder, so the video would be silent (the app says so)");
  const support = await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: 44100, numberOfChannels: 1, bitrate: 128000 });
  if (!support.supported) return skip("this browser cannot encode AAC, so sound in the video could not be tested here");
  return exportAndPlay(true);
});

window.__check = { generatorSheets, vectors, lookShader, mp4Video, mp4Audio };
window.__checkReady = true;
