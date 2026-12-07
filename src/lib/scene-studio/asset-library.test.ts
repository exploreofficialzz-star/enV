import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, openSync, readSync, readdirSync, closeSync, statSync } from "node:fs";
import {
  SCENE_STUDIO_ASSET_CATALOGUE,
  SCENE_STUDIO_ASSET_COUNT,
  getSceneStudioAsset,
  sceneStudioAssetUrl,
  searchSceneStudioAssets,
} from "./asset-library.ts";

const convertedDir = new URL("../../../training/data/env-assets/converted/", import.meta.url);

test("the complete converted library is exposed without dropping catalogue records", () => {
  assert.equal(SCENE_STUDIO_ASSET_COUNT, 1325);
  assert.equal(SCENE_STUDIO_ASSET_CATALOGUE.length, 1325);
  assert.equal(new Set(SCENE_STUDIO_ASSET_CATALOGUE.map((asset) => asset.id)).size, 1325);
  assert.ok(SCENE_STUDIO_ASSET_CATALOGUE.every((asset) => asset.kind === "model"));
  assert.equal(SCENE_STUDIO_ASSET_CATALOGUE.filter((asset) => asset.group === "nature").length, 1319);
  assert.equal(SCENE_STUDIO_ASSET_CATALOGUE.filter((asset) => asset.group === "people").length, 6);
});

test("every catalogue ID maps to a committed, structurally sized GLB file", () => {
  const committed = readdirSync(convertedDir).filter((file) => file.endsWith(".glb"));
  assert.equal(committed.length, 1325);
  let totalBytes = 0;
  for (const asset of SCENE_STUDIO_ASSET_CATALOGUE) {
    const filename = asset.id.slice("library/".length) + ".glb";
    const path = new URL(filename, convertedDir);
    assert.ok(existsSync(path), asset.id);
    const size = statSync(path).size;
    assert.ok(size >= 12, asset.id);
    totalBytes += size;
    const fd = openSync(path, "r");
    try {
      const header = Buffer.alloc(12);
      assert.equal(readSync(fd, header, 0, 12, 0), 12, asset.id);
      assert.equal(header.toString("ascii", 0, 4), "glTF", asset.id);
      assert.equal(header.readUInt32LE(8), size, asset.id);
    } finally {
      closeSync(fd);
    }
  }
  assert.ok(totalBytes > 700_000_000, `Converted library unexpectedly shrank to ${totalBytes} bytes.`);
});

test("catalogue lookup includes people and nature models", () => {
  assert.equal(getSceneStudioAsset("library/people_human_01")?.group, "people");
  assert.equal(getSceneStudioAsset("library/nature_batch2_0001_birchtree_1")?.group, "nature");
  assert.equal(getSceneStudioAsset("library/not-in-the-index"), undefined);
});

test("asset search reaches the full catalogue and ranks matching terms", () => {
  assert.equal(searchSceneStudioAssets("birch tree", 10)[0]?.id, "library/nature_batch2_0001_birchtree_1");
  assert.ok(searchSceneStudioAssets("human", 10).every((asset) => asset.group === "people"));
  assert.equal(searchSceneStudioAssets("there-is-no-such-model", 10).length, 0);
});

test("asset URLs only resolve exact catalogue IDs and use the pinned committed asset tree", () => {
  const direct = sceneStudioAssetUrl("library/people_human_01");
  assert.equal(
    direct,
    "https://raw.githubusercontent.com/exploreofficialzz-star/enV/97baabbd00e3fb4786e49fff86c28345b2f05f26/training/data/env-assets/converted/people_human_01.glb",
  );
  assert.equal(
    sceneStudioAssetUrl("library/people_human_01", "https://envtools.store"),
    "https://envtools.store/scene-studio-library/people_human_01.glb",
  );
  assert.equal(sceneStudioAssetUrl("library/../private"), null);
});
