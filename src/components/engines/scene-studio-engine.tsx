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
import { analyseScene, downloadName, EXAMPLE_SCENES, extraNotes, fileSizeLabel, frameAtElapsed, issueSummary, previewSize, timeLabel } from "@/lib/scene-studio/studio-session";
import type { SceneAnalysis } from "@/lib/scene-studio/studio-session";
import type { SimPlayback } from "@/lib/scene-studio/sim-file";
import type { Quality, Scene } from "@/lib/scene-studio/types";
import { viewerCheck, viewerSummary } from "@/lib/scene-studio/viewer-lint";
import assetManifestJson from "../../../apps/shared/scene-studio/asset-manifest.json";
import type { VoiceController } from "@/lib/scene-studio/voice-controller";
import { exportSceneVideo, FramePainter } from "./scene-studio-runtime";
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

// ---- preview ---------------------------------------------------------------------------------

function PreviewPanel({ analysis, files, quality, simulation }: { analysis: SceneAnalysis; files: ReadonlyMap<string, Uint8Array>; quality: Quality; simulation: SimulationState }) {
  const scene = analysis.scene;
  const hostRef = useRef<HTMLDivElement>(null);
  const painterRef = useRef<FramePainter | null>(null);
  const frameRef = useRef(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const fps = scene?.settings.fps ?? 30;
  const frames = Math.max(1, analysis.frameCount);
  const sim: SimPlayback | null = playbackOf(simulation);
  const working = simulation.status === "baking";

  const show = useCallback((f: number) => {
    frameRef.current = f;
    setFrame(f);
    try {
      painterRef.current?.paint(f);
    } catch (e) {
      setPlaying(false);
      setError(`The preview stopped: ${errorText(e)}`);
    }
  }, []);

  // build the picture whenever the scene, the added files or the preview quality change
  useEffect(() => {
    setPlaying(false);
    // the picture is built once the physics (if the scene has any) has been worked out
    if (!scene || !analysis.ok || working) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    let created: FramePainter | null = null;
    setError(null);
    setLoading(true);
    const host = hostRef.current;
    const size = previewSize(scene.settings.width, scene.settings.height, Math.min(960, host?.clientWidth || 640));
    FramePainter.create({ scene, plans: analysis.plans, files, width: size.width, height: size.height, quality, lines: analysis.spokenLines, sim: sim ?? undefined })
      .then((painter) => {
        if (cancelled) {
          painter.dispose();
          return;
        }
        created = painter;
        painterRef.current = painter;
        painter.canvas.style.cssText = "display:block;width:100%;height:auto;border-radius:0.5rem;background:#000";
        painter.canvas.setAttribute("aria-label", "Scene preview");
        hostRef.current?.replaceChildren(painter.canvas);
        setNotes(painter.notes);
        setLoading(false);
        show(Math.min(frameRef.current, frames - 1));
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(`The preview could not be built: ${errorText(e)}`);
        setLoading(false);
      });
    return () => {
      cancelled = true;
      created?.dispose();
      if (painterRef.current === created) painterRef.current = null;
      hostRef.current?.replaceChildren();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, files, quality, sim, working]);

  useEffect(() => {
    if (!playing || !scene) return;
    const startedAt = performance.now() - (frameRef.current / fps) * 1000;
    let raf = 0;
    const tick = (now: number) => {
      const f = frameAtElapsed((now - startedAt) / 1000, fps, frames);
      if (f !== frameRef.current) show(f);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, scene, fps, frames, show]);

  const ready = !!scene && analysis.ok;
  return (
    <section className="min-w-0 space-y-3" aria-label="Preview">
      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow-border)]">
        <div className="relative bg-black" style={scene ? { aspectRatio: `${scene.settings.width} / ${scene.settings.height}` } : { aspectRatio: "16 / 9" }}>
          <div ref={hostRef} className="absolute inset-0 [&>canvas]:h-full [&>canvas]:w-full [&>canvas]:rounded-none" />
          {!ready && <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-white/70">Paste a scene on the right and it will play here.</div>}
          {ready && working && (
            <div className="absolute inset-0 grid place-items-center bg-black/60 text-sm text-white/80" role="status">
              Working out the physics… {simulation.status === "baking" ? Math.round(simulation.fraction * 100) : 0}%
            </div>
          )}
          {ready && !working && loading && <div className="absolute inset-0 grid place-items-center bg-black/60 text-sm text-white/80" role="status">Building your scene…</div>}
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-border px-3 py-2.5">
          <Button size="sm" variant="secondary" disabled={!ready || loading || working} onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause /> : <Play />}
            {playing ? "Pause" : "Play"}
          </Button>
          <input
            type="range"
            className="min-w-0 flex-1 accent-[var(--color-accent)]"
            min={0}
            max={Math.max(0, frames - 1)}
            value={Math.min(frame, frames - 1)}
            disabled={!ready || loading || working}
            aria-label="Move through the scene"
            onChange={(e) => {
              setPlaying(false);
              show(Number(e.target.value));
            }}
          />
          <span className="text-xs tabular-nums text-muted" aria-live="off">
            {timeLabel(frame / fps)} / {timeLabel(frames / fps)}
          </span>
        </div>
      </div>
      {error && (
        <p role="alert" className="rounded-lg border border-danger/40 bg-surface px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {[...notes, ...simulationNotes(simulation)].length > 0 && (
        <ul className="space-y-1 rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
          {[...notes, ...simulationNotes(simulation)].map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---- export ----------------------------------------------------------------------------------

const VIDEO_BUILD_STAGES = [
  "Checking that this device can make the video",
  "Preparing the voice and sound",
  "Getting the scene ready",
  "Making the video",
] as const;

function ExportPanel({
  analysis,
  files,
  projectName,
  voice,
  simulation,
  autoStart,
  canStart,
}: {
  analysis: SceneAnalysis;
  files: ReadonlyMap<string, Uint8Array>;
  projectName: string;
  voice: VoiceController | null;
  simulation: SimulationState;
  autoStart: boolean;
  canStart: boolean;
}) {
  const telemetry = useToolExecutionTelemetry();
  const scene = analysis.scene;
  const [running, setRunning] = useState<{ stage: string; done: number; total: number } | null>(null);
  const [result, setResult] = useState<(VideoExportResult & { url: string; name: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const resultUrl = useRef<string | null>(null);
  const autoStarted = useRef(false);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    },
    [],
  );

  const start = useCallback(async () => {
    if (!scene || !analysis.ok || simulation.status === "baking") return;
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setResult(null);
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
      if (voice && voice.state.status === "failed") made.notes.unshift("The voice was left out of this video: " + voice.state.message);
      const url = URL.createObjectURL(new Blob([made.bytes as BlobPart], { type: "video/mp4" }));
      resultUrl.current = url;
      setResult({ ...made, url, name: downloadName(projectName, "mp4") });
      telemetry?.finish("success");
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") {
        setError("The video build was cancelled. You can start it again.");
        telemetry?.finish("cancelled", "VIDEO_EXPORT_CANCELLED");
      } else {
        setError(errorText(cause));
        telemetry?.finish("failure", "VIDEO_EXPORT_FAILED");
      }
    } finally {
      setRunning(null);
      abortRef.current = null;
    }
  }, [analysis, files, projectName, scene, simulation, telemetry, voice]);

  useEffect(() => {
    if (!autoStart || !canStart || autoStarted.current) return;
    autoStarted.current = true;
    void start();
  }, [autoStart, canStart, start]);

  const stageIndex = running ? Math.max(0, VIDEO_BUILD_STAGES.indexOf(running.stage as (typeof VIDEO_BUILD_STAGES)[number])) : -1;
  const stageMilestones = [4, 12, 23, 30];
  const percent = running
    ? stageIndex === 3
      ? 30 + Math.round((running.done / Math.max(1, running.total)) * 70)
      : stageMilestones[Math.max(0, stageIndex)]
    : result
      ? 100
      : 0;

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-border)] sm:p-5" aria-label="Video build progress">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-fg">{result ? "Your video is ready" : "Building your video"}</h3>
          {scene && <p className="mt-1 text-xs text-muted">{scene.settings.width}×{scene.settings.height} · {scene.settings.fps} fps · {scene.settings.duration}s</p>}
        </div>
        {running ? (
          <Button variant="outline" size="sm" onClick={() => abortRef.current?.abort()}>
            <X /> Cancel
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled={!canStart} onClick={() => void start()}>
            <ArrowUp /> {result ? "Build again" : error ? "Try again" : "Start build"}
          </Button>
        )}
      </div>

      {autoStart && !canStart && !running && !result && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-3 text-sm text-muted">
          <LoaderCircle className="size-4 animate-spin" />
          Preparing the scene and its physics before video rendering…
        </div>
      )}

      {running && (
        <div className="space-y-3" role="status" aria-live="polite">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2 text-sm text-fg">
              <LoaderCircle className="size-4 shrink-0 animate-spin text-accent" />
              <span className="truncate">{running.stage}</span>
            </div>
            <strong className="shrink-0 text-lg tabular-nums text-fg">{percent}%</strong>
          </div>
          <div
            className="h-2.5 overflow-hidden rounded-full bg-surface-2"
            role="progressbar"
            aria-label="Estimated video build progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div className="h-full rounded-full bg-accent transition-[width] duration-500 ease-out" style={{ width: percent + "%" }} />
          </div>
          <p className="text-xs text-muted">
            {stageIndex === 3 && running.total > 0
              ? running.done + " of " + running.total + " frames rendered"
              : "Preparing the next build stage"}
            {" · overall progress is an estimate until frame rendering begins"}
          </p>
          <ol className="grid gap-2 sm:grid-cols-2">
            {VIDEO_BUILD_STAGES.map((stage, index) => {
              const complete = !!result || (!!running && index < stageIndex);
              const active = !!running && index === stageIndex;
              return (
                <li key={stage} className="flex min-w-0 items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-xs">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface text-muted">
                    {complete ? <Check className="size-3.5 text-ok" /> : active ? <LoaderCircle className="size-3.5 animate-spin text-accent" /> : index + 1}
                  </span>
                  <span className={active ? "font-medium text-fg" : complete ? "text-muted" : "text-subtle"}>
                    {stage}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-lg border border-danger/40 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      {result && !running && (
        <div className="space-y-3">
          <video src={result.url} controls playsInline className="w-full rounded-xl bg-black" aria-label="Finished scene video" />
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" onClick={() => saveBytes(result.bytes, result.name, "video/mp4")}>
              <Download /> Save {result.name} ({fileSizeLabel(result.bytes.length)})
            </Button>
            {result.silent && <span className="text-xs text-muted">This video has no sound.</span>}
          </div>
          {result.notes.length > 0 && (
            <ul className="space-y-1 rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
              {result.notes.map((note, index) => <li key={index}>{note}</li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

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
  const [words, setWords] = useState("");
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
    const timer = setTimeout(() => setAnalysisText(text), wait);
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
        ? buildAiInstructions({ manifest, uploads: [...files.keys()], assetQuery: words })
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
    if (sceneText === "" && words.trim() !== "") {
      const result = directScene(words, { library, uploads: uploadNames });
      if (!applyDirectorResult(result)) return;
      sceneText = result.text;
    }
    if (sceneText === "") {
      flash("problem", "Paste a Scene Studio JSON scene or describe the scene first.");
      return;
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
      if (sceneText === "" && words.trim() !== "") {
        const generated = directScene(words, { library, uploads: uploadNames });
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
  const promptPreview = words.trim();
  const jsonPreview = text.trim();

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

          <PreviewPanel analysis={shown} files={files} quality={previewQuality} simulation={simulation} />

          <section className="space-y-3 rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-border)] sm:p-5" aria-label="Scene review">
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

          <section className="space-y-3 rounded-2xl border border-border bg-surface p-3 shadow-[var(--shadow-border)] sm:p-4" aria-label="Paste your scene JSON">
            <label className="block text-base font-semibold text-fg" htmlFor="scene-studio-text">Paste your scene here</label>
            <Textarea
              id="scene-studio-text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              spellCheck={false}
              rows={11}
              className="min-h-56 resize-y font-mono text-xs"
              placeholder='{ "version": "1.0", ... }'
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={"text-xs " + (shown.errors > 0 ? "text-danger" : shown.warnings > 0 ? "text-warn" : "text-muted")} role="status">
                {analysis ? issueSummary(shown.errors, shown.warnings) : "Waiting for a scene"}
              </span>
              {analysis && shown.issues.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => void copy("fix")}>
                  {copied === "fix" ? <Check /> : <Copy />}
                  {copied === "fix" ? "Copied fix request" : "Copy fix request"}
                </Button>
              )}
            </div>

            <div className="relative flex items-center gap-2 border-t border-border pt-2">
              <Button
                size="sm"
                variant="ghost"
                className="h-11 w-11 shrink-0 px-0"
                aria-label="Add files, photos, examples or project settings"
                aria-expanded={attachmentMenuOpen}
                onClick={showAddMenu}
              >
                <Plus className="size-6" />
              </Button>

              {attachmentMenuOpen && (
                <div role="menu" aria-label="Scene attachments and settings" className="absolute bottom-full left-0 z-40 mb-2 max-h-[72vh] w-[min(20rem,calc(100vw-3rem))] space-y-1 overflow-y-auto rounded-2xl border border-border bg-surface p-3 shadow-xl">
                  <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">Add to your scene</p>
                  <Button size="sm" variant="ghost" className="w-full justify-start" onClick={() => fileInput.current?.click()}>
                    <Upload /> Add files
                  </Button>
                  <Button size="sm" variant="ghost" className="w-full justify-start" onClick={() => projectInput.current?.click()}>
                    <FolderOpen /> Open project
                  </Button>
                  <Button size="sm" variant="ghost" className="w-full justify-start" onClick={() => photoInput.current?.click()}>
                    <ImageIcon /> Add photo
                  </Button>
                  <div className="my-2 border-t border-border" />
                  <div className="space-y-2 px-2 py-2">
                    <label className="block text-xs font-medium text-muted" htmlFor="scene-studio-quality">Preview quality</label>
                    <Select id="scene-studio-quality" className="w-full" value={previewQuality} onChange={(event) => setPreviewQuality(event.target.value as Quality)}>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </Select>
                  </div>
                  <div className="space-y-1 border-t border-border pt-2">
                    <label className="block px-2 text-xs font-medium text-muted" htmlFor="scene-studio-project-name">Project name</label>
                    <input
                      id="scene-studio-project-name"
                      value={projectName}
                      onChange={(event) => setProjectName(event.target.value)}
                      className="h-9 w-full rounded-lg bg-surface-2 px-3 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    />
                    <Button size="sm" variant="ghost" className="w-full justify-start" disabled={text.trim() === "" && words.trim() === ""} onClick={() => void saveZip()}>
                      <Save /> Save project
                    </Button>
                    {hasDialogue && (
                      <Button size="sm" variant="ghost" className="w-full justify-start" onClick={saveCaptions}>
                        <Captions /> Save captions (.srt)
                      </Button>
                    )}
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
                    <Button size="sm" variant="ghost" className="w-full justify-start" onClick={() => void copy("ai")}>
                      <Sparkles /> {copied === "ai" ? "Copied AI instructions" : "Copy AI instructions"}
                    </Button>
                    <Button size="sm" variant="ghost" className="w-full justify-start" disabled={!analysis || shown.issues.length === 0} onClick={() => void copy("fix")}>
                      <Copy /> {copied === "fix" ? "Copied fix request" : "Copy fix request"}
                    </Button>
                    <Button size="sm" variant="ghost" className="w-full justify-start text-danger" disabled={text === ""} onClick={() => { setText(""); setAnalysisText(""); setMade(null); setMessage(null); setAttachmentMenuOpen(false); }}>
                      <Trash2 /> Clear scene JSON
                    </Button>
                  </div>
                </div>
              )}

              <div className="ml-auto flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-11 w-11 shrink-0 px-0"
                  aria-label="Preview your scene text and prompt"
                  onClick={showExpandedPreview}
                >
                  <Maximize2 className="size-5" />
                </Button>
                <div className="relative">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-11 w-11 shrink-0 px-0"
                    aria-label="Choose a dialogue voice"
                    aria-expanded={voiceMenuOpen}
                    onClick={showVoiceMenu}
                  >
                    <Mic className="size-5" />
                  </Button>
                  {voiceMenuOpen && (
                    <div className="absolute bottom-full right-0 z-40 mb-2 w-[min(21rem,calc(100vw-3rem))] rounded-2xl border border-border bg-surface p-3 shadow-xl">
                      <p className="mb-2 px-1 text-xs font-semibold text-muted">Dialogue voices</p>
                      <VoiceControls controller={voiceController} alwaysShowVoicePicker />
                    </div>
                  )}
                </div>
                <Button
                  size="sm"
                  className="h-11 w-11 shrink-0 rounded-full px-0"
                  aria-label="Build video from this scene"
                  disabled={text.trim() === "" && words.trim() === ""}
                  onClick={startBuild}
                >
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
                    <button
                      type="button"
                      className="rounded p-0.5 text-muted hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      aria-label={"Remove " + name}
                      onClick={() => {
                        const next = new Map(files);
                        next.delete(name);
                        setFiles(next);
                      }}
                    >
                      <X className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3 rounded-2xl border border-border bg-surface p-3 shadow-[var(--shadow-border)] sm:p-4" aria-label="Describe your scene">
            <label className="block text-base font-semibold text-fg" htmlFor="scene-studio-words">Or just describe it</label>
            <Textarea
              id="scene-studio-words"
              value={words}
              onChange={(event) => setWords(event.target.value)}
              rows={4}
              maxLength={2000}
              placeholder="A girl chasing a dog through a rainy park, pencil style"
            />
            <p className="text-xs text-muted">Describe the action, characters, setting and visual style. Build turns your description into a scene locally before rendering the video.</p>
            {made && (
              <div className="space-y-1 text-xs" role="status">
                <p className="font-medium text-fg">{made.summary}</p>
                {made.notes.length > 0 && (
                  <ul className="space-y-1 text-muted">
                    {made.notes.map((note, index) => <li key={index}>{note}</li>)}
                  </ul>
                )}
              </div>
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
              {jsonPreview !== "" && (
                <section className="space-y-2">
                  <h4 className="text-sm font-semibold text-fg">Scene JSON</h4>
                  <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-surface-2 p-3 font-mono text-xs text-fg">{jsonPreview}</pre>
                </section>
              )}
              {promptPreview !== "" && (
                <section className="space-y-2">
                  <h4 className="text-sm font-semibold text-fg">Scene prompt</h4>
                  <p className="whitespace-pre-wrap rounded-xl bg-surface-2 p-3 text-sm text-fg">{promptPreview}</p>
                </section>
              )}
              {jsonPreview === "" && promptPreview === "" && (
                <p className="text-sm text-muted">Paste a JSON scene or describe a scene to preview it here.</p>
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
