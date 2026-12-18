import { WHISPER_BASE_MODEL } from "./whisper-model-config";

type InstallOptions = { onProgress?: (progress: number) => void };
type WorkerSignal =
  | { type: "progress"; progress?: number }
  | { type: "ready" }
  | { type: "error"; message: string };

const REGISTRY_DB = "env-whisper-install-state";
const REGISTRY_STORE = "models";
const REGISTRY_KEY = WHISPER_BASE_MODEL.id;

function openRegistry(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("This browser does not provide local model storage."));
      return;
    }
    const request = indexedDB.open(REGISTRY_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(REGISTRY_STORE)) {
        request.result.createObjectStore(REGISTRY_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local Whisper install state."));
    request.onblocked = () => reject(new Error("Local model storage is blocked by another browser tab."));
  });
}

async function readInstallState(): Promise<{ revision: string; runtimeVersion: string } | null> {
  const db = await openRegistry();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(REGISTRY_STORE, "readonly").objectStore(REGISTRY_STORE).get(REGISTRY_KEY);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error ?? new Error("Could not read local Whisper install state."));
    });
  } finally {
    db.close();
  }
}

async function writeInstallState(): Promise<void> {
  const db = await openRegistry();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(REGISTRY_STORE, "readwrite");
      tx.objectStore(REGISTRY_STORE).put({
        revision: WHISPER_BASE_MODEL.sourceRevision,
        runtimeVersion: WHISPER_BASE_MODEL.runtimeVersion,
        installedAt: Date.now(),
      }, REGISTRY_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Could not save local Whisper install state."));
      tx.onabort = () => reject(tx.error ?? new Error("Local Whisper install state write was aborted."));
    });
  } finally {
    db.close();
  }
}

export async function isWhisperBaseInstalled(): Promise<boolean> {
  try {
    const state = await readInstallState();
    if (state?.revision !== WHISPER_BASE_MODEL.sourceRevision ||
        state?.runtimeVersion !== WHISPER_BASE_MODEL.runtimeVersion) return false;
    if (!("caches" in globalThis)) return false;
    const cache = await caches.open("transformers-cache");
    return (await cache.keys()).length > 0;
  } catch {
    return false;
  }
}

export async function installWhisperBase({ onProgress }: InstallOptions = {}): Promise<void> {
  onProgress?.(0);
  if (typeof Worker === "undefined") throw new Error("This browser does not support background model installation.");
  if (navigator.storage?.persist) {
    try { await navigator.storage.persist(); } catch { /* Persistent storage is browser-controlled. */ }
  }
  const worker = new Worker(
    new URL("../../components/engines/whisper.worker.ts", import.meta.url),
    { type: "module", name: "env-whisper-install" },
  );
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      worker.removeEventListener("messageerror", onMessageError);
      worker.terminate();
    };
    const finish = (cause?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (cause) reject(cause);
      else resolve();
    };
    const onMessage = (event: MessageEvent<WorkerSignal>) => {
      const data = event.data;
      if (data.type === "progress") {
        const progress = Number(data.progress);
        if (Number.isFinite(progress)) onProgress?.(Math.max(0, Math.min(99, Math.round(progress))));
      } else if (data.type === "ready") {
        void writeInstallState().then(() => {
          onProgress?.(100);
          finish();
        }).catch((cause) => finish(cause instanceof Error ? cause : new Error("Could not store the Whisper install state.")));
      } else if (data.type === "error") {
        finish(new Error(data.message));
      }
    };
    const onError = (event: ErrorEvent) => finish(new Error(event.message || "The Whisper installation worker stopped unexpectedly."));
    const onMessageError = () => finish(new Error("The Whisper installation worker returned an unreadable response."));
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.addEventListener("messageerror", onMessageError);
    try { worker.postMessage({ type: "load" }); }
    catch (cause) { finish(cause instanceof Error ? cause : new Error("Could not start the Whisper installation worker.")); }
  });
}
