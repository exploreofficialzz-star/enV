/**
 * Reads a scene's `physics` fields and decides what the simulation will contain, in plain words: which objects are
 * bodies, which water objects act as fluid, and what could not be honoured (with a ready-to-paste fix for each).
 * The baker (physics-bake.ts) and the scene checker (registry.ts) both use this, so what the checker promises is
 * exactly what the baker does.
 */
import { DEFAULT_PHYSICS_MATERIAL } from "./constants.ts";
import { isKnownMaterial } from "./physics-materials.ts";
import { PHYSICS_TYPES, physicsShapeFor } from "./physics-shapes.ts";
import type { PhysicsBodyKind, PhysicsShape } from "./physics-shapes.ts";
import { sha256Hex } from "./sha256.ts";
import type { Scene, SceneIssue, Vec3 } from "./types.ts";

/** Bumped whenever the solver changes what a given scene bakes to, so older baked files are known to be out of date. */
export const SOLVER_VERSION = 1;

export interface PlannedBody {
  /** Index into `scene.objects`. */
  index: number;
  id: string;
  kind: PhysicsBodyKind;
  shape: PhysicsShape;
  material: string;
  velocity: Vec3;
}

export interface PlannedFluid {
  index: number;
  id: string;
}

export interface PhysicsPlan {
  bodies: PlannedBody[];
  fluids: PlannedFluid[];
  issues: SceneIssue[];
}

const MOVED_PROPERTIES = new Set(["position", "rotation", "quaternion", "scale"]);

export function planPhysics(scene: Pick<Scene, "objects" | "animations">): PhysicsPlan {
  const issues: SceneIssue[] = [];
  const warn = (code: string, index: number, message: string, fix: string) => issues.push({ severity: "warning", code, path: `$.objects[${index}].physics`, message, fix });
  const bodies: PlannedBody[] = [];
  const fluids: PlannedFluid[] = [];

  const movedBy = new Map<string, string[]>();
  for (const track of scene.animations) {
    if (!MOVED_PROPERTIES.has(track.property)) continue;
    movedBy.set(track.target, [...(movedBy.get(track.target) ?? []), track.property]);
  }

  scene.objects.forEach((o, index) => {
    if (o.type === "water") fluids.push({ index, id: o.id });
    if (!o.physics) return;
    const physics = o.physics;
    if (o.type === "water") {
      warn("physics-unsupported", index, `"${o.id}" is water, which already acts as water for the things that float in it; its "physics" field was ignored.`, `Remove "physics" from "${o.id}".`);
      return;
    }
    if (o.parent !== undefined) {
      warn("physics-with-parent", index, `"${o.id}" has a parent, and physics cannot move a child object by itself, so "${o.id}" is not simulated.`, `Remove "parent" from "${o.id}" (give it a world position), or remove its "physics".`);
      return;
    }
    const result = physicsShapeFor(o, physics.body);
    if (!result.ok) {
      warn("physics-unsupported", index, `"${o.id}" ${result.reason}, so it is not simulated.`, `Use one of these types for physics objects: ${PHYSICS_TYPES.join(", ")}.`);
      return;
    }
    if (result.approximation) warn("physics-approximated", index, `${result.approximation} ("${o.id}")`, `If the exact shape matters, build "${o.id}" from a box or a sphere.`);
    if (!isKnownMaterial(physics.material)) {
      warn("physics-unknown-material", index, `"${physics.material}" is not a known material, so "${DEFAULT_PHYSICS_MATERIAL}" is used for "${o.id}".`, `Use a material from the list in the instructions (for example wood, iron, rubber, ice, concrete, foam).`);
    }
    const moved = movedBy.get(o.id);
    if (moved && physics.body === "dynamic") {
      warn("physics-animation-conflict", index, `"${o.id}" is a falling body but also has ${[...new Set(moved)].join("/")} animation; the simulation decides where it goes, so that animation is ignored.`, `Remove the animation from "${o.id}", or set its physics body to "kinematic" if you want to move it yourself.`);
    } else if (moved && physics.body === "static") {
      warn("physics-animation-conflict", index, `"${o.id}" is a static body but has ${[...new Set(moved)].join("/")} animation; a static body is treated as fixed where it starts.`, `Set the physics body of "${o.id}" to "kinematic" so it can move and push things.`);
    }
    bodies.push({ index, id: o.id, kind: physics.body, shape: result, material: physics.material, velocity: physics.velocity });
  });

  const dynamic = bodies.filter((b) => b.kind === "dynamic");
  if (dynamic.length > 0 && !bodies.some((b) => b.kind !== "dynamic")) {
    const first = dynamic[0];
    warn("physics-no-ground", first.index, `Nothing in the scene is solid ground (no static or kinematic physics body), so everything with physics will fall forever.`, `Give the floor "physics": { "body": "static" } (a plane, box or road works).`);
  }
  return { bodies, fluids: dynamic.length > 0 ? fluids : [], issues };
}

// ---- stale-file detection -----------------------------------------------------------------------------------------------------

/**
 * A fingerprint of everything that decides what the simulation produces. It is stored inside the baked file, so a
 * saved and reopened project can tell whether the file still matches the scene.
 */
export function physicsInputHash(scene: Scene): string {
  const plan = planPhysics(scene);
  const involved = new Set([...plan.bodies.map((b) => b.id), ...plan.fluids.map((f) => f.id)]);
  const numbers = (v: readonly number[] | undefined) => (v ? [...v] : null);
  const objects = plan.bodies.map((b) => {
    const o = scene.objects[b.index];
    return [o.id, o.type, numbers(o.size), numbers(o.scale), Object.entries(o.params).sort(([a], [c]) => (a < c ? -1 : 1)), numbers(o.position), numbers(o.rotation), o.rotationOrder, numbers(o.quaternion), b.kind, b.material, numbers(b.velocity)];
  });
  const water = plan.fluids.map((f) => {
    const o = scene.objects[f.index];
    return [o.id, numbers(o.size), numbers(o.scale), numbers(o.position), Object.entries(o.params).sort(([a], [c]) => (a < c ? -1 : 1))];
  });
  const tracks = scene.animations.filter((t) => involved.has(t.target)).map((t) => [t.target, t.property, t.easing, t.loop, t.keyframes.map((k) => [k.time, k.value, k.easing ?? null])]);
  const text = JSON.stringify([SOLVER_VERSION, scene.settings.fps, scene.settings.duration, objects, water, tracks]);
  return sha256Hex(new TextEncoder().encode(text));
}
