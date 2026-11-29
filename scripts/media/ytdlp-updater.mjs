import { spawn } from "node:child_process";

/**
 * Sites change faster than a Docker image is rebuilt. YouTube in particular breaks
 * extractors every few weeks, and yt-dlp's maintainers recommend the nightly channel.
 * The container therefore upgrades yt-dlp (and its EJS challenge solver, via the
 * `default` extra) at start-up and then periodically. Opt-in with YTDLP_AUTO_UPDATE=true:
 * the Docker image sets it, a developer machine never has its Python packages touched.
 *
 * The isolated, pinned Audiomack environment in /opt/env-audiomack is not affected.
 */
export const YTDLP_PIP_SPEC = "yt-dlp[default,curl-cffi]";

export function ytdlpUpgradeArgs() {
  return ["-m", "pip", "install", "--break-system-packages", "--no-cache-dir", "--disable-pip-version-check", "--upgrade", "--pre", YTDLP_PIP_SPEC];
}

export function updateYtdlp({ python = process.env.PYTHON_BIN || "python3", timeoutMs = 180000, spawnFn = spawn } = {}) {
  return new Promise((resolve) => {
    let output = "";
    let settled = false;
    const finish = (result) => { if (!settled) { settled = true; clearTimeout(timer); resolve(result); } };
    let child;
    const timer = setTimeout(() => { child?.kill("SIGTERM"); finish({ ok: false, reason: "timed out" }); }, timeoutMs);
    try {
      child = spawnFn(python, ytdlpUpgradeArgs(), { stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      finish({ ok: false, reason: String(error?.code || error?.name || "spawn error") });
      return;
    }
    const collect = (chunk) => { output = (output + chunk.toString()).slice(-4000); };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    child.on("error", (error) => finish({ ok: false, reason: String(error?.code || error?.name || "spawn error") }));
    child.on("close", (code) => finish(code === 0
      ? { ok: true, output: output.trim().split("\n").at(-1) || "" }
      : { ok: false, reason: `pip exited with code ${code}` }));
  });
}

/**
 * @param {{ enabled: boolean, intervalMs?: number, run?: Function, onUpdated?: Function, log?: Function, schedule?: Function }} options
 * @returns {{ stop(): void, runNow(): Promise<unknown> }}
 */
export function startYtdlpAutoUpdate({
  enabled, intervalMs = 12 * 60 * 60 * 1000, run = updateYtdlp, onUpdated = () => {},
  log = console, schedule = setInterval,
} = {}) {
  if (!enabled) return { stop() {}, runNow: async () => ({ ok: false, reason: "disabled" }) };
  let running = false;
  const runNow = async () => {
    if (running) return { ok: false, reason: "already running" };
    running = true;
    try {
      const result = await run();
      if (result.ok) {
        log.info?.("[url-media] yt-dlp upgrade finished");
        onUpdated(result);
      } else {
        // Failure is non-fatal: the version baked into the image keeps working.
        log.warn?.(`[url-media] yt-dlp upgrade skipped: ${result.reason}`);
      }
      return result;
    } finally { running = false; }
  };
  void runNow();
  const timer = schedule(() => { void runNow(); }, intervalMs);
  timer?.unref?.();
  return { stop() { clearInterval(timer); }, runNow };
}