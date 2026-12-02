// Offscreen document: assembles HLS streams into one file on this device. Service workers cannot create blob
// links, so the pieces are fetched and joined here and the background worker saves the result.
import { resolvePlaylist, downloadMediaPlaylist, variantNeedsSeparateAudio } from "./hls.js";

const MIME = { mp4: "video/mp4", m4a: "audio/mp4", ts: "video/mp2t", aac: "audio/aac", mp3: "audio/mpeg" };
const aborters = new Map();
const send = (jobId, message) => chrome.runtime.sendMessage({ type: `offscreen.${message.kind}`, jobId, ...message }).catch(() => undefined);

/** One file, fetched in the browser with the headers the background worker set up for it. */
async function runFile({ jobId, url, ext, maxBytes }) {
  const controller = new AbortController();
  aborters.set(jobId, controller);
  try {
    const response = await fetch(url, { credentials: "include", signal: controller.signal });
    if (!response.ok) throw new Error(`The site refused the download (HTTP ${response.status}).`);
    const total = Number(response.headers.get("content-length")) || 0;
    if (total > maxBytes) throw new Error("This file is larger than the helper can hold in memory (2 GB).");
    const chunks = []; let bytes = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error("This file is larger than the helper can hold in memory (2 GB).");
      send(jobId, { kind: "progress", done: total ? bytes : 0, total, bytes });
    }
    const blob = new Blob(chunks, { type: response.headers.get("content-type") || "application/octet-stream" });
    send(jobId, { kind: "done", outputs: [{ role: "video", ext: ext || "bin", bytes, blobUrl: URL.createObjectURL(blob) }] });
  } catch (error) {
    send(jobId, { kind: "error", error: controller.signal.aborted ? "Download cancelled." : String(error?.message || error) });
  } finally { aborters.delete(jobId); }
}

async function run({ jobId, url, audioOnly, maxHeight, maxBytes }) {
  const controller = new AbortController();
  aborters.set(jobId, controller);
  const state = { tooLarge: false, partBytes: 0, base: 0 };
  try {
    const resolved = await resolvePlaylist(url, { signal: controller.signal, maxHeight, audioOnly });
    const targets = [{ role: audioOnly ? "audio" : "video", media: resolved.media }];
    if (!audioOnly && resolved.variant && resolved.master && variantNeedsSeparateAudio(resolved.variant, resolved.audio)) {
      const rendition = resolved.audio.find((r) => r.groupId === resolved.variant.audioGroup && r.url && r.isDefault) || resolved.audio.find((r) => r.groupId === resolved.variant.audioGroup && r.url);
      if (rendition) targets.push({ role: "audio", media: (await resolvePlaylist(rendition.url, { signal: controller.signal })).media });
    }
    const outputs = [];
    let finished = 0;
    for (const target of targets) {
      const result = await downloadMediaPlaylist(target.media, {
        signal: controller.signal, audioOnly: target.role === "audio",
        onProgress: ({ done, total, bytes }) => {
          state.partBytes = bytes;
          if (state.base + bytes > maxBytes && !state.tooLarge) { state.tooLarge = true; controller.abort(); }
          send(jobId, { kind: "progress", done: finished * 1000 + (done / total) * 1000, total: targets.length * 1000, bytes: state.base + bytes });
        },
      });
      state.base += result.bytes; finished += 1;
      const blob = new Blob(result.parts, { type: MIME[result.ext] || "application/octet-stream" });
      outputs.push({ role: target.role, ext: result.ext, bytes: result.bytes, blobUrl: URL.createObjectURL(blob) });
    }
    send(jobId, { kind: "done", outputs });
  } catch (error) {
    const message = state.tooLarge ? "This stream is larger than the helper can assemble in memory (2 GB)." : controller.signal.aborted ? "Download cancelled." : String(error?.message || error);
    send(jobId, { kind: "error", error: message });
  } finally { aborters.delete(jobId); }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || message?.target !== "offscreen") return false;
  if (message.type === "job.start") { (message.action === "file" ? runFile : run)(message); sendResponse({ ok: true }); }
  else if (message.type === "job.cancel") { aborters.get(message.jobId)?.abort(); sendResponse({ ok: true }); }
  else if (message.type === "blob.release") { try { URL.revokeObjectURL(message.blobUrl); } catch { /* ignore */ } sendResponse({ ok: true }); }
  return false;
});
