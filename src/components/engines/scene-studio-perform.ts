/**
 * Browser-only half of 3D: reads the movements of the person in a video with an on-device pose detector (pose-model.ts), and keeps the
 * video's sound. The maths that turns the readings into a character's movements is in lib/scene-studio/perform-plan.ts.
 *
 * The video is read before the 3D models load, one moment after another (never faster than the detector), and the detector is closed
 * before the video is drawn, so a small phone never holds both.
 */
import { withTimeout } from "@/lib/scene-studio/bounded-wait";
import { buildTrack, fitTravel, performanceOf, sampleSchedule, travelRoom } from "@/lib/scene-studio/perform-plan";
import type { Performance, PoseReading } from "@/lib/scene-studio/perform-plan";
import { POSE_BASE, POSE_SCRIPT_INTEGRITY } from "@/lib/scene-studio/pose-model";
import type { Scene, SceneObject } from "@/lib/scene-studio/types";
import { addMixSource } from "@/lib/scene-studio/voice";

/** The longer side of the picture the detector is given. */
const LONG_SIDE = 640;
const SCRIPT_TIMEOUT_MS = 30_000;
/** The detector is about 15 MB; a phone on a slow connection needs a while the first time. */
const LOAD_TIMEOUT_MS = 180_000;
const READ_TIMEOUT_MS = 45_000;
const SEEK_TIMEOUT_MS = 10_000;
const MAX_SOUND_FILE_BYTES = 150 * 1024 * 1024;

interface PoseResults {
  poseWorldLandmarks?: PoseReading["world"];
  poseLandmarks?: PoseReading["image"];
}
interface PoseDetector {
  setOptions(options: Record<string, unknown>): void;
  onResults(listener: (results: PoseResults) => void): void;
  initialize(): Promise<void>;
  send(input: { image: HTMLCanvasElement }): Promise<void>;
  reset(): void;
  close(): Promise<void>;
}
type PoseConstructor = new (config: { locateFile(file: string): string }) => PoseDetector;

const poseGlobal = (): PoseConstructor | undefined => (globalThis as unknown as { Pose?: PoseConstructor }).Pose;

function loadScript(url: string, integrity: string): Promise<void> {
  if (poseGlobal()) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error("the pose detector could not be downloaded: check the connection"));
    };
    const timer = setTimeout(fail, SCRIPT_TIMEOUT_MS);
    script.src = url;
    script.crossOrigin = "anonymous";
    script.integrity = integrity;
    script.onerror = fail;
    script.onload = () => {
      clearTimeout(timer);
      if (poseGlobal()) resolve();
      else reject(new Error("the pose detector did not start on this browser"));
    };
    document.head.appendChild(script);
  });
}

async function openDetector(base: string, lowMemory: boolean): Promise<{ read(picture: HTMLCanvasElement): Promise<PoseReading | null>; reset(): void; close(): void }> {
  await loadScript(base + "pose.js", POSE_SCRIPT_INTEGRITY);
  const Pose = poseGlobal()!;
  const pose = new Pose({ locateFile: (file) => base + file });
  const close = () => {
    void pose.close().catch(() => {});
  };
  try {
    pose.setOptions({ modelComplexity: lowMemory ? 0 : 1, smoothLandmarks: false, enableSegmentation: false, selfieMode: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    let latest: PoseResults | null = null;
    pose.onResults((results) => {
      latest = results;
    });
    await withTimeout(pose.initialize(), LOAD_TIMEOUT_MS, "the pose detector took too long to load: check the connection");
    return {
      async read(picture) {
        latest = null;
        await withTimeout(pose.send({ image: picture }), READ_TIMEOUT_MS, "the pose detector stopped answering on this device");
        const results = latest as PoseResults | null;
        const world = results?.poseWorldLandmarks;
        const image = results?.poseLandmarks;
        // copied: the detector may reuse its lists
        return world && image ? { world: world.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility })), image: image.map((p) => ({ x: p.x, y: p.y })) } : null;
      },
      reset: () => pose.reset(),
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}

/** Waits for one event of a video element, or `ms`, whichever comes first. */
function once(element: HTMLVideoElement, type: string, ms: number, start: () => void): Promise<void> {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      element.removeEventListener(type, done);
      element.removeEventListener("error", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    element.addEventListener(type, done);
    element.addEventListener("error", done);
    start();
  });
}

interface VideoReadings {
  readings: (PoseReading | null)[];
  rate: number;
  size: { width: number; height: number };
}

async function readVideo(
  blob: Blob,
  from: number,
  seconds: number,
  lowMemory: boolean,
  detector: Awaited<ReturnType<typeof openDetector>>,
  signal: AbortSignal | undefined,
  progress: (done: number, total: number) => void,
): Promise<VideoReadings> {
  const element = document.createElement("video");
  element.muted = true;
  element.playsInline = true;
  element.preload = "auto";
  const url = URL.createObjectURL(blob);
  try {
    await once(element, "loadeddata", 8000, () => {
      element.src = url;
    });
    if (!(element.videoWidth > 0)) throw new Error("this browser cannot open the video");
    // a recording made in a browser may not say how long it is until it is asked for its end
    if (!Number.isFinite(element.duration)) {
      await once(element, "durationchange", SEEK_TIMEOUT_MS, () => {
        element.currentTime = 1e9;
      });
    }
    const length = Number.isFinite(element.duration) ? element.duration : from + seconds;
    const schedule = sampleSchedule(Math.min(seconds, Math.max(0, length - from)), lowMemory);
    if (schedule.seconds <= 0) throw new Error("the video is over before the second the movements should start at");
    const scale = Math.min(1, LONG_SIDE / Math.max(element.videoWidth, element.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(element.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(element.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("this browser cannot draw pictures on a canvas");
    const readings: (PoseReading | null)[] = [];
    detector.reset();
    for (let i = 0; i < schedule.count; i++) {
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      const wanted = Math.max(0, Math.min(from + i / schedule.rate, length - 0.02));
      await once(element, "seeked", SEEK_TIMEOUT_MS, () => {
        element.currentTime = wanted;
      });
      ctx.drawImage(element, 0, 0, canvas.width, canvas.height);
      readings.push(await detector.read(canvas));
      progress(i + 1, schedule.count);
    }
    return { readings, rate: schedule.rate, size: { width: canvas.width, height: canvas.height } };
  } finally {
    element.removeAttribute("src");
    element.load();
    URL.revokeObjectURL(url);
  }
}

export interface PreparePerformancesOptions {
  scene: Scene;
  blobs: { get(name: string): Blob | undefined };
  lowMemory?: boolean;
  signal?: AbortSignal;
  onProgress?(label: string, count?: string): void;
}

/** How many seconds of its video a character copies: what was asked for, and no more than the scene shows. */
const secondsFor = (scene: Scene, o: SceneObject): number => Math.min(o.perform!.seconds ?? Infinity, scene.settings.duration * (o.clipSpeed > 0 ? o.clipSpeed : 1));

/**
 * The movements for every character with a `perform`. A video that cannot be read leaves its character moving as it would without one,
 * with a note saying why: the video is still made.
 */
export async function preparePerformances(options: PreparePerformancesOptions): Promise<{ performances: Map<string, Performance>; notes: string[] }> {
  const { scene, blobs, signal, onProgress } = options;
  const lowMemory = options.lowMemory === true;
  const performances = new Map<string, Performance>();
  const notes: string[] = [];
  const characters = scene.objects.filter((o) => o.perform);
  if (characters.length === 0) return { performances, notes };
  const read = new Map<string, VideoReadings | string>();
  let detector: Awaited<ReturnType<typeof openDetector>> | null = null;
  try {
    for (const o of characters) {
      const { from, start, mirror, travel } = o.perform!;
      const seconds = secondsFor(scene, o);
      const key = JSON.stringify([from, start, seconds]);
      let video = read.get(key);
      if (video === undefined) {
        const blob = blobs.get(from);
        if (!blob) video = `"${from}" was not added`;
        else {
          try {
            if (!detector) {
              onProgress?.("Loading the pose detector…");
              detector = await openDetector(POSE_BASE, lowMemory);
            }
            onProgress?.("Reading the movements…");
            video = await readVideo(blob, start, seconds, lowMemory, detector, signal, (done, total) => onProgress?.("Reading the movements…", `${done} of ${total}`));
          } catch (error) {
            if (signal?.aborted) throw error;
            video = error instanceof Error ? error.message : String(error);
            // a detector that failed once is not asked again for this build
            detector?.close();
            detector = null;
          }
        }
        read.set(key, video);
      }
      if (typeof video === "string") {
        notes.push(`The movements in your video could not be copied to "${o.id}" (${video}), so it makes its own movement.`);
        continue;
      }
      const track = buildTrack(video.readings, video.size, video.rate, { mirror, travel });
      if (!track) {
        notes.push(`Nobody could be found in "${from}", so "${o.id}" makes its own movement. It works with one person, well lit, with their head in the picture.`);
        continue;
      }
      const found = video.readings.filter(Boolean).length / video.readings.length;
      if (found < 0.6) notes.push(`A person could be seen in only ${Math.round(found * 100)}% of "${from}"; in between, "${o.id}" moves smoothly from one seen pose to the next.`);
      if (legsUnseen(video.readings)) notes.push(`The legs are mostly not in the picture in "${from}", so "${o.id}" stands on still legs. Film from head to feet to copy them too.`);
      const room = travelRoom(scene, o, track.legLength);
      performances.set(o.id, performanceOf(room === null ? track : fitTravel(track, room), o.clipSpeed));
    }
  } finally {
    detector?.close();
  }
  return { performances, notes };
}

const legsUnseen = (readings: readonly (PoseReading | null)[]): boolean => {
  const found = readings.filter((r): r is PoseReading => r !== null);
  return found.filter((r) => Math.max(r.world[25]?.visibility ?? 0, r.world[26]?.visibility ?? 0) < 0.5).length > found.length / 2;
};

/** Adds the sound of the copied videos to the mix (once each, however many characters copy one). */
export async function mixPerformanceAudio(out: Float32Array, rate: number, scene: Scene, blobs: { get(name: string): Blob | undefined }, notes: string[], signal?: AbortSignal): Promise<void> {
  const done = new Set<string>();
  for (const o of scene.objects) {
    const perform = o.perform;
    if (!perform?.sound || signal?.aborted) continue;
    const key = JSON.stringify([perform.from, perform.start]);
    if (done.has(key)) continue;
    done.add(key);
    if (o.clipSpeed !== 1) {
      notes.push(`"${o.id}" moves at a different speed from "${perform.from}", so the video's sound is left out.`);
      continue;
    }
    const blob = blobs.get(perform.from);
    if (!blob) continue; // the character's note says the video was not added
    const samples = blob.size > MAX_SOUND_FILE_BYTES ? null : await decodeSound(blob, rate);
    if (!samples) {
      notes.push(`"${perform.from}" has no sound this browser can read, so the 3D video is made without it.`);
      continue;
    }
    const first = Math.min(samples.length, Math.round(perform.start * rate));
    const last = Math.min(samples.length, first + Math.round(secondsFor(scene, o) * rate));
    addMixSource(out, rate, { samples: samples.subarray(first, last), sampleRate: rate, start: 0, volume: 1, loop: false });
  }
}

async function decodeSound(blob: Blob, rate: number): Promise<Float32Array | null> {
  try {
    const context = new OfflineAudioContext(1, 1, rate);
    const buffer = await withTimeout(context.decodeAudioData(await blob.arrayBuffer()), 120_000, "This browser did not finish reading the sound.");
    const mono = new Float32Array(buffer.length);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const channel = buffer.getChannelData(c);
      for (let i = 0; i < mono.length; i++) mono[i] += channel[i]! / buffer.numberOfChannels;
    }
    return mono;
  } catch {
    return null;
  }
}
