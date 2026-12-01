import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PNG } from "pngjs";
import { getAllTools, getSearchableTools, getToolById } from "../registry.ts";
import { isIndexableTool } from "../seo-metadata.ts";
import { toolSocialCard } from "../seo-social-cards.ts";
import { registerToolSocialCardFonts, renderToolSocialCard } from "./tool-social-card.server.ts";

registerToolSocialCardFonts(
  readFileSync(new URL("../../../public/uxui/fonts/inter.ttf", import.meta.url)),
);

function dimensions(image: Buffer) {
  assert.deepEqual([...image.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  return { width: image.readUInt32BE(16), height: image.readUInt32BE(20) };
}

test("every supported tool share card is a distinct 1200x630 PNG rendered from its own tool metadata and icon", async () => {
  const ids = ["music-downloader", "camera-studio", "zip-any-file"];
  const tools = ids.map((id) => {
    const tool = getToolById(id);
    assert.ok(tool, "fixture tool exists: " + id);
    return tool;
  });
  const images = await Promise.all(tools.map((tool) => renderToolSocialCard(tool, "tools")));
  const imageHashes = images.map((image) => createHash("sha256").update(image).digest("hex"));
  const iconHashes = [];
  assert.equal(new Set(imageHashes).size, tools.length, "different tools must not reuse a generic image");
  for (const image of images) {
    assert.deepEqual(dimensions(image), { width: 1200, height: 630 });
    const png = PNG.sync.read(image);
    let visibleTextPixels = 0;
    for (let y = 225; y < 500; y += 1) {
      for (let x = 80; x < 810; x += 1) {
        const offset = (y * png.width + x) * 4;
        if (png.data[offset] > 220 && png.data[offset + 1] > 220 && png.data[offset + 2] > 220) {
          visibleTextPixels += 1;
        }
      }
    }
    assert.ok(visibleTextPixels > 350, "title and description must render as visible text");

    // The tool's own Lucide glyph is drawn in this fixed icon tile. Compare a
    // white-pixel mask, not the background colors, so distinct icon artwork is
    // verified independently from the text and per-tool color treatment.
    const iconMask = Buffer.alloc(124 * 124);
    let iconPixels = 0;
    let maskIndex = 0;
    for (let y = 234; y < 358; y += 1) {
      for (let x = 912; x < 1036; x += 1) {
        const offset = (y * png.width + x) * 4;
        const isGlyph = png.data[offset] > 220 && png.data[offset + 1] > 220 && png.data[offset + 2] > 220;
        iconMask[maskIndex++] = isGlyph ? 1 : 0;
        if (isGlyph) iconPixels += 1;
      }
    }
    assert.ok(iconPixels > 75, "the individual tool's icon glyph must be visible inside its preview tile");
    iconHashes.push(createHash("sha256").update(iconMask).digest("hex"));
  }
  assert.equal(new Set(iconHashes).size, tools.length, "different tools must render different icon glyphs, not a shared fallback");
});

test("every registered tool and guide receives a distinct stable share-card URL", () => {
  const toolsById = new Map([...getAllTools(), ...getSearchableTools()].map((tool) => [tool.id, tool]));
  const tools = [...toolsById.values()];
  assert.ok(tools.length > 0);
  const toolUrls = tools.map((tool) => toolSocialCard(tool, tools, "tools").image);
  const guideUrls = tools.map((tool) => toolSocialCard(tool, tools, "guides").image);
  assert.equal(new Set(toolUrls).size, tools.length, "every tool route must have its own image URL");
  assert.equal(new Set(guideUrls).size, tools.length, "every tool guide must have its own image URL");
  assert.ok(toolUrls.every((url, index) => url.endsWith("/og/tools/" + encodeURIComponent(tools[index].id) + ".png?v=4")));
  assert.ok(guideUrls.every((url, index) => url.endsWith("/og/guides/" + encodeURIComponent(tools[index].id) + ".png?v=4")));
});

test("a registered non-indexable tool can still render a real share card", async () => {
  const toolsById = new Map([...getAllTools(), ...getSearchableTools()].map((tool) => [tool.id, tool]));
  const tool = [...toolsById.values()].find((candidate) => !isIndexableTool(candidate));
  assert.ok(tool, "the runtime catalogue includes tool pages intentionally excluded from search indexing");
  const image = await renderToolSocialCard(tool, "tools");
  assert.deepEqual(dimensions(image), { width: 1200, height: 630 });
});

test("guide and tool cards have separate stable, tool-specific URLs", () => {
  const tool = getToolById("music-downloader");
  assert.ok(tool);
  const page = toolSocialCard(tool, [tool], "tools");
  const guide = toolSocialCard(tool, [tool], "guides");
  assert.match(page.image, /\/og\/tools\/music-downloader\.png\?v=4$/);
  assert.match(guide.image, /\/og\/guides\/music-downloader\.png\?v=4$/);
  assert.equal(page.imageWidth, 1200);
  assert.equal(page.imageHeight, 630);
});
