import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToolExecutionTelemetry } from "@/components/tools/tool-execution-context";
import { ArrowUp, Captions, Check, ChevronLeft, Copy, Download, FolderOpen, Image as ImageIcon, LoaderCircle, Maximize2, Mic, Pause, Play, Plus, Save, Sparkles, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { libraryLookup } from "@/lib/scene-studio/assets";
import type { AssetManifest } from "@/lib/scene-studio/assets";
import { BUNDLE_LIMITS, checkLooseFile } from "@/lib/scene-studio/bundle";
import { deflateRaw, inflateRaw } from "@/lib/scene-studio/bundle-streams";
import { captionGroups, toSrt } from "@/lib/scene-studio/captions";
import { directScene } from "@/lib/scene-studio/director";
import { withSimReference } from "@/lib/scene-studio/physics-session";
import { openProject, saveProject } from "@/lib/scene-studio/project";
import { buildAiInstructions, buildFixRequest } from "@/lib/scene-studio/prompt";
import { analyseScene, downloadName, EXAMPLE_SCENES, extraNotes, fileSizeLabel, issueSummary, timeLabel } from "@/lib/scene-studio/studio-session";
import type { SceneAnalysis } from "@/lib/scene-studio/studio-session";
import type { Quality, Scene } from "@/lib/scene-studio/types";
import { viewerCheck, viewerSummary } from "@/lib/scene-studio/viewer-lint";
import assetManifestJson from "../../../apps/shared/scene-studio/asset-manifest.json";
import type { VoiceController } from "@/lib/scene-studio/voice-controller";
import { exportSceneVideo } from "./scene-studio-runtime";
import type { VideoExportResult } from "./scene-studio-runtime";
import { playbackOf, simulationNotes, useSimulation } from "./scene-studio-physics";
import type { SimulationState } from "./scene-studio-physics";
import { useVoiceController, VoiceControls } from "./scene-studio-voice";

const manifest = assetManifestJson as unknown as AssetManifest;
const library = libraryLookup(manifest);

type Message = { kind: "ok" | "problem"; text: string };

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function saveBytes(bytes: Uint8Array, fileName: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const PICKABLE = ".glb,.png,.jpg,.jpeg,.webp,.hdr,.wav,.mp3,.ogg,.m4a,.txt,.md,.json,.zip";

// ---- video build ------------------------------------------------------------------------------

const VIDEO_BUILD_STAGES = [
  "Checking that this device can make the video",
  "Preparing the voice and sound",
  "Getting the scene ready",
  "Making the video",
] as const;

function SceneBuildPanel({
  analysis,
  files,
  projectName,
  voice,
  simulation,
  autoStart,
  canStart,
  reviewStatus,
  reviewDetails,
}: {
  analysis: SceneAnalysis;
  files: ReadonlyMap<string, Uint8Array>;
  projectName: string;
  voice: VoiceController | null;
  simulation: SimulationState;
  autoStart: boolean;
  canStart: boolean;
  reviewStatus: string;
  reviewDetails: string[];
}) {
  const telemetry = useToolExecutionTelemetry();
  const scene = analysis.scene;
  const [running, setRunning] = useState<{ stage: string; done: number; total: number } | null>(null);
  const [result, setResult] = useState<(VideoExportResult & { url: string; name: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [duration, setDuration] = useState(scene?.settings.duration ?? analysis.frameCount / Math.max(1, scene?.settings.fps ?? 30));
  const abortRef = useRef<AbortController | null>(null);
  const resultUrl = useRef<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const autoStarted = useRef(false);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    },
    [],
  );

  const start = useCallback(async () => {
    if (!scene || !analysis.ok || simulation.status === "baking" || running) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setResult(null);
    setPlaying(false);
    setPlayhead(0);
    setDuration(scene.settings.duration);
    if (resultUrl.current) {
      URL.revokeObjectURL(resultUrl.current);
      resultUrl.current = null;
    }
    setRunning({ stage: VIDEO_BUILD_STAGES[0], done: 0, total: analysis.frameCount });
    try {
      if (voice && analysis.spokenLines.length > 0) {
        setRunning({ stage: VIDEO_BUILD_STAGES[1], done: 0, total: analysis.frameCount });
        await voice.ensureReady();
      }
      const made = await exportSceneVideo({
        scene,
        plans: analysis.plans,
        files,
        lines: analysis.spokenLines,
        voice: voice?.engine(),
        sim: playbackOf(simulation) ?? undefined,
        signal: controller.signal,
        onStage: (stage) => setRunning((state) => ({ stage, done: 0, total: state?.total ?? analysis.frameCount })),
        onProgress: (done, total) => setRunning((state) => ({ stage: state?.stage ?? VIDEO_BUILD_STAGES[3], done, total })),
      });
      if (voice && voice.state.status === "failed") made.notes.unshift("Voice: " + voice.state.message);
      const url = URL.createObjectURL(new Blob([made.bytes as BlobPart], { type: "video/mp4" }));
      resultUrl.current = url;
      setResult({ ...made, url, name: downloadName(projectName, "mp4") });
      telemetry?.finish("success");
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") {
        setError("Build cancelled.");
        telemetry?.finish("cancelled", "VIDEO_EXPORT_CANCELLED");
      } else {
        setError(errorText(cause));
        telemetry?.finish("failure", "VIDEO_EXPORT_FAILED");
      }
    } finally {
      setRunning(null);
      abortRef.current = null;
    }
  }, [analysis, files, projectName, running, scene, simulation, telemetry, voice]);

  useEffect(() => {
    if (!autoStart || !canStart || autoStarted.current) return;
    autoStarted.current = true;
    void start();
  }, [autoStart, canStart, start]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const update = () => {
      setPlayhead(Number.isFinite(video.currentTime) ? video.currentTime : 0);
      setDuration(Number.isFinite(video.duration) && video.duration > 0 ? video.duration : (scene?.settings.duration ?? 0));
    };
    video.addEventListener("timeupdate", update);
    video.addEventListener("durationchange", update);
    video.addEventListener("loadedmetadata", update);
    return () => {
      video.removeEventListener("timeupdate", update);
      video.removeEventListener("durationchange", update);
      video.removeEventListener("loadedmetadata", update);
    };
  }, [result?.url, scene?.settings.duration]);

  const renderingFrames = running?.stage === VIDEO_BUILD_STAGES[3];
  const percent = result
    ? 100
    : renderingFrames && running && running.total > 0
      ? Math.min(99, Math.floor((running.done / running.total) * 100))
      : 0;
  const stageLabel = running?.stage === VIDEO_BUILD_STAGES[0]
    ? "Starting"
    : running?.stage === VIDEO_BUILD_STAGES[1]
      ? "Voice"
      : running?.stage === VIDEO_BUILD_STAGES[2]
        ? "Preparing"
        : running
          ? "Rendering"
          : "Preparing";

  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch((cause: unknown) => setError(errorText(cause)));
    } else {
      video.pause();
    }
  };

  const details = [
    ...reviewDetails,
    ...(result?.notes ?? []),
    ...(result?.silent ? ["This video has no sound."] : []),
    ...(error ? [error] : []),
    ...(voice?.state.status === "failed" ? [voice.state.message] : []),
  ];
  const uniqueDetails = [...new Set(details.filter(Boolean))];

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-[var(--shadow-border)]" aria-label="Scene Studio build">
      <style>{"
        @keyframes envSceneShimmer {
          from { transform: translateX(-125%) skewX(-14deg); }
          to { transform: translateX(320%) skewX(-14deg); }
        }
        .env-scene-shimmer::after {
          content: '';
          position: absolute;
          top: -35%;
          bottom: -35%;
          left: 0;
          width: 38%;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,.22), transparent);
          animation: envSceneShimmer 1.7s ease-in-out infinite;
          pointer-events: none;
        }
        @media (prefers-reduced-motion: reduce) {
          .env-scene-shimmer::after { animation: none; }
        }
      "}</style>

      <div className="relative overflow-hidden bg-black" style={scene ? { aspectRatio: String(scene.settings.width) + " / " + String(scene.settings.height) } : { aspectRatio: "16 / 9" }}>
        {result ? (
          <video
            key={result.url}
            ref={videoRef}
            src={result.url}
            playsInline
            preload="metadata"
            className="absolute inset-0 h-full w-full bg-black object-contain"
            aria-label="Scene video"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={(event) => setPlayhead(event.currentTarget.currentTime)}
            onLoadedMetadata={(event) => {
              const value = event.currentTarget.duration;
              if (Number.isFinite(value) && value > 0) setDuration(value);
            }}
          />
        ) : (
          <div className="env-scene-shimmer absolute inset-0 overflow-hidden bg-[linear-gradient(120deg,#080b10_0%,#171d27_42%,#202b39_50%,#101722_68%,#07090d_100%)]">
            <div className="absolute inset-0 animate-pulse bg-[radial-gradient(ellipse_at_25%_25%,rgba(255,255,255,.09),transparent_45%),radial-gradient(ellipse_at_75%_80%,rgba(31,190,159,.12),transparent_46%)]" />
            <div className="absolute bottom-3 left-3 rounded-full bg-black/55 px-3 py-1.5 text-xs font-medium text-white/75">{error ? "Failed" : stageLabel}</div>
            <div
              className="absolute bottom-3 right-3 rounded-full bg-black/75 px-3 py-1.5 text-sm font-semibold tabular-nums text-white"
              role="progressbar"
              aria-label="Video build progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              {percent}%
            </div>
            {running && (
              <Button
                size="sm"
                variant="ghost"
                className="absolute right-3 top-3 h-10 w-10 rounded-full bg-black/45 p-0 text-white hover:bg-black/70 hover:text-white"
                aria-label="Cancel build"
                onClick={() => abortRef.current?.abort()}
              >
                <X className="size-5" />
              </Button>
            )}
            {error && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/55">
                <Button size="sm" variant="outline" onClick={() => void start()}>Retry</Button>
              </div>
            )}
          </div>
        )}
      </div>

      {result && (
        <>
          <div className="flex min-h-16 items-center gap-3 border-t border-border px-3 py-2.5 sm:px-4">
            <Button
              size="lg"
              variant="secondary"
              className="h-12 w-12 shrink-0 rounded-full p-0"
              aria-label={playing ? "Pause video" : "Play video"}
              onClick={togglePlayback}
            >
              {playing ? <Pause className="size-6" /> : <Play className="size-6" />}
            </Button>
            <span className="text-sm tabular-nums text-muted" aria-live="off">{timeLabel(playhead)} / {timeLabel(duration)}</span>
            <div className="ml-auto">
              <Button size="lg" onClick={() => saveBytes(result.bytes, result.name, "video/mp4")}>
                <Download /> Export
              </Button>
            </div>
          </div>

          <div className="space-y-2 border-t border-border px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-fg">Scene review</h3>
              <span className="text-xs text-muted">{reviewStatus}</span>
            </div>
          </div>

          {uniqueDetails.length > 0 && (
            <details className="border-t border-border px-4 py-3 text-sm">
              <summary className="cursor-pointer select-none font-medium text-muted">Details</summary>
              <ul className="mt-2 space-y-2 text-xs text-muted">
                {uniqueDetails.map((detail, index) => <li key={index}>{detail}</li>)}
              </ul>
            </details>
          )}
        </>
      )}

      {!result && error && (
        <details className="border-t border-border px-4 py-3 text-sm">
          <summary className="cursor-pointer select-none font-medium text-muted">Details</summary>
          <p className="mt-2 whitespace-pre-wrap text-xs text-muted">{error}</p>
        </details>
      )}
    </section>
  );
}

// ---- the screen ------------------------------------------------------------------------------

// ---- the screen ------------------------------------------------------------------------------
// ---- the screen ------------------------------------------------------------------------------

export function SceneStudioEngine() {
  const telemetry = useToolExecutionTelemetry();
  const [text, setText] = useState("");
  const [analysisText, setAnalysisText] = useState("");
  const [files, setFiles] = useState<ReadonlyMap<string, Uint8Array>>(() => new Map());
  const [projectName, setProjectName] = useState("my-scene");
  const [previewQuality, setPreviewQuality] = useState<Quality>("medium");
  const [message, setMessage] = useState<Message | null>(null);
  const [copied, setCopied] = useState<"ai" | "fix" | null>(null);
  const [made, setMade] = useState<{ summary: string; notes: string[] } | null>(null);
  const [view, setView] = useState<"compose" | "build">("compose");
  const [buildAttempt, setBuildAttempt] = useState(0);
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const [expandedPreviewOpen, setExpandedPreviewOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const projectInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const voiceController = useVoiceController();

  useEffect(() => {
    const wait = text.length > 4000 ? 0 : 500;
    const timer = setTimeout(() => {
      // JSON is analysed as it is typed; natural-language prompts go to the local Director on Build.
      setAnalysisText(text.trimStart().startsWith("{") ? text : "");
    }, wait);
    return () => clearTimeout(timer);
  }, [text]);

  const uploadNames = useMemo(() => new Set(files.keys()), [files]);
  const analysis = useMemo(
    () => (analysisText.trim() === "" ? null : analyseScene(analysisText, { library, uploads: uploadNames })),
    [analysisText, uploadNames],
  );
  const empty: SceneAnalysis = useMemo(() => analyseScene("", { library, uploads: uploadNames }), [uploadNames]);
  const shown = analysis ?? empty;
  const simulation = useSimulation(shown.scene, shown.ok, files);
  const notes = extraNotes(shown);
  const scene = shown.scene;
  const hasDialogue = !!scene && scene.dialogue.length > 0;
  const viewerSim = playbackOf(simulation);
  const viewer = useMemo(
    () => (scene && shown.ok ? viewerCheck(scene, { sim: viewerSim ?? undefined }) : null),
    [scene, shown.ok, viewerSim],
  );

  const flash = (kind: Message["kind"], body: string) => setMessage({ kind, text: body });

  const copy = async (what: "ai" | "fix") => {
    const body =
      what === "ai"
        ? buildAiInstructions({ manifest, uploads: [...files.keys()], assetQuery: text })
        : buildFixRequest(shown.issues, text);
    const ok = await copyText(body);
    if (ok) {
      setCopied(what);
      setTimeout(() => setCopied((value) => (value === what ? null : value)), 2500);
    } else {
      flash("problem", "Your browser blocked copying. Allow clipboard access for this site and try again.");
    }
  };

  const applyDirectorResult = (result: ReturnType<typeof directScene>) => {
    if (!result.ok) {
      setMade(null);
      flash("problem", result.notes.join(" "));
      telemetry?.finish("failure", "SCENE_DIRECTOR_FAILED");
      return false;
    }
    setText(result.text);
    setAnalysisText(result.text);
    setMade({ summary: result.summary, notes: result.notes });
    setMessage(null);
    return true;
  };

  const startBuild = () => {
    setAttachmentMenuOpen(false);
    setVoiceMenuOpen(false);
    let sceneText = text.trim();
    if (sceneText === "") {
      flash("problem", "Paste a Scene Studio JSON scene or describe the scene first.");
      return;
    }
    if (!sceneText.startsWith("{")) {
      const result = directScene(sceneText, { library, uploads: uploadNames });
      if (!applyDirectorResult(result)) return;
      sceneText = result.text;
    }
    const checked = analyseScene(sceneText, { library, uploads: uploadNames });
    setAnalysisText(sceneText);
    if (!checked.ok) {
      flash("problem", issueSummary(checked.errors, checked.warnings) + ". Correct the JSON scene before building the video.");
      return;
    }
    setMessage(null);
    setView("build");
    setBuildAttempt((attempt) => attempt + 1);
  };

  const addFiles = async (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    const next = new Map(files);
    let total = [...next.values()].reduce((sum, file) => sum + file.length, 0);
    const problems: string[] = [];
    let added = 0;
    for (const file of Array.from(picked)) {
      const lower = file.name.toLowerCase();
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (lower.endsWith(".zip")) {
          const opened = await openProject(bytes, inflateRaw);
          for (const issue of opened.issues) problems.push(issue.message + " " + issue.fix);
          if (opened.sceneText !== undefined) {
            setText(opened.sceneText);
            setAnalysisText(opened.sceneText);
            if (opened.name) setProjectName(opened.name);
          }
          for (const [name, data] of opened.assets) {
            total += data.length;
            next.set(name, data);
            added++;
          }
        } else if (lower.endsWith(".json")) {
          const body = new TextDecoder().decode(bytes);
          setText(body);
          setAnalysisText(body);
          setProjectName(file.name.replace(/\.json$/i, ""));
          added++;
        } else {
          const checked = checkLooseFile(file.name, bytes);
          if (!checked.ok) {
            problems.push(checked.issue.message + " " + checked.issue.fix);
          } else if (total + bytes.length > BUNDLE_LIMITS.maxTotalBytes) {
            problems.push('"' + file.name + '" was not added: the project would be larger than ' + fileSizeLabel(BUNDLE_LIMITS.maxTotalBytes) + ".");
          } else {
            total += bytes.length;
            next.set(checked.name, bytes);
            added++;
          }
        }
      } catch (cause) {
        problems.push('"' + file.name + '" could not be read: ' + errorText(cause));
      }
    }
    setFiles(next);
    if (problems.length > 0) flash("problem", problems.join("\n"));
    else if (added > 0) flash("ok", added + " " + (added === 1 ? "file" : "files") + " added.");
    if (fileInput.current) fileInput.current.value = "";
    if (projectInput.current) projectInput.current.value = "";
    if (photoInput.current) photoInput.current.value = "";
    setAttachmentMenuOpen(false);
  };

  const saveZip = async () => {
    try {
      let sceneText = text.trim();
      if (sceneText !== "" && !sceneText.startsWith("{")) {
        const generated = directScene(sceneText, { library, uploads: uploadNames });
        if (!generated.ok) throw new Error(generated.notes.join(" "));
        sceneText = generated.text;
        setText(sceneText);
        setAnalysisText(sceneText);
        setMade({ summary: generated.summary, notes: generated.notes });
      }
      if (sceneText === "") throw new Error("Paste or describe a scene before saving a project.");
      const baked = simulation.status === "ready" && simulation.resolution.source === "baked" ? simulation.resolution : null;
      const assets = new Map(files);
      if (baked?.file) {
        assets.set(baked.file.name, baked.file.bytes);
        sceneText = withSimReference(sceneText, baked.scene.sim ?? null);
      }
      const bytes = await saveProject({ name: projectName, sceneText, assets }, deflateRaw);
      saveBytes(bytes, downloadName(projectName, "zip"), "application/zip");
      flash("ok", "Project saved. Open it again later from the + menu.");
    } catch (cause) {
      flash("problem", "The project could not be saved: " + errorText(cause));
    }
    setAttachmentMenuOpen(false);
  };

  const saveCaptions = () => {
    const currentScene = shown.scene;
    if (!currentScene) return;
    const srt = toSrt(captionGroups(shown.spokenLines, currentScene.captions.wordsPerGroup));
    saveBytes(new TextEncoder().encode(srt), downloadName(projectName, "srt"), "text/plain");
    setAttachmentMenuOpen(false);
  };

  const chooseExample = (example: keyof typeof EXAMPLE_SCENES) => {
    const exampleText = EXAMPLE_SCENES[example];
    setText(exampleText);
    setAnalysisText(exampleText);
    setMade(null);
    setMessage(null);
    setAttachmentMenuOpen(false);
  };

  const showExpandedPreview = () => {
    setAttachmentMenuOpen(false);
    setVoiceMenuOpen(false);
    setExpandedPreviewOpen(true);
  };

  const showVoiceMenu = () => {
    setAttachmentMenuOpen(false);
    setVoiceMenuOpen((open) => !open);
  };

  const showAddMenu = () => {
    setVoiceMenuOpen(false);
    setAttachmentMenuOpen((open) => !open);
  };

  const openBuild = view === "build";
  const buildCanStart = !!scene && shown.ok && simulation.status !== "baking";
  const inputPreview = text.trim();
  const inputIsJson = inputPreview.startsWith("{");

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4">
      {openBuild ? (
        <>
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-xl font-semibold tracking-tight text-fg">Build your video</h2>
              <p className="mt-1 text-xs text-muted">Your scene is rendered on this device.</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setView("compose")}>
              <ChevronLeft /> Back to editor
            </Button>
          </header>

          <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(132px,0.9fr)] items-stretch gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(220px,280px)] sm:gap-3" aria-label="Video render and live progress">
            <PreviewPanel analysis={shown} files={files} quality={previewQuality} simulation={simulation} autoPlay />
            <ExportPanel
              key={buildAttempt}
              analysis={shown}
              files={files}
              projectName={projectName}
              voice={voiceController}
              simulation={simulation}
              autoStart
              canStart={buildCanStart}
            />
          </div>

          <section className="space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-border)] sm:p-5" aria-label="Scene review">
            {made && <div className="rounded-lg bg-surface-2 p-3 text-xs text-muted"><p className="font-medium text-fg">{made.summary}</p>{made.notes.map((note,index)=><p key={index} className="mt-1">{note}</p>)}</div>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-fg">Scene review</h3>
              <span className="text-xs text-muted">{viewer ? viewerSummary(viewer).replace(/\.$/, "") : issueSummary(shown.errors, shown.warnings)}</span>
            </div>
            {viewer && viewer.findings.length > 0 && (
              <ul className="space-y-2" aria-label="Scene review findings">
                {viewer.findings.map((finding, index) => (
                  <li key={finding.id + "-" + index} className="rounded-lg border border-border bg-surface-2 p-3 text-xs">
                    <p className={finding.severity === "flag" ? "font-medium text-danger" : "font-medium text-warn"}>
                      {finding.message}
                    </p>
                    <p className="mt-1 text-muted">{finding.fix}</p>
                    <p className="mt-1 text-[11px] text-subtle">
                      {finding.at !== undefined ? "At " + finding.at + " s · " : ""}
                      Rule {finding.law} · evidence {finding.grade}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {viewer && viewer.notes.length > 0 && (
              <ul className="space-y-1 text-xs text-muted" aria-label="Scene review notes">
                {viewer.notes.map((note, index) => <li key={index}>{note}</li>)}
              </ul>
            )}
            {shown.issues.length > 0 && (
              <ul className="space-y-2 text-xs" aria-label="Scene validation">
                {shown.issues.map((issue, index) => (
                  <li key={index} className="rounded-lg bg-surface-2 p-3">
                    <p className={issue.severity === "error" ? "font-medium text-danger" : "font-medium text-warn"}>{issue.message}</p>
                    <p className="mt-1 text-muted">{issue.fix}</p>
                    <p className="mt-1 font-mono text-[11px] text-subtle">{issue.path}</p>
                  </li>
                ))}
              </ul>
            )}
            {notes.length > 0 && (
              <ul className="space-y-1 text-xs text-muted" aria-label="Scene preparation notes">
                {notes.map((note, index) => <li key={index}>{note}</li>)}
              </ul>
            )}
            {(!viewer || (viewer.findings.length === 0 && viewer.notes.length === 0)) && shown.issues.length === 0 && notes.length === 0 && (
              <p className="rounded-lg bg-surface-2 px-3 py-3 text-sm text-muted">No scene review flags were found. The scene passed the available checks.</p>
            )}
          </section>
        </>
      ) : (
        <>
          <header className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold tracking-tight text-fg">Scene Studio</h2>
            <span className="rounded-full bg-surface-2 px-3 py-1 text-xs text-muted">Local Director</span>
          </header>

          <section className="space-y-3 rounded-2xl border border-border bg-surface p-3 shadow-[var(--shadow-border)] sm:p-4" aria-label="Scene input">
            <label className="block text-base font-semibold text-fg" htmlFor="scene-studio-input">
              Paste your scene JSON or describe it
            </label>
            <Textarea
              id="scene-studio-input"
              value={text}
              onChange={(event) => setText(event.target.value)}
              spellCheck={false}
              rows={11}
              maxLength={1000000}
              className={"min-h-56 resize-y " + (text.trimStart().startsWith("{") ? "font-mono text-xs" : "text-sm")}
              placeholder="Paste a Scene Studio JSON scene or describe what you want to create…"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={"text-xs " + (analysis && shown.errors > 0 ? "text-danger" : analysis && shown.warnings > 0 ? "text-warn" : "text-muted")} role="status">
                {analysis
                  ? issueSummary(shown.errors, shown.warnings)
                  : text.trim() === ""
                    ? "Waiting for a scene"
                    : text.trimStart().startsWith("{")
                      ? "Checking scene JSON…"
                      : "Description ready to build"}
              </span>
              {analysis && shown.issues.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => void copy("fix")}>
                  {copied === "fix" ? <Check /> : <Copy />}
                  {copied === "fix" ? "Copied fix request" : "Copy fix request"}
                </Button>
              )}
            </div>

            <div className="relative flex items-center gap-2 border-t border-border pt-2">
              <Button size="sm" variant="ghost" className="h-11 w-11 shrink-0 px-0"
                aria-label="Add files, photos, examples or project settings"
                aria-expanded={attachmentMenuOpen} onClick={showAddMenu}>
                <Plus className="size-6" />
              </Button>

              {attachmentMenuOpen && (
                <div role="menu" aria-label="Scene attachments and settings" className="absolute bottom-full left-0 z-40 mb-2 max-h-[72vh] w-[min(20rem,calc(100vw-3rem))] space-y-1 overflow-y-auto rounded-2xl border border-border bg-surface p-3 shadow-xl">
                  <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">Add to your scene</p>
                  <Button size="sm" variant="ghost" className="w-full justify-start" onClick={() => fileInput.current?.click()}><Upload /> Add files</Button>
                  <Button size="sm" variant="ghost" className="w-full justify-start" onClick={() => projectInput.current?.click()}><FolderOpen /> Open project</Button>
                  <Button size="sm" variant="ghost" className="w-full justify-start" onClick={() => photoInput.current?.click()}><ImageIcon /> Add photo</Button>
                  <div className="my-2 border-t border-border" />
                  <div className="space-y-2 px-2 py-2">
                    <label className="block text-xs font-medium text-muted" htmlFor="scene-studio-quality">Preview quality</label>
                    <Select id="scene-studio-quality" className="w-full" value={previewQuality} onChange={(event) => setPreviewQuality(event.target.value as Quality)}>
                      <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
                    </Select>
                  </div>
                  <div className="space-y-1 border-t border-border pt-2">
                    <label className="block px-2 text-xs font-medium text-muted" htmlFor="scene-studio-project-name">Project name</label>
                    <input id="scene-studio-project-name" value={projectName} onChange={(event) => setProjectName(event.target.value)}
                      className="h-9 w-full rounded-lg bg-surface-2 px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
                    <Button size="sm" variant="ghost" className="w-full justify-start" disabled={text.trim() === ""} onClick={() => void saveZip()}><Save /> Save project</Button>
                    {hasDialogue && <Button size="sm" variant="ghost" className="w-full justify-start" onClick={saveCaptions}><Captions /> Save captions (.srt)</Button>}
                  </div>
                  <div className="space-y-1 border-t border-border pt-2">
                    <p className="px-2 text-xs font-medium text-muted">Examples</p>
                    <div className="grid grid-cols-2 gap-1">
                      <Button size="sm" variant="ghost" onClick={() => chooseExample("3d")}>3D example</Button>
                      <Button size="sm" variant="ghost" onClick={() => chooseExample("2d")}>2D example</Button>
                      <Button size="sm" variant="ghost" onClick={() => chooseExample("pencil")}>Pencil example</Button>
                      <Button size="sm" variant="ghost" onClick={() => chooseExample("lesson")}>Maths lesson</Button>
                    </div>
                  </div>
                  <div className="space-y-1 border-t border-border pt-2">
                    <Button size="sm" variant="ghost" className="w-full justify-start" onClick={() => void copy("ai")}><Sparkles /> {copied === "ai" ? "Copied AI instructions" : "Copy AI instructions"}</Button>
                    <Button size="sm" variant="ghost" className="w-full justify-start" disabled={!analysis || shown.issues.length === 0} onClick={() => void copy("fix")}><Copy /> {copied === "fix" ? "Copied fix request" : "Copy fix request"}</Button>
                    <Button size="sm" variant="ghost" className="w-full justify-start text-danger" disabled={text === ""} onClick={() => { setText(""); setAnalysisText(""); setMade(null); setMessage(null); setAttachmentMenuOpen(false); }}><Trash2 /> Clear scene input</Button>
                  </div>
                </div>
              )}

              <div className="ml-auto flex items-center gap-1">
                <Button size="sm" variant="ghost" className="h-11 w-11 shrink-0 px-0"
                  aria-label="Preview your scene text" onClick={showExpandedPreview}>
                  <Maximize2 className="size-5" />
                </Button>
                <div className="relative">
                  <Button size="sm" variant="ghost" className="h-11 w-11 shrink-0 px-0"
                    aria-label="Choose a dialogue voice" aria-expanded={voiceMenuOpen} onClick={showVoiceMenu}>
                    <Mic className="size-5" />
                  </Button>
                  {voiceMenuOpen && (
                    <div className="absolute bottom-full right-0 z-40 mb-2 w-[min(21rem,calc(100vw-3rem))] rounded-2xl border border-border bg-surface p-3 shadow-xl">
                      <p className="mb-2 px-1 text-xs font-semibold text-muted">Dialogue voices</p>
                      <VoiceControls controller={voiceController} alwaysShowVoicePicker />
                    </div>
                  )}
                </div>
                <Button size="sm" className="h-11 w-11 shrink-0 rounded-full px-0"
                  aria-label="Build video from this scene" disabled={text.trim() === ""} onClick={startBuild}>
                  <ArrowUp className="size-6" />
                </Button>
              </div>
            </div>

            {files.size > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="Added scene files">
                {[...files].map(([name, data]) => (
                  <li key={name} className="flex max-w-full items-center gap-2 rounded-full bg-surface-2 px-3 py-1.5 text-xs">
                    <FolderOpen className="size-3.5 shrink-0 text-muted" />
                    <span className="max-w-48 truncate font-medium text-fg">{name}</span>
                    <span className="shrink-0 text-muted">{fileSizeLabel(data.length)}</span>
                    <button type="button" className="rounded p-0.5 text-muted hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      aria-label={"Remove " + name} onClick={() => { const next = new Map(files); next.delete(name); setFiles(next); }}>
                      <X className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {message && (
            <p role={message.kind === "problem" ? "alert" : "status"} className={"whitespace-pre-line rounded-lg px-3 py-2 text-sm " + (message.kind === "problem" ? "border border-danger/40 text-danger" : "bg-surface-2 text-muted")}>
              {message.text}
            </p>
          )}
        </>
      )}

      <input ref={fileInput} type="file" multiple hidden accept={PICKABLE} onChange={(event) => void addFiles(event.target.files)} />
      <input ref={projectInput} type="file" hidden accept=".zip,application/zip" onChange={(event) => void addFiles(event.target.files)} />
      <input ref={photoInput} type="file" multiple hidden accept="image/*" onChange={(event) => void addFiles(event.target.files)} />

      {expandedPreviewOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setExpandedPreviewOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="scene-studio-expanded-title" className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl">
            <header className="flex items-center justify-between gap-3 border-b border-border p-4">
              <h3 id="scene-studio-expanded-title" className="font-semibold text-fg">Scene text preview</h3>
              <Button size="sm" variant="ghost" aria-label="Close scene preview" onClick={() => setExpandedPreviewOpen(false)}>
                <X />
              </Button>
            </header>
            <div className="min-h-0 space-y-4 overflow-y-auto p-4">
              {inputPreview !== "" && (
                <section className="space-y-2">
                  <h4 className="text-sm font-semibold text-fg">{inputIsJson ? "Scene JSON" : "Scene description"}</h4>
                  {inputIsJson
                    ? <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-surface-2 p-3 font-mono text-xs text-fg">{inputPreview}</pre>
                    : <p className="whitespace-pre-wrap rounded-xl bg-surface-2 p-3 text-sm text-fg">{inputPreview}</p>}
                </section>
              )}
              {inputPreview === "" && (
                <p className="text-sm text-muted">Paste a JSON scene or describe a scene in the input bar to preview it here.</p>
              )}
            </div>
            <footer className="flex justify-end border-t border-border p-3">
              <Button size="sm" onClick={() => setExpandedPreviewOpen(false)}>Close preview</Button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
