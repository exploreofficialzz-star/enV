/**
 * The physics material table: one row per material name a scene may put in `physics.material`.
 *
 * Mass and inertia are never typed in by hand. They come from a body's volume times its material's density, so a
 * described "heavy iron ball" behaves differently from a "foam ball" without any tuning.
 *
 * Where the numbers come from (checked 2026-11-25):
 *  - density: Wikipedia "Density", table of common materials (kg/m³ as printed: wood 700, oak 710, pine 373,
 *    concrete 2400, glass 2500, granite 2700, aluminium 2700, iron 7870, mild steel 7850, copper 8940, lead 11340,
 *    gold 19320, ice 916.7, polystyrene foam 75, plastics 1175, fresh water 1000 (998 at 20 °C)). Rubber, brick and
 *    the human body are not in that table; their rows are typical engineering values and are marked `checked: false`.
 *  - friction: Wikipedia "Friction", table of approximate coefficients, same-material dry pairs, using the kinetic
 *    value (wood on wood 0.32–0.48, steel on steel 0.42–0.62, glass on glass 0.4, rubber on concrete 0.6–0.85,
 *    ice on ice 0.02–0.09). One number per material is a simplification: real friction belongs to a PAIR of surfaces.
 *  - restitution: there is no authoritative single-material table (it depends on the pair, speed and shape; the
 *    same page only gives measured values for sports balls). These are typical values for a hard bounce, rounded,
 *    and every row is marked `restitutionChecked: false`.
 * The values are facts about the physical world, not a copied creative work; the compilation is this project's own.
 *
 * Pairs: friction combines as √(a·b), restitution as the larger of the two (the usual game-engine rules), so a rubber
 * ball bounces on a wooden floor.
 */
import { DEFAULT_PHYSICS_MATERIAL } from "./constants.ts";

export interface PhysicsMaterial {
  name: string;
  /** kg per cubic metre. */
  density: number;
  /** Coulomb friction coefficient (dimensionless). */
  friction: number;
  /** 0 (no bounce) to 1 (perfectly elastic). */
  restitution: number;
  /** Drag coefficient in fluid (water), roughly 0.5 for a smooth sphere and 1.05 for a cube. */
  drag: number;
  /** Where the density and friction came from. */
  source: string;
  /** True when the density was read from the cited table; false for typical values. */
  checked: boolean;
  /** Always false today: see the header. */
  restitutionChecked: boolean;
}

const WIKI_DENSITY = "Wikipedia: Density, table of common materials";
const WIKI_FRICTION = "Wikipedia: Friction, table of approximate coefficients";
const row = (name: string, density: number, friction: number, restitution: number, drag: number, source: string, checked = true): PhysicsMaterial => ({
  name,
  density,
  friction,
  restitution,
  drag,
  source,
  checked,
  restitutionChecked: false,
});

export const PHYSICS_MATERIALS: readonly PhysicsMaterial[] = [
  row("default", 1000, 0.5, 0.3, 0.8, "A neutral solid about as dense as water; used when a scene names no material.", false),
  row("wood", 700, 0.4, 0.45, 0.9, `${WIKI_DENSITY} (wood, seasoned, typical 700); ${WIKI_FRICTION} (wood on wood, kinetic 0.32–0.48)`),
  row("oak", 710, 0.4, 0.45, 0.9, `${WIKI_DENSITY} (oak 710); ${WIKI_FRICTION} (wood on wood)`),
  row("pine", 373, 0.4, 0.45, 0.9, `${WIKI_DENSITY} (pine 373); ${WIKI_FRICTION} (wood on wood)`),
  row("iron", 7870, 0.5, 0.3, 0.9, `${WIKI_DENSITY} (iron 7870); ${WIKI_FRICTION} (steel on steel, kinetic 0.42–0.62)`),
  row("steel", 7850, 0.5, 0.35, 0.9, `${WIKI_DENSITY} (mild steel 7850); ${WIKI_FRICTION} (steel on steel)`),
  row("aluminium", 2700, 0.9, 0.3, 0.9, `${WIKI_DENSITY} (aluminium 2700); ${WIKI_FRICTION} (aluminium on aluminium, a high value because clean aluminium galls)`),
  row("copper", 8940, 0.4, 0.3, 0.9, `${WIKI_DENSITY} (copper 8940); ${WIKI_FRICTION} (copper on steel, kinetic 0.36)`),
  row("lead", 11340, 0.5, 0.05, 0.9, `${WIKI_DENSITY} (lead 11340); friction typical, lead is soft and barely bounces`),
  row("gold", 19320, 0.4, 0.2, 0.9, `${WIKI_DENSITY} (gold 19320); friction typical`),
  row("stone", 2700, 0.6, 0.3, 1, `${WIKI_DENSITY} (granite 2700); friction typical`),
  row("concrete", 2400, 0.7, 0.2, 1, `${WIKI_DENSITY} (concrete 2400); ${WIKI_FRICTION} (rubber on concrete 0.6–0.85 sets a rough floor value)`),
  row("brick", 1900, 0.6, 0.2, 1, "Typical engineering value for fired clay brick (not in the cited density table); friction typical.", false),
  row("glass", 2500, 0.4, 0.6, 0.9, `${WIKI_DENSITY} (glass 2500); ${WIKI_FRICTION} (glass on glass, kinetic 0.4)`),
  row("ice", 917, 0.05, 0.2, 0.9, `${WIKI_DENSITY} (ice 916.7); ${WIKI_FRICTION} (ice on ice 0.02–0.09)`),
  row("rubber", 1100, 0.8, 0.8, 0.9, `Typical value for cured rubber (not in the cited density table); ${WIKI_FRICTION} (rubber on concrete, kinetic 0.6–0.85)`, false),
  row("plastic", 1175, 0.35, 0.5, 0.9, `${WIKI_DENSITY} (plastics 1175, approximate); friction typical`),
  row("foam", 75, 0.6, 0.1, 1, `${WIKI_DENSITY} (polystyrene foam 75, approximate); friction typical`),
  row("human", 985, 0.5, 0.1, 1, "Typical average density of a human body (slightly under water); not in the cited density table.", false),
];

const byName = new Map(PHYSICS_MATERIALS.map((m) => [m.name, m]));

/** The density of fresh water, kg/m³ (998 at 20 °C, 1000 at 4 °C: the cited table prints 1000). */
export const WATER_DENSITY = 1000;
/** Standard gravity, m/s². */
export const GRAVITY = 9.80665;

export const isKnownMaterial = (name: string): boolean => byName.has(name.toLowerCase());

/** The row for a name (any capitals), or the default row when the name is not in the table. */
export function getMaterial(name: string | undefined): PhysicsMaterial {
  return byName.get((name ?? DEFAULT_PHYSICS_MATERIAL).toLowerCase()) ?? byName.get(DEFAULT_PHYSICS_MATERIAL)!;
}

export const MATERIAL_NAMES: readonly string[] = PHYSICS_MATERIALS.map((m) => m.name);

/** What happens at a contact between two materials. */
export function combineMaterials(a: PhysicsMaterial, b: PhysicsMaterial): { friction: number; restitution: number } {
  return { friction: Math.sqrt(a.friction * b.friction), restitution: Math.max(a.restitution, b.restitution) };
}

/** Check the table's own rules (used by the tests, and cheap enough to call at start-up). */
export function checkMaterialTable(table: readonly PhysicsMaterial[] = PHYSICS_MATERIALS): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const m of table) {
    if (!/^[a-z][a-z0-9_-]*$/.test(m.name)) problems.push(`${m.name}: the name must be lower case`);
    if (seen.has(m.name)) problems.push(`${m.name}: listed twice`);
    seen.add(m.name);
    if (!(m.density > 0 && m.density < 30000)) problems.push(`${m.name}: density out of range`);
    if (!(m.friction >= 0 && m.friction <= 2)) problems.push(`${m.name}: friction out of range`);
    if (!(m.restitution >= 0 && m.restitution <= 1)) problems.push(`${m.name}: restitution out of range`);
    if (!(m.drag > 0 && m.drag < 3)) problems.push(`${m.name}: drag out of range`);
    if (m.source.trim().length < 10) problems.push(`${m.name}: every row needs a cited source`);
  }
  if (!seen.has(DEFAULT_PHYSICS_MATERIAL)) problems.push("the default material is missing");
  return problems;
}
