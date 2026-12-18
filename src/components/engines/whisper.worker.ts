import { WHISPER_BASE_MODEL } from "@/lib/transcription/whisper-model-config";

type Segment = { text: string; start: number; end: number };
type WhisperResult = {
  text?: string;
  chunks?: Array<{ text?: string; timestamp?: [number | null, number | null] }>;
};
type Transcriber = (audio: Float32Array, options: Record<string, unknown>) => Promise<WhisperResult>;
type RuntimeModule = {
  env: {
    allowRemoteModels: boolean;
    useBrowserCache: boolean;
    useWasmCache: boolean;
    cacheKey: string;
    backends: { onnx: { wasm: { numThreads: number; proxy: boolean } } };
  };
  pipeline: (task: string, model: string, options: Record<string, unknown>) => Promise<Transcriber>;
};
type WorkerMessage =
  | { type: "load" }
  | { type: "transcribe"; id: number; audio: ArrayBuffer; language: string; translate: boolean };
type WorkerResponse =
  | { type: "progress"; progress: number }
  | { type: "ready" }
  | { type: "result"; id: number; segments: Segment[] }
  | { type: "error"; id?: number; message: string };

let transcriber: Transcriber | null = null;
let loading: Promise<void> | null = null;
let busy = false;

function post(message: WorkerResponse) {
  self.postMessage(message);
}

function normalizeLanguage(value: string): string | undefined {
  const language = value.trim().toLowerCase();
  if (!language || language === "auto") return undefined;
  if (language.length > 35) throw new Error("Enter a valid language name or ISO language code.");
  try {
    const code = language.split("-")[0];
    const display = new Intl.DisplayNames(["en"], { type: "language" }).of(code);
    return display ? display.toLowerCase() : language;
  } catch {
    return language;
  }
}

async function ensureLoaded(): Promise<void> {
  if (transcriber) return;
  if (!loading) {
    loading = (async () => {
      const runtime = await import(/* @vite-ignore */ WHISPER_BASE_MODEL.runtimeUrl) as RuntimeModule;
      runtime.env.allowRemoteModels = true;
      runtime.env.useBrowserCache = true;
      runtime.env.useWasmCache = true;
      runtime.env.cacheKey = WHISPER_BASE_MODEL.cacheKey;
      runtime.env.backends.onnx.wasm.numThreads = 1;
      runtime.env.backends.onnx.wasm.proxy = false;
      transcriber = await runtime.pipeline(
        "automatic-speech-recognition",
        WHISPER_BASE_MODEL.modelId,
        {
          revision: WHISPER_BASE_MODEL.sourceRevision,
          dtype: WHISPER_BASE_MODEL.dtype,
          progress_callback: (state: { progress?: number }) => {
            const value = Number(state?.progress);
            if (Number.isFinite(value)) post({ type: "progress", progress: Math.max(0, Math.min(99, Math.round(value))) });
          },
        },
      );
    })().catch((cause) => {
      loading = null;
      throw cause;
    });
  }
  await loading;
}

self.addEventListener("message", (event: MessageEvent<WorkerMessage>) => {
  const message = event.data;
  if (message.type === "load") {
    void ensureLoaded().then(() => post({ type: "ready" })).catch((cause) => {
      post({ type: "error", message: cause instanceof Error ? cause.message : "Could not prepare local Whisper Base." });
    });
    return;
  }
  if (busy) {
    post({ type: "error", id: message.id, message: "A transcription chunk is already being processed." });
    return;
  }
  busy = true;
  void (async () => {
    const samples = new Float32Array(message.audio);
    try {
      await ensureLoaded();
      if (!transcriber) throw new Error("The local Whisper Base model is not ready.");
      const duration = samples.length / 16_000;
      const result = await transcriber(samples, {
        return_timestamps: true,
        chunk_length_s: 30,
        stride_length_s: 5,
        task: message.translate ? "translate" : "transcribe",
        language: normalizeLanguage(message.language),
      });
      const chunks = Array.isArray(result.chunks) ? result.chunks : [];
      const segments: Segment[] = chunks.map((chunk) => ({
        text: String(chunk.text ?? ""),
        start: Number.isFinite(chunk.timestamp?.[0]) ? Number(chunk.timestamp?.[0]) : 0,
        end: Number.isFinite(chunk.timestamp?.[1]) ? Number(chunk.timestamp?.[1]) : duration,
      })).filter((segment) => segment.text.trim().length > 0);
      if (segments.length === 0 && result.text?.trim()) {
        segments.push({ text: result.text.trim(), start: 0, end: duration });
      }
      post({ type: "result", id: message.id, segments });
    } catch (cause) {
      post({ type: "error", id: message.id, message: cause instanceof Error ? cause.message : "Local transcription failed." });
    } finally {
      samples.fill(0);
      busy = false;
    }
  })();
});

export {};
