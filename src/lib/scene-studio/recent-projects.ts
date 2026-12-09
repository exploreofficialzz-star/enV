export interface RecentSceneProject {
  id: string;
  name: string;
  savedAt: number;
}
interface StoredSceneProject extends RecentSceneProject {
  bytes: ArrayBuffer;
}

const DATABASE = "env-scene-studio-local";
const STORE = "recent-projects";
const MAX_RECENT_PROJECTS = 5;
let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("This browser does not support local project storage."));
  if (databasePromise) return databasePromise;

  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The local project store could not be opened."));
    request.onblocked = () => reject(new Error("The local project store is busy in another tab."));
  });
  const opened = pending.catch((error: unknown) => {
    databasePromise = null;
    throw error;
  });
  databasePromise = opened;
  return opened;
}

function bytesToBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** Keep the latest five project bundles in this browser, separate from the downloaded ZIP. */
export async function rememberRecentProject(name: string, bytes: Uint8Array): Promise<RecentSceneProject> {
  const db = await openDatabase();
  const safeName = name.trim().slice(0, 120) || "Untitled scene";
  const id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const project: StoredSceneProject = { id, name: safeName, savedAt: Date.now(), bytes: bytesToBuffer(bytes) };

  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");
    const store = transaction.objectStore(STORE);
    store.put(project);
    const request = store.getAll();
    request.onsuccess = () => {
      const records = (request.result as StoredSceneProject[]).sort((a, b) => b.savedAt - a.savedAt);
      for (const old of records.slice(MAX_RECENT_PROJECTS)) store.delete(old.id);
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("The project could not be saved in this browser."));
    transaction.onabort = () => reject(transaction.error ?? new Error("The local project save was cancelled."));
  });
  return { id: project.id, name: project.name, savedAt: project.savedAt };
}

export async function listRecentProjects(): Promise<RecentSceneProject[]> {
  const db = await openDatabase();
  const records = await new Promise<StoredSceneProject[]>((resolve, reject) => {
    const transaction = db.transaction(STORE, "readonly");
    const request = transaction.objectStore(STORE).getAll();
    request.onsuccess = () => resolve(request.result as StoredSceneProject[]);
    request.onerror = () => reject(request.error ?? new Error("Recent projects could not be read."));
  });
  return records
    .sort((a, b) => b.savedAt - a.savedAt)
    .slice(0, MAX_RECENT_PROJECTS)
    .map(({ id, name, savedAt }) => ({ id, name, savedAt }));
}

export async function loadRecentProject(id: string): Promise<{ name: string; bytes: Uint8Array } | null> {
  const db = await openDatabase();
  const project = await new Promise<StoredSceneProject | undefined>((resolve, reject) => {
    const transaction = db.transaction(STORE, "readonly");
    const request = transaction.objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result as StoredSceneProject | undefined);
    request.onerror = () => reject(request.error ?? new Error("The saved project could not be opened."));
  });
  return project ? { name: project.name, bytes: new Uint8Array(project.bytes) } : null;
}

export async function forgetRecentProject(id: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("The saved project could not be removed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Removing the saved project was cancelled."));
  });
}
