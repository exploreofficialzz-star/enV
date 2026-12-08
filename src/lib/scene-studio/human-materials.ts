/** Only unambiguous material-name tokens are eligible for automatic human recolouring. */
export type HumanMaterialRole = "skin" | "hair" | "shirt" | "pants";
export interface HumanMaterialAppearance {
  skin?: string;
  hairColor?: string;
  shirt?: string;
  pants?: string;
}
export function humanMaterialRole(name: string): HumanMaterialRole | undefined {
  const words = new Set(name.normalize("NFKC").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const matches: HumanMaterialRole[] = [];
  if (["skin", "flesh", "face"].some((word) => words.has(word))) matches.push("skin");
  if (words.has("hair")) matches.push("hair");
  if (["shirt", "top", "jacket", "coat", "sweater", "hoodie", "blouse", "dress", "uniform"].some((word) => words.has(word))) matches.push("shirt");
  if (["pants", "trousers", "jeans", "shorts", "leggings", "skirt"].some((word) => words.has(word))) matches.push("pants");
  return matches.length === 1 ? matches[0] : undefined;
}
export function humanMaterialColour(name: string, appearance: HumanMaterialAppearance): { role: HumanMaterialRole; colour: string } | undefined {
  const role = humanMaterialRole(name);
  if (!role) return undefined;
  const colour = role === "hair" ? appearance.hairColor : appearance[role];
  return typeof colour === "string" && /^#[0-9a-f]{6}$/i.test(colour) ? { role, colour } : undefined;
}
