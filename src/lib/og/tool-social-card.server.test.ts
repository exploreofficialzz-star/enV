import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { PNG } from "pngjs";
import { getAllTools, getSearchableTools, getToolById } from "../registry.ts";
import { isIndexableTool } from "../seo-metadata.ts";
import { toolSocialCard } from "../seo-social-cards.ts";
import { renderToolSocialCard } from "./tool-social-card.server.ts";

function dimensions(image: Buffer) {
  assert.deepEqual([...image.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  return { width: image.readUInt32BE(16), height: image.readUInt32BE(20) };
}

test("every tool preview is an icon-only 1200x630 PNG using that tool's actual Lucide glyph", async () => {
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
    const iconMask = Buffer.alloc(240 * 240);
    let iconPixels = 0;
    let whitePixelsOutsideIcon = 0;
    let maskIndex = 0;

    for (let y = 0; y < png.height; y += 1) {
      for (let x = 0; x < png.width; x += 1) {
        const offset = (y * png.width + x) * 4;
        const isWhite = png.data[offset] > 245 && png.data[offset + 1] > 245 && png.data[offset + 2] > 245;
        const insideIcon = x >= 480 && x < 720 && y >= 195 && y < 435;
        if (insideIcon) {
          iconMask[maskIndex++] = isWhite ? 1 : 0;
          if (isWhite) iconPixels += 1;
        } else if (isWhite) {
          whitePixelsOutsideIcon += 1;
        }
      }
    }

    assert.ok(iconPixels > 100, "the registered tool icon must be clearly visible");
    assert.equal(whitePixelsOutsideIcon, 0, "no title, brand, category, description, tag or footer text may appear outside the icon");
    iconHashes.push(createHash("sha256").update(iconMask).digest("hex"));
  }

  assert.equal(new Set(iconHashes).size, tools.length, "different tools must render different icon glyphs, not a shared fallback");
});

test("every registered tool and guide receives its own stable icon-only share URL", () => {
  const toolsById = new Map([...getAllTools(), ...getSearchableTools()].map((tool) => [tool.id, tool]));
  const tools = [...toolsById.values()];
  assert.ok(tools.length > 0);
  const toolUrls = tools.map((tool) => toolSocialCard(tool, tools, "tools").image);
  const guideUrls = tools.map((tool) => toolSocialCard(tool, tools, "guides").image);
  assert.equal(new Set(toolUrls).size, tools.length, "every tool route must have its own image URL");
  assert.equal(new Set(guideUrls).size, tools.length, "every tool guide must have its own image URL");
  assert.ok(toolUrls.every((url, index) => url.endsWith("/og/tools/" + encodeURIComponent(tools[index].id) + "?v=6")));
  assert.ok(guideUrls.every((url, index) => url.endsWith("/og/guides/" + encodeURIComponent(tools[index].id) + "?v=6")));
});

test("tool pages and usage guides render the same icon-only image without adding guide text", async () => {
  const tool = getToolById("music-downloader");
  assert.ok(tool);
  const pageImage = await renderToolSocialCard(tool, "tools");
  const guideImage = await renderToolSocialCard(tool, "guides");
  assert.deepEqual(guideImage, pageImage, "the preview image contains only the tool icon for both page types");
});

test("a registered non-indexable tool can still render its own icon-only share card", async () => {
  const toolsById = new Map([...getAllTools(), ...getSearchableTools()].map((tool) => [tool.id, tool]));
  const tool = [...toolsById.values()].find((candidate) => !isIndexableTool(candidate));
  assert.ok(tool, "the runtime catalogue includes tool pages intentionally excluded from search indexing");
  const image = await renderToolSocialCard(tool, "tools");
  assert.deepEqual(dimensions(image), { width: 1200, height: 630 });
});

test("tool and guide metadata point to separate stable URLs for the same icon-only image", () => {
  const tool = getToolById("music-downloader");
  assert.ok(tool);
  const page = toolSocialCard(tool, [tool], "tools");
  const guide = toolSocialCard(tool, [tool], "guides");
  assert.match(page.image, /\/og\/tools\/music-downloader\?v=6$/);
  assert.match(guide.image, /\/og\/guides\/music-downloader\?v=6$/);
  assert.equal(page.imageWidth, 1200);
  assert.equal(page.imageHeight, 630);
  assert.match(page.imageAlt, /icon-only/i);
  assert.match(guide.imageAlt, /icon-only/i);
});
