import { Download, FileText, Languages, RotateCcw, ShieldCheck, Upload, Video } from "lucide-react";
import { useState } from "react";
import { useToolExecutionTelemetry } from "@/components/tools/tool-execution-context";
import { Button } from "@/components/ui/button";
import { ErrorBanner } from "@/components/tools/error-banner";
import { FileDropzone } from "@/components/tools/file-dropzone";
import { downloadBlob } from "@/lib/utils";
import { apiUrl } from "@/lib/api/base";

type Props = { mode: "audio" | "video"; format: "txt" | "srt" | "vtt" };

function endpoint() {
  const value = typeof import.meta !== "undefined" && typeof import.meta.env?.VITE_TRANSCRIBE_URL === "string"
    ? String(import.meta.env.VITE_TRANSCRIBE_URL).trim()
    : "";
  return value.replace(/\/$/, "") || apiUrl("/api/backend");
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function TranscriptionEngine({ mode, format }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [language, setLanguage] = useState("auto");
  const [translate, setTranslate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<string>("");
  const [downloadUrl, setDownloadUrl] = useState<Blob | null>(null);
  const telemetry = useToolExecutionTelemetry();
  const isVideo = mode === "video";
  const outputLabel = format === "txt" ? "Plain text" : format.toUpperCase();

  const run = async () => {
    setError(null); setOutput(""); setDownloadUrl(null);
    let failed = false;
    setBusy(true);
    try {
      if (!file) throw new Error(`Choose an ${mode} file first.`);
      const url = endpoint();
      if (!url) throw new Error("The enV transcription service is not configured. Set VITE_TRANSCRIBE_URL to a running transcription endpoint.");
      if (url === apiUrl("/api/backend") && file.size > 4 * 1024 * 1024) {
        throw new Error("The app gateway accepts transcription files up to 4 MB. For larger local files, point VITE_TRANSCRIBE_URL at the local transcription processor.");
      }
      const form = new FormData();
      form.append("file", file, file.name);
      form.append("format", format);
      form.append("language", language.trim() || "auto");
      form.append("translate", String(translate));
      form.append("outputName", `${file.name.replace(/\.[^.]+$/, "")}.${format}`);
      const response = await fetch(`${url}/transcribe`, { method: "POST", body: form, credentials: "include" });
      if (!response.ok) {
        let message = `Transcription service returned HTTP ${response.status}.`;
        try { const body = await response.json() as { error?: string }; if (body.error) message = body.error; } catch { /* non-JSON error */ }
        throw new Error(message);
      }
      const blob = await response.blob();
      const text = await blob.text();
      if (!text.trim()) throw new Error("The transcription service returned an empty result.");
      setOutput(text);
      setDownloadUrl(blob);
    } catch (e) {
      failed = true;
      setError(e instanceof Error ? e.message : "Transcription failed.");
    } finally {
      setBusy(false);
      telemetry?.finish(failed ? "failure" : "success", failed ? "TRANSCRIPTION_FAILED" : undefined);
    }
  };

  const accept = isVideo ? "video/*,.mp4,.webm,.mov,.m4v,.ogv" : "audio/*,.mp3,.wav,.m4a,.ogg,.flac,.webm";
  const reset = () => { setFile(null); setLanguage("auto"); setTranslate(false); setBusy(false); setError(null); setOutput(""); setDownloadUrl(null); };

  return <div className="space-y-5">
    <section className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5" aria-labelledby="transcription-upload-title">
      <div className="mb-4 flex items-start gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
          {isVideo ? <Video className="size-5" aria-hidden="true" /> : <FileText className="size-5" aria-hidden="true" />}
        </div>
        <div>
          <h2 id="transcription-upload-title" className="text-base font-semibold">Upload your {mode}</h2>
          <p className="mt-1 text-sm text-muted">Choose one file to extract its spoken words. The original file is not changed.</p>
        </div>
      </div>
      <FileDropzone
        accept={accept}
        disabled={busy}
        label={`Drop your ${mode} here or browse`}
        hint={isVideo ? "MP4, WebM, MOV, M4V or OGV · local processor supports up to 250 MB" : "MP3, WAV, M4A, OGG, FLAC or WebM"}
        onFiles={(next) => { setFile(next[0] ?? null); setError(null); setOutput(""); setDownloadUrl(null); }}
      />
      {file ? <div className="mt-3 flex items-center gap-3 rounded-xl border border-border bg-surface-2 px-3 py-3" role="status">
        <Upload className="size-4 shrink-0 text-accent" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{file.name}</span>
        <span className="shrink-0 text-xs text-muted">{formatBytes(file.size)}</span>
      </div> : null}
    </section>

    <section className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5" aria-labelledby="transcription-options-title">
      <div className="mb-4 flex items-center gap-2">
        <Languages className="size-4 text-accent" aria-hidden="true" />
        <h2 id="transcription-options-title" className="text-sm font-semibold">Transcription options</h2>
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="block text-sm font-medium">Spoken language
          <input className="mt-1.5 h-11 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-accent" value={language} onChange={e => setLanguage(e.target.value)} placeholder="auto or en" aria-describedby="language-help" />
          <span id="language-help" className="mt-1.5 block text-xs font-normal text-muted">Use auto for automatic language detection.</span>
        </label>
        <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm">
          <input type="checkbox" checked={translate} onChange={e => setTranslate(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          Translate to English
        </label>
      </div>
    </section>

    <div className="flex items-start gap-2 rounded-xl border border-border bg-surface-2 px-3 py-3 text-xs text-muted">
      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
      <p>Processing uses the configured enV transcription service/processor. For a fully local workflow, run the included processor with Whisper or Faster-Whisper and set <code className="font-mono text-[11px]">VITE_TRANSCRIBE_URL</code> to it.</p>
    </div>

    <ErrorBanner message={error} />
    <div className="flex flex-wrap gap-2">
      <Button onClick={run} disabled={busy || !file}>{busy ? "Transcribing…" : `Transcribe ${mode}`}</Button>
      {downloadUrl && <Button variant="outline" onClick={() => downloadBlob(downloadUrl, `${file?.name.replace(/\.[^.]+$/, "") || "transcript"}.${format}`)}><Download aria-hidden="true" />Download {outputLabel}</Button>}
      <Button variant="ghost" onClick={reset}><RotateCcw aria-hidden="true" />Reset</Button>
    </div>
    {output && <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm" aria-labelledby="transcription-result-title">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2"><FileText className="size-4 text-accent" aria-hidden="true" /><h2 id="transcription-result-title" className="text-sm font-semibold">Transcript</h2></div>
        <span className="text-xs text-muted">{outputLabel}</span>
      </div>
      <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap p-4 text-sm leading-6">{output}</pre>
    </section>}
  </div>;
}
