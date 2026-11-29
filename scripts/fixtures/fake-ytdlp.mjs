// Test double for yt-dlp. It records every invocation and, for downloads, produces a REAL
// (tiny) media file with ffmpeg so the processor's ffprobe verification runs for real.
import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("2099.01.01"); process.exit(0); }
appendFileSync(process.env.FAKE_YTDLP_LOG, `${JSON.stringify(args)}\n`);

const url = args.at(-1);
const mode = process.env.FAKE_YTDLP_MODE || "ok";
const fail = (message) => { console.error(message); process.exit(1); };
const BOT = "ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication.";

if (/youtube\.com|youtu\.be/.test(url)) {
  const hasAltClient = args.some((arg) => arg.startsWith("youtube:player_client=android_vr"));
  if (mode === "youtube-needs-alt-client" && !hasAltClient) fail(BOT);
  if (mode === "youtube-always-blocked") fail(BOT);
  if (mode === "youtube-private") fail("ERROR: [youtube] x: Private video. Sign in if you've been granted access to this video");
}
if (mode === "web-unsupported" && !/youtube/.test(url)) fail(`ERROR: Unsupported URL: ${url}`);

if (args.includes("--dump-single-json")) {
  console.log(JSON.stringify({
    id: "abc123", title: "Fake Title", uploader: "Fake Artist", duration: 61, extractor_key: /youtube/.test(url) ? "Youtube" : "Vimeo",
    webpage_url: url, thumbnail: "https://example.invalid/t.jpg",
    formats: [
      { format_id: "140", ext: "m4a", acodec: "mp4a.40.2", vcodec: "none", abr: 128 },
      { format_id: "136", ext: "mp4", vcodec: "avc1", acodec: "none", height: 720, width: 1280 },
      { format_id: "137", ext: "mp4", vcodec: "avc1", acodec: "none", height: 1080, width: 1920 },
      { format_id: "313", ext: "webm", vcodec: "vp9", acodec: "none", height: 2160, width: 3840 },
    ],
  }));
  process.exit(0);
}

const value = (flag) => args[args.indexOf(flag) + 1];
const template = value("--output");
const audioFormat = args.includes("--extract-audio") ? value("--audio-format") : null;
const merge = args.includes("--merge-output-format") ? value("--merge-output-format").split("/")[0] : null;
const ext = audioFormat ? ({ vorbis: "ogg" }[audioFormat] || audioFormat) : (merge || "mp4");
const out = template.replace("%(title).120s", "Fake_Title").replace("%(ext)s", ext);

const audioCodec = { mp3: "libmp3lame", m4a: "aac", aac: "aac", opus: "libopus", ogg: "libvorbis", flac: "flac", wav: "pcm_s16le" }[ext];
const ffArgs = ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1"];
if (audioFormat) ffArgs.push("-c:a", audioCodec, out);
else ffArgs.push("-f", "lavfi", "-i", "color=c=blue:s=160x120:r=10:d=1", "-c:v", "mpeg4", "-c:a", "aac", "-shortest", out);
const made = spawnSync("ffmpeg", ffArgs);
if (made.status !== 0) fail(`ffmpeg failed: ${made.stderr}`);
console.log(out);