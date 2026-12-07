import assetLibraryIndexJson from "../../../apps/shared/scene-studio/asset-library-index.json" with { type: "json" };

// JSON metadata is small; the referenced model binaries remain lazy-loaded per scene.

export interface SceneStudioAssetRecord {
  id: string;
  group: string;
  kind: "model";
  words: string[];
  pack: string;
  tags: string[];
  clips: string[];
  style: string;
  bytes: number | "unknown";
  triangles: number | "unknown";
  heightM: number | "unknown";
  rigged: boolean | "unknown";
}

interface AssetLibraryIndex {
  version: number;
  generatedFrom: string;
  generatedOn: string;
  recordCount: number;
  lookup: SceneStudioAssetRecord[];
}

const index = assetLibraryIndexJson as unknown as AssetLibraryIndex;

export const SCENE_STUDIO_ASSET_COUNT = index.recordCount;
export const SCENE_STUDIO_ASSET_CATALOGUE: readonly SceneStudioAssetRecord[] = index.lookup;

const byId = new Map(SCENE_STUDIO_ASSET_CATALOGUE.map((asset) => [asset.id, asset]));
const ASSET_SOURCE_REVISION = "97baabbd00e3fb4786e49fff86c28345b2f05f26";
const ASSET_CACHE_NAME = "env-scene-studio-models-v1";
const MAX_CACHED_ASSETS = 32;

/** Find an exact catalogue entry. Arbitrary paths are never turned into URLs. */
export function getSceneStudioAsset(id: string): SceneStudioAssetRecord | undefined {
  return byId.get(id);
}

/** Search every catalogue record; matching is deterministic and does not fetch model bytes. */
export function searchSceneStudioAssets(query: string, limit = 18): SceneStudioAssetRecord[] {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const tokens = query.toLowerCase().trim().split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length === 0) return SCENE_STUDIO_ASSET_CATALOGUE.slice(0, safeLimit);

  const ranked: { asset: SceneStudioAssetRecord; score: number }[] = [];
  for (const asset of SCENE_STUDIO_ASSET_CATALOGUE) {
    const id = asset.id.toLowerCase();
    const searchable = [
      id,
      asset.group.toLowerCase(),
      asset.pack.toLowerCase().replace(/-/g, " "),
      ...asset.words.map((word) => word.toLowerCase()),
      ...asset.tags.map((tag) => tag.toLowerCase()),
    ];
    let score = 0;
    let matched = true;
    for (const token of tokens) {
      const exactWord = searchable.some((value) => value === token);
      const partial = searchable.some((value) => value.includes(token));
      if (!partial) {
        matched = false;
        break;
      }
      score += exactWord ? 12 : 4;
      if (id.includes(token)) score += 6;
    }
    if (matched) ranked.push({ asset, score });
  }
  ranked.sort((a, b) => b.score - a.score || a.asset.id.localeCompare(b.asset.id));
  return ranked.slice(0, safeLimit).map((item) => item.asset);
}

/**
 * Returns an immutable URL for a committed GLB. Production uses a same-origin Vercel rewrite;
 * local development can read the same pinned GitHub commit directly.
 */
export function sceneStudioAssetUrl(id: string, deploymentOrigin?: string): string | null {
  const asset = byId.get(id);
  if (!asset) return null;
  const filename = asset.id.slice("library/".length);
  if (deploymentOrigin) return new URL(`/scene-studio-library/${filename}.glb`, deploymentOrigin).toString();
  return `https://raw.githubusercontent.com/exploreofficialzz-star/enV/${ASSET_SOURCE_REVISION}/training/data/env-assets/converted/${filename}.glb`;
}

async function trimPersistentCache(cache: Cache): Promise<void> {
  const keys = await cache.keys();
  while (keys.length > MAX_CACHED_ASSETS) {
    const oldest = keys.shift();
    if (oldest) await cache.delete(oldest);
  }
}

/** Loads one requested model and keeps a small persistent cache for later offline previews/exports. */
export async function loadSceneStudioAssetBytes(id: string): Promise<Uint8Array | null> {
  const productionOrigin =
    typeof window !== "undefined" && import.meta.env.PROD ? window.location.origin : undefined;
  const url = sceneStudioAssetUrl(id, productionOrigin);
  if (!url) return null;

  let cache: Cache | undefined;
  try {
    if (typeof caches !== "undefined") cache = await caches.open(ASSET_CACHE_NAME);
  } catch {
    cache = undefined;
  }

  let response: Response | undefined;
  if (cache) {
    try {
      const cached = await cache.match(url);
      if (cached) {
        await cache.delete(url);
        await cache.put(url, cached.clone());
        response = cached;
      }
    } catch {
      response = undefined;
    }
  }

  if (!response) {
    try {
      response = await fetch(url, {
        cache: "force-cache",
        credentials: productionOrigin ? "same-origin" : "omit",
      });
    } catch {
      return null;
    }
    if (!response.ok) return null;
    if (cache) {
      try {
        await cache.put(url, response.clone());
        await trimPersistentCache(cache);
      } catch {
        // Storage may be full or disabled. The in-memory renderer cache still works.
      }
    }
  }

  try {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength < 12) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0, false) !== 0x676c5446 || view.getUint32(8, true) !== bytes.byteLength) return null;
    return bytes;
  } catch {
    return null;
  }
}
