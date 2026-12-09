import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/tools/error-banner";
import { ResultPanel } from "@/components/engines/result-panel";
import { useToolExecutionTelemetry } from "@/components/tools/tool-execution-context";
import { downloadBlob } from "@/lib/utils";
import {
  DEVICE_HELPER_DOWNLOAD_PATH,
  DEVICE_HELPER_INSTALL_STEPS,
  getDeviceFirst,
  isDeviceExcludedUrl,
  type DeviceHelperState,
  type DeviceWant,
} from "@/lib/media/device-first";
import {
  URL_MEDIA_AUDIO_BITRATES,
  URL_MEDIA_AUDIO_FORMATS,
  URL_MEDIA_AUDIO_FORMAT_LABELS,
  URL_MEDIA_VIDEO_FORMATS,
  URL_MEDIA_VIDEO_QUALITIES,
  audioFormatUsesBitrate,
  downloadUrlMediaFile,
  getUrlMediaConfig,
  inspectUrlMedia,
  isDirectMediaFileUrl,
  type UrlMediaAudioBitrate,
  type UrlMediaAudioFormat,
  type UrlMediaInfo,
  type UrlMediaProvider,
  type UrlMediaRequest,
  type UrlMediaVideoFormat,
  type UrlMediaVideoQuality,
} from "@/lib/media/url-media";

const labels: Record<UrlMediaProvider, string> = {
  generic: "Website",
  web: "Website",
  youtube: "YouTube",
  tiktok: "TikTok",
  facebook: "Facebook",
  instagram: "Instagram",
  x: "X / Twitter",
  audiomack: "Audiomack",
  soundcloud: "SoundCloud",
  bandcamp: "Bandcamp",
  mixcloud: "Mixcloud",
  audius: "Audius",
  jamendo: "Jamendo",
  hearthis: "HearThis",
  bandlab: "BandLab",
  boomplay: "Boomplay",
  zingmp3: "Zing MP3",
  netease: "NetEase Music",
  "yandex-music": "Yandex Music",
  archive: "Internet Archive",
  audioboom: "Audioboom",
  reverbnation: "ReverbNation",
  soundclick: "SoundClick",
  spreaker: "Spreaker",
  podomatic: "Podomatic",
  freesound: "Freesound",
};

const hosts: Record<Exclude<UrlMediaProvider, "generic" | "web">, string[]> = {
  youtube: ["youtube.com", "youtu.be", "youtube-nocookie.com"],
  tiktok: ["tiktok.com"],
  facebook: ["facebook.com", "fb.watch"],
  instagram: ["instagram.com"],
  x: ["x.com", "twitter.com"],
  audiomack: ["audiomack.com"],
  soundcloud: ["soundcloud.com", "on.soundcloud.com"],
  bandcamp: ["bandcamp.com"],
  mixcloud: ["mixcloud.com"],
  audius: ["audius.co"],
  jamendo: ["jamendo.com"],
  hearthis: ["hearthis.at"],
  bandlab: ["bandlab.com"],
  boomplay: ["boomplay.com"],
  zingmp3: ["zingmp3.vn"],
  netease: ["music.163.com"],
  "yandex-music": ["music.yandex.com", "music.yandex.ru"],
  archive: ["archive.org"],
  audioboom: ["audioboom.com"],
  reverbnation: ["reverbnation.com"],
  soundclick: ["soundclick.com"],
  spreaker: ["spreaker.com"],
  podomatic: ["podomatic.com"],
  freesound: ["freesound.org"],
};

/**
 * Known provider for the URL, or "generic" for any other public page or file. The processor
 * accepts "generic" for every non-registered site, so this keeps working against older deployments too.
 */
function detectProvider(value: string): UrlMediaProvider | null {
  try {
    const host = new URL(value).hostname.toLowerCase().replace(/^www\./, "");
    for (const [provider, names] of Object.entries(hosts) as [UrlMediaProvider, string[]][]) {
      if (names.some((name) => host === name || host.endsWith(`.${name}`))) return provider;
    }
  } catch { return null; }
  return "generic";
}

type Mode = "video" | "audio";

function describeSource(detected: UrlMediaProvider, url: string) {
  if (isDirectMediaFileUrl(url)) return "Direct file link";
  return labels[detected];
}

export function UrlMediaEngine({ provider, initialMode = "video" }: { provider: UrlMediaProvider; initialMode?: Mode }) {
  const telemetry = useToolExecutionTelemetry();
  const [url, setUrl] = useState("");
  const [mode, setMode] = useState<Mode>(initialMode);
  const [videoFormat, setVideoFormat] = useState<UrlMediaVideoFormat>("mp4");
  const [quality, setQuality] = useState<UrlMediaVideoQuality>("best");
  const [audioFormat, setAudioFormat] = useState<UrlMediaAudioFormat>("mp3");
  const [audioBitrate, setAudioBitrate] = useState<UrlMediaAudioBitrate>(192);
  const [embedCover, setEmbedCover] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [transfer, setTransfer] = useState<{ bytes: number; total?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<{ size: number; type: string; name: string; onDevice?: boolean } | null>(null);
  const [helperState, setHelperState] = useState<DeviceHelperState>("unknown");
  const [preview, setPreview] = useState<UrlMediaInfo | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [controller, setController] = useState<AbortController | null>(null);
  const config = useMemo(() => getUrlMediaConfig(), []);
  const deviceFirst = useMemo(() => getDeviceFirst(), []);

  // Detect the optional desktop helper once and recheck when the tab regains focus after installation.
  useEffect(() => {
    let alive = true;
    const look = () => { void deviceFirst.refresh().then((state) => { if (alive) setHelperState(state); }); };
    look();
    const onFocus = () => { if (deviceFirst.state() !== "ready") look(); };
    window.addEventListener("focus", onFocus);
    return () => { alive = false; window.removeEventListener("focus", onFocus); };
  }, [deviceFirst]);
  const trimmedUrl = url.trim();
  const detectedProvider = trimmedUrl ? detectProvider(trimmedUrl) : null;
  const isDirectFile = isDirectMediaFileUrl(trimmedUrl);
  const youtubeAcknowledgementRequired = provider === "youtube" || detectedProvider === "youtube";

  // Offer only the resolutions the source has (when it has been previewed); "best" is always valid.
  const maxHeight = preview?.availableHeights?.length ? Math.max(...preview.availableHeights) : undefined;
  const qualityOptions = URL_MEDIA_VIDEO_QUALITIES.filter((value) => value === "best" || !maxHeight || Number(value) <= maxHeight);
  const effectiveQuality = qualityOptions.includes(quality) ? quality : "best";

  function validateUrl() {
    if (!/^https?:\/\//i.test(trimmedUrl)) { setError("Enter a valid public HTTP(S) URL."); return null; }
    const detected = detectProvider(trimmedUrl);
    if (!detected) { setError("Enter a valid HTTP(S) media URL."); return null; }
    if (provider !== "generic" && detected !== provider) { setError(`This tool expects ${labels[provider]} URLs, but this URL appears to be ${labels[detected]}.`); return null; }
    return { trimmed: trimmedUrl, detected };
  }

  function buildRequest(valid: { trimmed: string; detected: UrlMediaProvider }): UrlMediaRequest {
    // Direct audio/video files are saved exactly as published; there is nothing to convert.
    if (isDirectMediaFileUrl(valid.trimmed)) return { url: valid.trimmed, provider: valid.detected, format: "best" };
    if (mode === "audio") {
      return {
        url: valid.trimmed, provider: valid.detected, format: audioFormat, audioOnly: true,
        ...(audioFormatUsesBitrate(audioFormat) ? { audioBitrate } : {}),
        ...(embedCover ? { embedThumbnail: true } : {}),
      };
    }
    return { url: valid.trimmed, provider: valid.detected, format: videoFormat, audioOnly: false, quality: effectiveQuality };
  }

  /** Request shape understood by the exact-file device route. Conversion stays on the server. */
  function deviceWant(target: string): DeviceWant {
    if (isDirectMediaFileUrl(target)) return { kind: "file", url: target };
    if (mode === "audio") return { kind: "audio", url: target, format: audioFormat, embedCover };
    return { kind: "video", url: target, format: videoFormat, quality: effectiveQuality };
  }

  async function previewUrl() {
    telemetry?.start("url_media_preview");
    setError(null); setPreview(null);
    const valid = validateUrl();
    if (!valid) return;
    if (!config.configured) { setError("The URL media service is not configured. Set VITE_URL_MEDIA_PROCESSOR_URL to enable inspection."); return; }
    const nextController = new AbortController();
    setController(nextController);
    setPreviewBusy(true);
    try {
      setPreview(await inspectUrlMedia(valid.trimmed, valid.detected, nextController.signal));
      telemetry?.finish("success");
    } catch (err) {
      if ((err as Error)?.name === "AbortError") telemetry?.finish("cancelled", "URL_MEDIA_PREVIEW_CANCELLED");
      else setError(err instanceof Error ? err.message : "Unable to inspect this URL.");
    } finally { setPreviewBusy(false); setController(null); }
  }

  async function run() {
    telemetry?.start("url_media_download");
    setError(null); setOutput(null); setProgress(0); setTransfer(null);
    const valid = validateUrl();
    if (!valid) return;
    if (valid.detected === "youtube" && !rightsConfirmed) { setError("Confirm that you own this media or have permission to process it, and that your use complies with YouTube Terms and applicable law."); return; }
    const request = buildRequest(valid);
    const nextController = new AbortController();
    setController(nextController);
    setBusy(true);
    try {
      // Try this device first only when it can save exactly the requested media as published.
      // Unsupported, ambiguous and failed device attempts fall through to the existing enV server path.
      const local = await deviceFirst.tryDownload(deviceWant(valid.trimmed), {
        title: preview?.title,
        signal: nextController.signal,
        onProgress: (value) => {
          if (typeof value.progress === "number") setProgress(Math.max(0, Math.min(100, value.progress * 100)));
          if (value.received) setTransfer({ bytes: value.received, total: value.total });
        },
      });
      if (local.used) {
        setOutput({ size: local.files.reduce((sum, file) => sum + (file.bytes || 0), 0), type: "", name: local.files.map((file) => file.filename).join(" + "), onDevice: true });
        setProgress(100);
        return;
      }
      setProgress(0);
      setTransfer(null);
      if (!config.configured) { setError("The URL media service is not configured. Set VITE_URL_MEDIA_PROCESSOR_URL to enable downloads."); return; }
      const { blob, filename } = await downloadUrlMediaFile(
        request,
        nextController.signal,
        (value, detail) => { setProgress(value); if (detail) setTransfer(detail); },
      );
      const fallbackExt = request.audioOnly ? request.format : request.format === "best" ? "mp4" : request.format;
      const safeProvider = valid.detected === "x" ? "x-twitter" : valid.detected === "generic" ? "web" : valid.detected;
      const name = filename || `env-${safeProvider}-download.${fallbackExt}`;
      downloadBlob(blob, name);
      setOutput({ size: blob.size, type: blob.type || "application/octet-stream", name });
    } catch (err) {
      if ((err as Error)?.name === "AbortError") telemetry?.finish("cancelled", "URL_MEDIA_DOWNLOAD_CANCELLED");
      else setError(err instanceof Error ? err.message : "Download failed.");
    } finally { setBusy(false); setController(null); }
  }

  const heading = provider === "generic" ? "Universal media downloader" : `${labels[provider]} downloader`;
  const intro = provider === "generic"
    ? "Paste a link to a video, song or podcast page on almost any public website, or a direct file link. Choose video or audio, pick a format, and enV converts it for you."
    : `Paste a public ${labels[provider]} link. Choose video or audio, pick a format, and enV converts it for you.`;
  const selectClass = "rounded-md border border-border bg-background px-3 py-2";

  return <div className="space-y-5">
    <div className="rounded-xl border border-border bg-surface-2 p-4 text-sm">
      <div className="font-medium">{heading}</div>
      <p className="mt-1 text-muted">{intro}</p>
    </div>
    <div className="space-y-2">
      <label className="text-sm font-medium" htmlFor="url-media-url">Media URL</label>
      <input id="url-media-url" className="w-full rounded-md border border-border bg-background px-3 py-2" type="url" value={url} onChange={(e) => { setUrl(e.target.value); setRightsConfirmed(false); setPreview(null); }} placeholder="https://..." autoComplete="off" />
    </div>
    {youtubeAcknowledgementRequired ? <div className="space-y-2 rounded-xl border border-amber-400/50 bg-amber-50/50 p-4 text-sm dark:bg-amber-950/15"><strong>Use only media you have rights to process.</strong><p className="text-muted">Follow YouTube Terms and applicable law. enV does not bypass DRM or download tracks from DRM-protected music streaming services.</p><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.target.checked)} /> I own this media or have permission to process it.</label></div> : <p className="text-xs text-muted">Only download content you own or are allowed to save. Media behind a sign-in, a paywall or DRM can’t be downloaded.</p>}

    {isDirectFile ? <p className="rounded-xl border border-border bg-surface-2 p-3 text-sm text-muted">This is a direct file link, so it is saved exactly as published (no conversion).</p> : <>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Download type">
        <Button type="button" variant={mode === "video" ? "default" : "outline"} aria-pressed={mode === "video"} onClick={() => setMode("video")} disabled={busy}>Video</Button>
        <Button type="button" variant={mode === "audio" ? "default" : "outline"} aria-pressed={mode === "audio"} onClick={() => setMode("audio")} disabled={busy}>Audio only</Button>
      </div>
      {mode === "video" ? <div className="flex flex-wrap items-end gap-4">
        <label className="space-y-2 text-sm"><span className="block font-medium">Format</span><select className={selectClass} value={videoFormat} onChange={(e) => setVideoFormat(e.target.value as UrlMediaVideoFormat)} disabled={busy}>{URL_MEDIA_VIDEO_FORMATS.map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}</select></label>
        <label className="space-y-2 text-sm"><span className="block font-medium">Maximum quality</span><select className={selectClass} value={effectiveQuality} onChange={(e) => setQuality(e.target.value as UrlMediaVideoQuality)} disabled={busy}>{qualityOptions.map((value) => <option key={value} value={value}>{value === "best" ? "Best available" : `${value}p`}</option>)}</select></label>
      </div> : <div className="flex flex-wrap items-end gap-4">
        <label className="space-y-2 text-sm"><span className="block font-medium">Audio format</span><select className={selectClass} value={audioFormat} onChange={(e) => setAudioFormat(e.target.value as UrlMediaAudioFormat)} disabled={busy}>{URL_MEDIA_AUDIO_FORMATS.map((value) => <option key={value} value={value}>{URL_MEDIA_AUDIO_FORMAT_LABELS[value]}</option>)}</select></label>
        {audioFormatUsesBitrate(audioFormat) ? <label className="space-y-2 text-sm"><span className="block font-medium">Bitrate</span><select className={selectClass} value={audioBitrate} onChange={(e) => setAudioBitrate(Number(e.target.value) as UrlMediaAudioBitrate)} disabled={busy}>{URL_MEDIA_AUDIO_BITRATES.map((value) => <option key={value} value={value}>{value} kbps</option>)}</select></label> : null}
        <label className="flex min-h-11 items-center gap-2 pb-1 text-sm"><input type="checkbox" checked={embedCover} onChange={(e) => setEmbedCover(e.target.checked)} disabled={busy} /> Embed cover art</label>
      </div>}
    </>}
    {detectedProvider ? <p className="text-xs text-muted">Detected: <strong className="text-fg">{describeSource(detectedProvider, trimmedUrl)}</strong></p> : null}

    <div className="flex flex-wrap gap-2">
      <Button type="button" onClick={() => void run()} disabled={busy || previewBusy || (youtubeAcknowledgementRequired && !rightsConfirmed)}>{busy ? (transfer?.total ? `Downloading ${Math.round(progress)}%` : "Preparing your file…") : "Download"}</Button>
      <Button type="button" variant="outline" onClick={() => void previewUrl()} disabled={busy || previewBusy}>{previewBusy ? "Inspecting…" : "Preview first"}</Button>
      {controller && (busy || previewBusy) ? <Button type="button" variant="secondary" onClick={() => controller.abort()}>Cancel</Button> : null}
    </div>
    {busy && !transfer ? <p className="text-sm text-muted" aria-live="polite">enV is fetching and converting the media. Long videos can take a few minutes.</p> : null}
    {busy && transfer ? <div className="space-y-2 rounded-xl border border-border bg-surface-2 p-3 text-sm" aria-live="polite">
      <div className="flex items-center justify-between gap-3"><span>{transfer.total ? `${Math.round(progress)}% downloaded` : "Downloading media"}</span><span className="text-muted">{(transfer.bytes / 1024 / 1024).toFixed(2)} MB{transfer.total ? ` / ${(transfer.total / 1024 / 1024).toFixed(2)} MB` : ""}</span></div>
      {transfer.total ? <div className="h-2 overflow-hidden rounded-full bg-surface"><div className="h-full bg-accent" style={{ width: `${progress}%` }} /></div> : <div className="h-2 rounded-full bg-surface motion-safe:animate-pulse" aria-hidden="true" />}
    </div> : null}
    {preview ? <div className="space-y-3 rounded-xl border border-border bg-surface-2 p-4">
      <div className="flex gap-4">
        {preview.thumbnail ? <img src={preview.thumbnail} alt="Media preview" className="h-20 w-32 rounded-md object-cover" loading="lazy" referrerPolicy="no-referrer" /> : null}
        <div className="min-w-0">
          <div className="font-medium">{preview.title || "Untitled media"}</div>
          <div className="mt-1 text-sm text-muted">{preview.extractor && preview.provider === "web" ? preview.extractor : labels[preview.provider] ?? "Website"}{preview.uploader ? ` · ${preview.uploader}` : ""}</div>
          <div className="mt-1 text-xs text-muted">{preview.width && preview.height ? `${preview.width} × ${preview.height}` : maxHeight ? `Up to ${maxHeight}p` : "Resolution unavailable"}{preview.duration != null ? ` · ${Math.floor(preview.duration / 60)}m ${Math.round(preview.duration % 60)}s` : ""}{preview.hasAudio === false ? " · no audio track" : ""}</div>
          {preview.live ? <div className="mt-1 text-xs text-amber-600 dark:text-amber-400">This is a live stream. Live streams can’t be downloaded until they have ended.</div> : null}
        </div>
      </div>
    </div> : null}
    {error ? <ErrorBanner message={error} /> : null}
    {output ? <ResultPanel items={[{ label: "Download ready", value: `${output.name} · ${(output.size / 1024 / 1024).toFixed(2)} MB`, primary: true, hint: output.onDevice ? "Saved to your Downloads folder, straight from your own connection." : "The file was saved through your browser's downloads." }]} /> : null}
    {(helperState === "missing" || helperState === "outdated") && !isDeviceExcludedUrl(trimmedUrl) ? <details className="rounded-xl border border-border bg-surface-2 p-3 text-xs text-muted">
      <summary className="cursor-pointer font-medium text-fg">{helperState === "outdated" ? "Update the enV device helper" : "Get more downloads working with the enV device helper"}</summary>
      <p className="mt-2">Some sites block enV’s server but allow your own connection. With the helper added to this browser, enV tries your own connection first on every download and uses its server only when needed. It works in Chrome, Edge, Brave and other Chromium browsers on a computer, and it never runs on YouTube.</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5">{DEVICE_HELPER_INSTALL_STEPS.map((step) => <li key={step}>{step}</li>)}</ol>
      <a className="mt-2 inline-block font-medium text-accent underline" href={DEVICE_HELPER_DOWNLOAD_PATH} download>Download the helper</a>
    </details> : null}
  </div>;
}
