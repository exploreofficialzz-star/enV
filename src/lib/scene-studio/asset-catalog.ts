import assetLibraryIndex from "../../../apps/shared/scene-studio/asset-library-index.json" with { type: "json" };

interface RawAsset {
  id: string; group: string; kind: string; words: string[]; pack: string;
  bytes?: number; triangles?: string; rigged?: string | boolean; clips?: string[]; style?: string; tags?: string[];
}
interface RawIndex { generatedOn: string; lookup: RawAsset[] }
export type SceneStudioAssetEntry = Readonly<RawAsset>;
const index = assetLibraryIndex as RawIndex;
export const SCENE_STUDIO_ASSETS: readonly SceneStudioAssetEntry[] = index.lookup.filter((a) => a.kind === "model");
export const SCENE_STUDIO_ASSET_COUNT = SCENE_STUDIO_ASSETS.length;
export const SCENE_STUDIO_ASSET_CATALOG_VERSION = index.generatedOn;
export const SCENE_STUDIO_ASSET_COMMIT = "97baabbd00e3fb4786e49fff86c28345b2f05f26";
const byId = new Map(SCENE_STUDIO_ASSETS.map((asset) => [asset.id, asset]));
const STOP = new Set(["a","an","and","are","as","at","by","create","for","from","generate","in","into","make","me","of","on","or","scene","show","the","then","through","to","video","with"]);
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  boy:["human","people"], child:["human","people"], children:["human","people"], dog:["pug","animal","animals"],
  girl:["human","people"], forest:["nature","tree","bush"], human:["people"], man:["human","people"],
  park:["nature","tree","bush"], person:["human","people"], people:["human"], tree:["birchtree","pinetree"],
  trees:["birchtree","pinetree"], woman:["human","people"],
};
const FEATURED = [
  "library/people_human_01","library/people_human_02","library/nature_batch2_0001_birchtree_1",
  "library/nature_batch2_0078_pinetree_1","library/nature_batch2_0391_cow","library/nature_batch2_0392_horse",
  "library/nature_batch2_0395_pug","library/nature_batch2_0396_sheep","library/nature_batch2_0098_rock_1",
  "library/nature_batch2_0028_bush_1","library/nature_batch3_0268_crate_wooden","library/nature_batch3_0500_balcony_cross_corner",
];
const tokenize = (s: string) => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1 && !STOP.has(t));

export function searchSceneStudioAssets(query: string, limit = 16): SceneStudioAssetEntry[] {
  const max = Math.max(1, Math.min(48, Math.floor(limit)));
  const words = tokenize(query);
  if (!words.length) {
    const first = FEATURED.map((id) => byId.get(id)).filter((a): a is SceneStudioAssetEntry => !!a);
    const seen = new Set(first.map((a) => a.id));
    return [...first, ...SCENE_STUDIO_ASSETS.filter((a) => !seen.has(a.id))].slice(0, max);
  }
  const expanded = words.flatMap((w) => [w, ...(ALIASES[w] ?? [])]);
  return SCENE_STUDIO_ASSETS.map((asset) => {
    const hay = [asset.id.replace(/^library\//, "").replace(/_/g, " "), ...asset.words, ...(asset.tags ?? []), asset.group, asset.pack.replace(/[_-]/g, " ")].join(" ").toLowerCase();
    let score = 0;
    for (const w of expanded) if (hay.includes(w)) score += words.includes(w) ? 12 : 4;
    if (words.some((w) => asset.words.includes(w))) score += 3;
    return { asset, score };
  }).filter((v) => v.score > 0).sort((a,b) => b.score-a.score || a.asset.id.localeCompare(b.asset.id)).slice(0,max).map((v) => v.asset);
}

export function getSceneStudioAsset(id: string): SceneStudioAssetEntry | undefined { return byId.get(id); }

export function sceneStudioAssetLabel(asset: SceneStudioAssetEntry): string {
  const raw = asset.id.replace(/^library\//, "").replace(/^nature_batch\d+_\d+_/, "").replace(/^people_/, "");
  return raw.replace(/_/g, " ").replace(/\bbirchtree\b/gi, "birch tree").replace(/\bpinetree\b/gi, "pine tree").replace(/\b[a-z]/g, (v) => v.toUpperCase());
}

export function sceneStudioAssetFile(id: string): string | null {
  if (!/^library\/[a-z0-9][a-z0-9_]*$/.test(id) || !byId.has(id)) return null;
  return id.slice("library/".length).replaceAll("/", "_") + ".glb";
}
export function sceneStudioAssetUrl(id: string): string | null {
  const file = sceneStudioAssetFile(id);
  return file ? "https://raw.githubusercontent.com/exploreofficialzz-star/enV/" + SCENE_STUDIO_ASSET_COMMIT + "/training/data/env-assets/converted/" + file : null;
}

export function isValidSceneStudioGlb(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0,true) === 0x46546c67 && view.getUint32(4,true) === 2 && view.getUint32(8,true) === bytes.byteLength;
}

/** Only the model referenced by the scene is transferred. The existing renderer cache retains at most 64 MB / 8 assets. */
export async function fetchSceneStudioAsset(id: string): Promise<Uint8Array | null> {
  const url = sceneStudioAssetUrl(id);
  if (!url) return null;
  const response = await fetch(url,{mode:"cors",credentials:"omit",cache:"force-cache"});
  if (!response.ok) throw new Error("The model download returned HTTP " + response.status + ".");
  const cap = 64 * 1024 * 1024;
  if (Number(response.headers.get("content-length") ?? 0) > cap) throw new Error("This model is larger than the 64 MB per-file limit.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > cap) throw new Error("This model is larger than the 64 MB per-file limit.");
  const expectedBytes = byId.get(id)?.bytes;
  if (typeof expectedBytes === "number" && bytes.byteLength !== expectedBytes) {
    throw new Error("The downloaded model size does not match its catalogue record.");
  }
  if (!isValidSceneStudioGlb(bytes)) throw new Error("The downloaded file is not a complete glTF Binary 2.0 model.");
  return bytes;
}
