/**
 * Applies a scene's look (cartoon, pencil, ink, flat, line; look-plan.ts) to the Babylon.js picture:
 *  - flat and line looks: materials stop reacting to light (flat) or take the paper colour (line);
 *  - outlines around each solid object (Babylon's outline renderer) and inner-edge lines where surfaces meet at a sharp
 *    angle (Babylon's edges renderer), each sized every frame so they are `lineWeight` pixels thick on screen;
 *  - one picture-wide pass at the very end (look-shader.ts): light bands, graphite or ink tone, hatching, paper and wobble.
 *
 * Everything it decides comes from pure, tested code (look-plan.ts, look-shader.ts); this file only hands those numbers to
 * Babylon, so it needs a browser with WebGL and is NOT run by the Node tests. Things that can only be judged on a device
 * (how thick the edge lines look at each quality, how the outline closes at a box's corners) are named in
 * docs/scene-studio/README.md under "Looks: what to check on a device".
 */
import * as B from "babylonjs";
import type { BuiltObject } from "./babylon-builders.ts";
import type { FrameState } from "./frame-state.ts";
import { edgesWidthFor, outlineWorldWidth } from "./look-plan.ts";
import type { LookPlan } from "./look-plan.ts";
import { LOOK_FRAGMENT_SHADER, LOOK_SHADER_NAME, LOOK_SHADER_UNIFORMS, lookNeedsPost, lookUniforms } from "./look-shader.ts";
import type { LookUniforms } from "./look-shader.ts";

const color3 = (hex: string): B.Color3 => B.Color3.FromHexString(/^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#808080");

/** The object types that are solid things (they get lines); sheets, text, water, particles and groups do not. */
export const SOLID_TYPES: ReadonlySet<string> = new Set([
  "box", "sphere", "cylinder", "cone", "capsule", "torus", "tree", "bush", "rock", "house", "car", "crate", "pipe", "streetlamp", "character", "asset",
]);

export interface LookEffectsOptions {
  scene: B.Scene;
  camera: B.Camera;
  engine: B.Engine;
  plan: LookPlan;
  /** Pixel size of the picture being drawn. */
  frame: { width: number; height: number };
  /** Something is drawn behind the 3D picture, so nothing is painted over it. */
  seeThrough: boolean;
  sceneSeed: number;
  fps: number;
}

interface Lined {
  mesh: B.AbstractMesh;
  silhouette: boolean;
  creases: boolean;
}

export class LookEffects {
  /** Plain-words notes for the person. */
  readonly notes: string[] = [];

  private readonly o: LookEffectsOptions;
  private readonly lined: Lined[] = [];
  private readonly scratch = new B.Vector3();
  private uniforms: LookUniforms;
  private post: B.PostProcess | null = null;

  constructor(options: LookEffectsOptions) {
    this.o = options;
    this.notes.push(...options.plan.notes);
    this.uniforms = lookUniforms(options.plan, options.frame, 0, options.sceneSeed, options.seeThrough);
  }

  /** Gives one built solid object the look: its materials and its lines. Call once, after it is built. */
  applyToSolid(built: BuiltObject): void {
    const { plan } = this.o;
    const meshes = built.ownMeshes.filter((m) => m.getTotalVertices() > 0);
    if (plan.shading === "flat" || plan.shading === "none") {
      for (const m of meshes) this.unlit(m.material, plan.shading === "none" ? plan.background : undefined);
      // colour animation must not bring the colours back when only the lines should show
      if (plan.shading === "none") built.tint = () => undefined;
    }
    const lineColour = color3(plan.lines.colour);
    for (const mesh of meshes) {
      if (!plan.lines.silhouette && !plan.lines.creases) continue;
      if (plan.lines.silhouette) {
        mesh.renderOutline = true;
        mesh.outlineColor = lineColour;
        mesh.outlineWidth = 0.01; // set properly for the camera every frame (update)
      }
      if (plan.lines.creases) {
        mesh.enableEdgesRendering(plan.lines.creaseCosine);
        mesh.edgesColor = new B.Color4(lineColour.r, lineColour.g, lineColour.b, 1);
        mesh.edgesWidth = 1;
      }
      this.lined.push({ mesh, silhouette: plan.lines.silhouette, creases: plan.lines.creases });
    }
  }

  /** Materials that ignore light. `paper` (a #rrggbb colour) makes them the colour of the paper, so only the lines show. */
  private unlit(material: B.Nullable<B.Material>, paper: string | undefined): void {
    if (!material) return;
    if (material instanceof B.MultiMaterial) {
      for (const sub of material.subMaterials) this.unlit(sub, paper);
      return;
    }
    if (material instanceof B.PBRMaterial) {
      material.unlit = true;
      if (paper !== undefined) {
        material.albedoColor = color3(paper);
        material.albedoTexture = null;
        material.emissiveColor = B.Color3.Black();
      }
    } else if (material instanceof B.StandardMaterial) {
      material.disableLighting = true;
      if (paper !== undefined) {
        material.diffuseTexture = null;
        material.diffuseColor = B.Color3.Black();
        material.emissiveColor = color3(paper);
      }
    }
  }

  /**
   * Adds the picture-wide pass. Call after the render pipeline exists, so this pass is the last one.
   * Returns false when the pass was needed but could not be set up (the caller then keeps the engine's own background).
   */
  attachPost(): boolean {
    const { plan, seeThrough } = this.o;
    if (!lookNeedsPost(plan, seeThrough) || this.post) return true;
    try {
      B.Effect.ShadersStore[`${LOOK_SHADER_NAME}FragmentShader`] = LOOK_FRAGMENT_SHADER;
      const post = new B.PostProcess(LOOK_SHADER_NAME, LOOK_SHADER_NAME, [...LOOK_SHADER_UNIFORMS], null, 1.0, this.o.camera, B.Texture.BILINEAR_SAMPLINGMODE, this.o.engine, false);
      post.onApply = (effect) => {
        const u = this.uniforms;
        effect.setFloat2("screenSize", u.screenSize[0], u.screenSize[1]);
        effect.setFloat("bands", u.bands);
        effect.setFloat("tone", u.tone);
        effect.setFloat3("paperColour", u.paperColour[0], u.paperColour[1], u.paperColour[2]);
        effect.setFloat("paperOn", u.paperOn);
        effect.setFloat("grain", u.grain);
        effect.setFloat("hatch", u.hatch);
        effect.setFloat4("hatchParams", u.hatchParams[0], u.hatchParams[1], u.hatchParams[2], u.hatchParams[3]);
        effect.setFloat3("lineColour", u.lineColour[0], u.lineColour[1], u.lineColour[2]);
        effect.setFloat2("wobble", u.wobble[0], u.wobble[1]);
        effect.setFloat2("phase", u.phase[0], u.phase[1]);
        effect.setFloat("seeThrough", u.seeThrough);
      };
      this.post = post;
      return true;
    } catch {
      this.notes.push(`The ${plan.preset} look's shading and paper could not be set up on this device, so only the lines are drawn.`);
      return false;
    }
  }

  /** Sets everything that changes with the frame: the line thicknesses and the numbers of the picture-wide pass. */
  update(state: FrameState): void {
    const { plan, frame, sceneSeed, seeThrough, fps } = this.o;
    const frameNumber = Math.round(state.time * fps);
    this.uniforms = lookUniforms(plan, frame, frameNumber, sceneSeed, seeThrough);
    if (this.lined.length === 0) return;

    const cam = state.camera;
    const forward = new B.Vector3(cam.lookAt[0] - cam.position[0], cam.lookAt[1] - cam.position[1], cam.lookAt[2] - cam.position[2]);
    const focusDistance = Math.max(forward.length(), 0.01);
    forward.scaleInPlace(1 / focusDistance);
    const orthographic = cam.type === "orthographic";
    const eye = new B.Vector3(cam.position[0], cam.position[1], cam.position[2]);

    for (const { mesh, silhouette, creases } of this.lined) {
      mesh.computeWorldMatrix(true);
      const depth = Math.max(0.01, B.Vector3.Dot(mesh.getAbsolutePosition().subtract(eye), forward));
      if (silhouette) {
        const world = outlineWorldWidth({
          widthPx: plan.lines.widthPx,
          frameHeightPx: frame.height,
          fovDegrees: cam.fov,
          distance: depth,
          focusDistance,
          taper: plan.lines.taper,
          orthoHeight: orthographic ? cam.orthoHeight : undefined,
        });
        // the outline grows along the mesh's own normals, so its width is in the mesh's own units
        mesh.getWorldMatrix().decompose(this.scratch);
        const scale = (Math.abs(this.scratch.x) + Math.abs(this.scratch.y) + Math.abs(this.scratch.z)) / 3;
        mesh.outlineWidth = world / Math.max(scale, 1e-6);
      }
      if (creases) {
        mesh.edgesWidth = edgesWidthFor({ widthPx: plan.lines.widthPx, frameHeightPx: frame.height, depth, focusDistance, taper: plan.lines.taper, orthographic });
        if (mesh.edgesColor) mesh.edgesColor.a = mesh.visibility; // lines fade with the object
      }
    }
  }

  dispose(): void {
    this.post?.dispose(this.o.camera);
    this.post = null;
    this.lined.length = 0;
  }
}
