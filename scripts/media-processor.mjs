#!/usr/bin/env node
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFormDataBounded, RequestBodyError } from "../backend/request-body.mjs";
import { createMediaJobAdmission } from "./media/processor-admission.mjs";

const HOST = process.env.MEDIA_HOST || "0.0.0.0";
const PORT = Number(process.env.MEDIA_PORT || 8787);
const MAX_BYTES = Number(process.env.MEDIA_MAX_BYTES || 50 * 1024 * 1024);
const MAX_REQUEST_BYTES = MAX_BYTES + 2 * 1024 * 1024;
const FFMPEG_BIN = process.env.FFMPEG_BIN || "ffmpeg";
const ALLOWED_ORIGIN = process.env.MEDIA_ALLOWED_ORIGIN || "*";
const MEDIA_ADMISSION = createMediaJobAdmission(process.env.MEDIA_MAX_CONCURRENT_JOBS ?? 1);

const AUDIO_OUTPUT_FORMATS = Object.freeze({
  mp3: { ext: "mp3", mime: "audio/mpeg" },
  wav: { ext: "wav", mime: "audio/wav" },
  flac: { ext: "flac", mime: "audio/flac" },
  ogg: { ext: "ogg", mime: "audio/ogg" },
  m4a: { ext: "m4a", mime: "audio/mp4" },
  opus: { ext: "opus", mime: "audio/ogg" },
  aiff: { ext: "aiff", mime: "audio/aiff" },
});

const OPERATIONS = {
  "video-to-mp4": { ext: "mp4", mime: "video/mp4", args: (i, o) => ["-i", i, "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", o] },
  "video-to-mp3": { ext: "mp3", mime: "audio/mpeg", args: (i, o) => ["-i", i, "-vn", "-c:a", "libmp3lame", "-b:a", "192k", o] },
  "video-to-gif": { ext: "gif", mime: "image/gif", args: (i, o) => ["-i", i, "-vf", "fps=12,scale=720:-1:flags=lanczos", "-loop", "0", o] },
  "video-to-webm": { ext: "webm", mime: "video/webm", args: (i, o) => ["-i", i, "-map", "0:v:0", "-map", "0:a?", "-c:v", "libvpx-vp9", "-crf", "32", "-b:v", "0", "-c:a", "libopus", "-b:a", "128k", o] },
  "video-to-mov": { ext: "mov", mime: "video/quicktime", args: (i, o) => ["-i", i, "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", o] },
  "video-to-avi": { ext: "avi", mime: "video/x-msvideo", args: (i, o) => ["-i", i, "-map", "0:v:0", "-map", "0:a?", "-c:v", "mpeg4", "-q:v", "5", "-c:a", "mp3", "-b:a", "128k", o] },
  "video-resize": { ext: "mp4", mime: "video/mp4", args: (i, o, p) => { const w=Math.max(2,Math.min(7680,Math.round(Number(p.width||1280)/2)*2)); const h=Math.max(2,Math.min(4320,Math.round(Number(p.height||720)/2)*2)); return ["-i", i, "-vf", `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`, "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", o]; } },
  "video-crop": { ext: "mp4", mime: "video/mp4", args: (i, o, p) => { const w=Math.max(2,Math.round(Number(p.width||1280)/2)*2); const h=Math.max(2,Math.round(Number(p.height||720)/2)*2); const x=Math.max(0,Math.round(Number(p.x||0))); const y=Math.max(0,Math.round(Number(p.y||0))); return ["-i", i, "-vf", `crop=${w}:${h}:${x}:${y}`, "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", o]; } },
  "video-rotate": { ext: "mp4", mime: "video/mp4", args: (i, o, p) => { const angle=String(p.angle||90); const vf=angle==="90"?"transpose=1":angle==="270"?"transpose=2":angle==="180"?"hflip,vflip":"null"; return ["-i", i, "-vf", vf, "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", o]; } },
  "video-mute": { ext: "mp4", mime: "video/mp4", args: (i, o) => ["-i", i, "-map", "0:v:0", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-movflags", "+faststart", o] },
  "video-fps": { ext: "mp4", mime: "video/mp4", args: (i, o, p) => ["-i", i, "-vf", `fps=${Math.max(1,Math.min(120,Number(p.fps||30)))}`, "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", o] },
  "video-bitrate": { ext: "mp4", mime: "video/mp4", args: (i, o, p) => ["-i", i, "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-b:v", `${Math.max(100,Math.min(50000,Number(p.bitrate||2500)))}k`, "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", o] },
  "video-compress": { ext: "mp4", mime: "video/mp4", args: (i, o, p) => ["-i", i, "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", String(clamp(Number(p.crf ?? 28), 18, 40)), "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", o] },
  "video-trim": { ext: "mp4", mime: "video/mp4", args: (i, o, p) => ["-ss", String(Math.max(0, Number(p.start ?? 0))), "-i", i, "-t", String(Math.max(0.05, Number(p.duration ?? 1))), "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", o] },
  "audio-to-mp3": { ext: "mp3", mime: "audio/mpeg", args: (i, o) => ["-i", i, "-c:a", "libmp3lame", "-b:a", "192k", o] },
  "audio-to-wav": { ext: "wav", mime: "audio/wav", args: (i, o) => ["-i", i, "-c:a", "pcm_s16le", o] },
  "audio-to-ogg": { ext: "ogg", mime: "audio/ogg", args: (i, o) => ["-i", i, "-c:a", "libopus", "-b:a", "128k", o] },
  "audio-to-flac": { ext: "flac", mime: "audio/flac", args: (i, o) => ["-i", i, "-c:a", "flac", "-compression_level", "5", o] },
  "audio-convert": {
    resolveOutput: (params) => AUDIO_OUTPUT_FORMATS[String(params.format ?? "mp3").toLowerCase()] ?? null,
    args: (input, output, params) => {
      const format = String(params.format ?? "mp3").toLowerCase();
      if (!AUDIO_OUTPUT_FORMATS[format]) throw new Error("Choose a supported audio output format.");
      const args = ["-i", input, "-map", "0:a:0", "-vn", "-map_metadata", params.clearMetadata === true ? "-1" : "0"];
      const sampleRate = Number(params.sampleRate);
      if (Number.isFinite(sampleRate) && sampleRate > 0) args.push("-ar", String(Math.round(clamp(sampleRate, 8000, 192000))));
      const channels = Number(params.channels);
      if (channels === 1 || channels === 2) args.push("-ac", String(channels));
      const bitrate = Math.round(clamp(Number(params.bitrate ?? 192), 64, 320));
      if (format === "mp3") args.push("-c:a", "libmp3lame", "-b:a", bitrate + "k", "-id3v2_version", "3");
      else if (format === "wav") args.push("-c:a", "pcm_s16le");
      else if (format === "flac") args.push("-c:a", "flac", "-compression_level", "5");
      else if (format === "ogg") args.push("-c:a", "libvorbis", "-b:a", bitrate + "k");
      else if (format === "m4a") args.push("-c:a", "aac", "-b:a", bitrate + "k", "-movflags", "+faststart");
      else if (format === "opus") args.push("-c:a", "libopus", "-b:a", bitrate + "k", "-f", "opus");
      else if (format === "aiff") args.push("-c:a", "pcm_s16be");
      const tagFields = [
        ["title", "title"], ["artist", "artist"], ["album", "album"],
        ["albumArtist", "album_artist"], ["year", "date"], ["genre", "genre"],
        ["trackNumber", "track"], ["discNumber", "disc"], ["composer", "composer"],
        ["publisher", "publisher"], ["copyright", "copyright"], ["bpm", "BPM"],
        ["comment", "comment"], ["lyrics", "lyrics"], ["language", "language"],
        ["grouping", "grouping"], ["description", "description"], ["encodedBy", "encoded_by"],
      ];
      for (const [field, tag] of tagFields) {
        const raw = params[field];
        if (raw == null) continue;
        const value = String(raw).split("").map((character) => {
          const code = character.charCodeAt(0);
          return code < 32 || code === 127 ? " " : character;
        }).join("").trim().slice(0, field === "lyrics" ? 8000 : 512);
        if (value) args.push("-metadata", tag + "=" + value);
      }
      return [...args, output];
    },
  },
  "video-resolution": { ext: "mp4", mime: "video/mp4", args: (i, o, p) => { const presets={"360p":[640,360],"480p":[854,480],"720p":[1280,720],"1080p":[1920,1080],"1440p":[2560,1440],"2160p":[3840,2160]}; const [w,h]=presets[String(p.preset||"720p")]||presets["720p"]; return ["-i",i,"-vf",`scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`,"-map","0:v:0","-map","0:a?","-c:v","libx264","-preset","veryfast","-crf","23","-c:a","aac","-b:a","128k","-movflags","+faststart",o]; } },
  "video-audio-volume": { ext: "mp4", mime: "video/mp4", args: (i, o, p) => { const gain=clamp(Number(p.volume ?? 100),0,500)/100; return ["-i",i,"-map","0:v:0","-map","0:a?","-c:v","copy","-af",`volume=${gain}`,"-c:a","aac","-b:a","128k","-movflags","+faststart",o]; } },
  "audio-volume": { ext: "mp3", mime: "audio/mpeg", args: (i, o, p) => { const gain=clamp(Number(p.volume ?? 100),0,500)/100; return ["-i",i,"-af",`volume=${gain}`,"-c:a","libmp3lame","-b:a","192k",o]; } },
  "audio-bitrate": { ext: "mp3", mime: "audio/mpeg", args: (i, o, p) => { const kbps=clamp(Number(p.bitrate ?? 192),32,512); return ["-i",i,"-c:a","libmp3lame","-b:a",`${kbps}k`,o]; } },
  "audio-sample-rate": { ext: "wav", mime: "audio/wav", args: (i, o, p) => { const rate=Math.round(clamp(Number(p.sampleRate ?? 44100),8000,192000)); return ["-i",i,"-ar",String(rate),"-c:a","pcm_s16le",o]; } },
  "audio-channels": { ext: "wav", mime: "audio/wav", args: (i, o, p) => { const channels=Number(p.channels)===1?"mono":"stereo"; return ["-i",i,"-ac",channels==="mono"?"1":"2","-c:a","pcm_s16le",o]; } },
  "audio-merge": { ext: "wav", mime: "audio/wav", multi: true, args: (inputs, o) => { const filters = inputs.map((_, i) => `[${i}:a]aresample=48000,aformat=sample_fmts=s16:sample_rates=48000:channel_layouts=stereo[a${i}]`).join(";"); const joined = inputs.map((_, i) => `[a${i}]`).join(""); return [ ...inputs.flatMap((input) => ["-i", input]), "-filter_complex", `${filters};${joined}concat=n=${inputs.length}:v=0:a=1[out]`, "-map", "[out]", "-c:a", "pcm_s16le", o ]; } },
  "video-replace-audio": { ext: "mp4", mime: "video/mp4", multi: true, args: (inputs, o) => ["-i", inputs[0], "-i", inputs[1], "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", o] },
  "video-merge": { ext: "mp4", mime: "video/mp4", multi: true, args: (inputs, o, p, meta = []) => { const width=1280,height=720; const args=[]; const filter=[]; let inputIndex=0; inputs.forEach((input,i)=>{ const hasAudio=Boolean(meta[i]?.hasAudio); const videoIndex=inputIndex; args.push("-i",input); inputIndex += 1; let audioIndex=videoIndex; if (!hasAudio) { args.push("-f","lavfi","-t",String(Math.max(0.05,Number(meta[i]?.duration||1))),"-i","anullsrc=r=48000:cl=stereo"); audioIndex=inputIndex; inputIndex += 1; } filter.push(`[${videoIndex}:v:0]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${i}]`); filter.push(`[${audioIndex}:a:0]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a${i}]`); }); const concatInputs=inputs.map((_,i)=>`[v${i}][a${i}]`).join(""); filter.push(`${concatInputs}concat=n=${inputs.length}:v=1:a=1[v][a]`); return [...args,"-filter_complex",filter.join(";"),"-map","[v]","-map","[a]","-c:v","libx264","-preset","veryfast","-crf","23","-c:a","aac","-b:a","128k","-movflags","+faststart",o]; } },
};

function clamp(value, min, max) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}

function safeName(value, fallback) {
  const base = path.basename(String(value || fallback)).replace(/[^a-zA-Z0-9._-]/g, "_");
  return base || fallback;
}

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": ALLOWED_ORIGIN, "access-control-allow-methods": "POST,GET,OPTIONS", "access-control-allow-headers": "content-type" });
  res.end(JSON.stringify(body));
}

function contentHeaders(mime, disposition) {
  return { "content-type": mime, "content-disposition": disposition, "access-control-allow-origin": ALLOWED_ORIGIN, "cache-control": "no-store" };
}

async function readForm(req) {
  const request = new Request(`http://${req.headers.host || "localhost"}${req.url || "/"}`, { method: req.method, headers: req.headers, body: req, duplex: "half" });
  return readFormDataBounded(request, MAX_REQUEST_BYTES);
}

function runFfmpeg(args, duration, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG_BIN, ["-hide_banner", "-y", "-progress", "pipe:2", "-nostats", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    let lastProgress = 0;
    const abort = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", abort, { once: true });
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString(); stderr += text.slice(-4000);
      const match = text.match(/out_time_ms=(\d+)/);
      if (match && duration > 0) lastProgress = Math.min(99, Number(match[1]) / 1000 / duration * 100);
    });
    child.on("error", (error) => reject(error));
    child.on("close", (code, sig) => {
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) return reject(new Error("Media processing cancelled."));
      if (code === 0) return resolve({ progress: 100 });
      reject(new Error(`FFmpeg failed (code ${code ?? "null"}${sig ? `, signal ${sig}` : ""}). ${stderr.trim().slice(-1000)}`));
    });
    const timer = setInterval(() => {}, 1000);
    child.on("close", () => clearInterval(timer));
  });
}

async function probeDuration(file) {
  return new Promise((resolve) => {
    const child = spawn(process.env.FFPROBE_BIN || "ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file], { stdio: ["ignore", "pipe", "ignore"] });
    let out = ""; child.stdout.on("data", (c) => { out += c.toString(); });
    child.on("close", () => { const n = Number(out.trim()); resolve(Number.isFinite(n) ? n : 0); });
    child.on("error", () => resolve(0));
  });
}

async function probeHasAudio(file) {
  return new Promise((resolve) => {
    const child = spawn(process.env.FFPROBE_BIN || "ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_type", "-of", "default=noprint_wrappers=1:nokey=1", file], { stdio: ["ignore", "pipe", "ignore"] });
    let out = ""; child.stdout.on("data", (c) => { out += c.toString(); });
    child.on("close", () => resolve(out.trim() === "audio"));
    child.on("error", () => resolve(false));
  });
}

async function handleMedia(req, res) {
  const form = await readForm(req);
  const file = form.get("file");
  const files = form.getAll("files").filter((value) => value instanceof File);
  const operation = String(form.get("operation") || "");
  const rawParams = String(form.get("params") || "{}");
  const spec = OPERATIONS[operation];
  if (!spec) return json(res, 400, { error: `Unsupported media operation: ${operation}` });
  const mediaFiles = spec.multi ? files : (file instanceof File ? [file] : []);
  if (mediaFiles.length === 0) return json(res, 400, { error: spec.multi ? "At least two media files are required." : "A media file is required." });
  if (spec.multi && mediaFiles.length < 2) return json(res, 400, { error: "At least two media files are required." });
  const totalBytes = mediaFiles.reduce((sum, item) => sum + item.size, 0);
  if (mediaFiles.some((item) => item.size <= 0)) return json(res, 400, { error: "One of the uploaded media files is empty." });
  if (totalBytes > MAX_BYTES) {\n    const message = `The upload is too large. Keep the combined media files under ${Math.round(MAX_BYTES / 1024 / 1024)} MB and try again.`;\n    return json(res, 413, { ok: false, code: "REQUEST_TOO_LARGE", error: message, message });\n  }
  let params; try { params = JSON.parse(rawParams); } catch { return json(res, 400, { error: "Invalid media parameters." }); }
  const outputProfile = typeof spec.resolveOutput === "function" ? spec.resolveOutput(params) : spec;
  if (!outputProfile || typeof outputProfile.ext !== "string" || typeof outputProfile.mime !== "string") {
    return json(res, 400, { error: "Choose a supported audio output format." });
  }

  const jobDir = await fs.mkdtemp(path.join(os.tmpdir(), "env-media-"));
  const inputPaths = [];
  const names = form.getAll("fileNames").map(String);
  const controller = new AbortController();
  req.on("aborted", () => controller.abort());
  try {
    for (let index = 0; index < mediaFiles.length; index++) {
      const media = mediaFiles[index];
      const fallback = `input-${index + 1}.bin`;
      const inputPath = path.join(jobDir, safeName(media.name || names[index], fallback));
      await fs.writeFile(inputPath, Buffer.from(await media.arrayBuffer()));
      inputPaths.push(inputPath);
    }
    const output = path.join(jobDir, `output-${randomUUID()}.${outputProfile.ext}`);
    const durations = spec.multi ? await Promise.all(inputPaths.map(probeDuration)) : [await probeDuration(inputPaths[0])];
    const metadata = spec.multi ? await Promise.all(inputPaths.map(async (file, index) => ({ duration: durations[index] || 0, hasAudio: await probeHasAudio(file) }))) : [];
    const duration = durations.reduce((a, b) => a + b, 0);
    const args = spec.multi ? spec.args(inputPaths, output, params, metadata) : spec.args(inputPaths[0], output, params);
    await runFfmpeg(args, duration, controller.signal);
    const stat = await fs.stat(output);
    res.writeHead(200, { ...contentHeaders(outputProfile.mime, `attachment; filename="${safeName(form.get("outputName"), `output.${outputProfile.ext}`)}"`), "content-length": String(stat.size) });
    const data = await fs.readFile(output);
    res.end(data);
  } finally {
    await fs.rm(jobDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, { "access-control-allow-origin": ALLOWED_ORIGIN, "access-control-allow-methods": "POST,GET,OPTIONS", "access-control-allow-headers": "content-type" }); return res.end(); }
  if (req.method === "GET" && req.url === "/health") return json(res, 200, { ok: true, service: "enV FFmpeg media processor", ffmpeg: FFMPEG_BIN, operations: Object.keys(OPERATIONS), capacity: { activeJobs: MEDIA_ADMISSION.activeJobs, maxConcurrentJobs: MEDIA_ADMISSION.maxConcurrentJobs, scope: "per-process; use a shared queue for distributed capacity control" } });
  if (req.method === "POST" && req.url === "/media") {
    const release = MEDIA_ADMISSION.tryEnter();
    if (!release) {
      // Refuse before parsing/buffering another large multipart body. The caller can retry.
      req.resume();
      res.setHeader("retry-after", "3");
      return json(res, 429, { error: "The media processor is at its configured concurrency limit. Retry shortly.", retryable: true, maxConcurrentJobs: MEDIA_ADMISSION.maxConcurrentJobs });
    }
    // Hold capacity until the response has flushed so another large output is not admitted
    // while this response still retains its result buffer. Release is idempotent for all exits.
    res.once("finish", release);
    res.once("close", release);
    try { await handleMedia(req, res); } catch (error) { const requestId = randomUUID(); console.error(`[media] MEDIA_PROCESSING_FAILED requestId=${requestId} causeType=${error instanceof Error ? error.name : "UnknownError"}`); if (!res.headersSent) { if (error instanceof RequestBodyError) { json(res, error.status, { ok: false, error: error.message, code: error.code, message: error.message, requestId }); } else { json(res, 500, { ok: false, error: "We couldn’t complete this media operation. Check the file format and try again.", code: "MEDIA_PROCESSING_FAILED", message: "We couldn’t complete this media operation. Check the file format and try again.", requestId }); } } }
    finally {
      if (res.writableFinished || res.destroyed || !res.headersSent) release();
      else { res.once("finish", release); res.once("close", release); }
    }
    return;
  }
  json(res, 404, { error: "Not found." });
});

server.listen(PORT, HOST, () => console.log(`enV FFmpeg media processor listening on http://${HOST}:${PORT}`));
