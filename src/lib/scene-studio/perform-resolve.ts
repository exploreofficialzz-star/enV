/**
 * 3D: which video each character with a `perform` copies. The scene may name it by media id ("v1"), by order ("video 1") or by file
 * name; here it becomes the name of a file the person really added, and the scene lasts as long as the movements. Pure.
 */
import { LIMITS } from "./constants.ts";
import { bindDeclaredMedia } from "./media-bind.ts";
import { guessMediaKind, resolveMediaRef } from "./media-refs.ts";
import { PERFORM_MAX_SECONDS } from "./perform-plan.ts";
import { effectiveMedia } from "./sequence-plan.ts";
import type { MediaInfoMap } from "./media-types.ts";
import type { Scene, SceneIssue } from "./types.ts";

export function withPerformance(scene: Scene, files: Iterable<string>, info?: MediaInfoMap): { scene: Scene; issues: SceneIssue[] } {
  if (!scene.objects.some((o) => o.perform)) return { scene, issues: [] };
  const names = [...files];
  const bound = bindDeclaredMedia(scene.media, names, info);
  const issues: SceneIssue[] = [...bound.issues];
  const media = effectiveMedia(bound.media, names, info);
  const have = new Set(names);
  let longest = 0;
  const objects = scene.objects.map((o, i) => {
    if (!o.perform) return o;
    const path = `$.objects[${i}].perform.from`;
    const found = resolveMediaRef(o.perform.from, media);
    let file = found.ok ? found.media.file : o.perform.from;
    const isVideo = (f: string) => (info?.get(f)?.kind ?? guessMediaKind(f, info?.get(f)?.duration)) === "video";
    if (!have.has(file) || !isVideo(file)) {
      const videos = names.filter(isVideo);
      // one video added and another name written: there is only one it can mean
      if (videos.length === 1) {
        issues.push({ severity: "warning", code: "perform-rebound", path, message: `"${o.perform.from}" is not one of your videos, so "${videos[0]}" is copied instead.`, fix: `Write the video's exact file name to choose a different one.` });
        file = videos[0]!;
      } else {
        issues.push({ severity: "warning", code: "perform-missing", path, message: videos.length === 0 ? `"${o.id}" is to copy "${o.perform.from}", but no video has been added, so it keeps its own movement.` : `"${o.perform.from}" is not one of your videos, so "${o.id}" keeps its own movement.`, fix: videos.length === 0 ? `Add a video of one person.` : `Set "from" to one of: ${videos.slice(0, 4).join(", ")}.` });
        const { perform: _left, ...rest } = o;
        return rest;
      }
    }
    const length = info?.get(file)?.duration;
    const wanted = o.perform.seconds ?? (length !== undefined && Number.isFinite(length) ? Math.max(0, length - o.perform.start) : 0);
    if (wanted > 0 && o.clipSpeed > 0) longest = Math.max(longest, Math.min(PERFORM_MAX_SECONDS, wanted) / o.clipSpeed);
    return { ...o, perform: { ...o.perform, from: file } };
  });
  const duration = Math.min(LIMITS.maxDurationSeconds, Math.max(scene.settings.duration, Math.ceil(longest * 10) / 10));
  return { scene: { ...scene, ...(bound.media === scene.media ? {} : { media: bound.media }), objects, settings: { ...scene.settings, duration } }, issues };
}
