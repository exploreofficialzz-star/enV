import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PNG } from "pngjs";
import { getAllTools, getSearchableTools, getToolById } from "../registry.ts";
import { isIndexableTool } from "../seo-metadata.ts";
import { toolSocialCard } from "../seo-social-cards.ts";
import {
  registerToolSocialCardBrandLogo,
  renderToolSocialCard,
} from "./tool-social-card.server.ts";

registerToolSocialCardBrandLogo(
  readFileSync(new URL("../../../public/logo-home-dark.png", import.meta.url)),
);

function dimensions(image: Buffer) {
  assert.deepEqual([...image.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  return { width: image.readUInt32BE(16), height: image.readUInt32BE(20) };
}

test("every tool preview shows its own Lucide icon and the official enV logo in the upper-right", async () => {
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
    let brandLogoPixels = 0;
    let strayWhitePixels = 0;
    let maskIndex = 0;

    for (let y = 0; y < png.height; y += 1) {
      for (let x = 0; x < png.width; x += 1) {
        const offset = (y * png.width + x) * 4;
        const red = png.data[offset];
        const green = png.data[offset + 1];
        const blue = png.data[offset + 2];
        const isWhite = red > 245 && green > 245 && blue > 245;
        const isBrandLogoColor =
          (red > 200 && green > 200 && blue > 190)
          || (red > 130 && green > 170 && green > red * 1.08 && blue < 210);
        const insideIcon = x >= 480 && x < 720 && y >= 195 && y < 435;
        const insideBrandLogo = x >= 1000 && x < 1152 && y >= 34 && y < 93;

        if (insideIcon) {
          iconMask[maskIndex++] = isWhite ? 1 : 0;
          if (isWhite) iconPixels += 1;
        } else if (insideBrandLogo && isBrandLogoColor) {
          brandLogoPixels += 1;
        } else if (!insideBrandLogo && isWhite) {
          strayWhitePixels += 1;
        }
      }
    }

    assert.ok(iconPixels > 100, "the registered tool icon must be clearly visible");
    assert.ok(brandLogoPixels > 30, "the official enV homepage logo must be visible at the top-right");
    assert.equal(strayWhitePixels, 0, "no extra title, description, category, tags or footer copy may appear in the preview");
    iconHashes.push(createHash("sha256").update(iconMask).digest("hex"));
  }

  assert.equal(new Set(iconHashes).size, tools.length, "different tools must render different icon glyphs, not a shared fallback");
});

test("every registered tool and guide receives its own stable, branded share URL", () => {
  const toolsById = new Map([...getAllTools(), ...getSearchableTools()].map((tool) => [tool.id, tool]));
  const tools = [...toolsById.values()];
  assert.ok(tools.length > 0);
  const toolUrls = tools.map((tool) => toolSocialCard(tool, tools, "tools").image);
  const guideUrls = tools.map((tool) => toolSocialCard(tool, tools, "guides").image);
  assert.equal(new Set(toolUrls).size, tools.length, "every tool route must have its own image URL");
  assert.equal(new Set(guideUrls).size, tools.length, "every tool guide must have its own image URL");
  assert.ok(toolUrls.every((url, index) => url.endsWith("/api/og/tools/" + encodeURIComponent(tools[index].id) + "?v=9")));
  assert.ok(guideUrls.every((url, index) => url.endsWith("/api/og/guides/" + encodeURIComponent(tools[index].id) + "?v=9")));
});

test("tool pages and usage guides render the same icon with the same enV homepage logo", async () => {
  const tool = getToolById("music-downloader");
  assert.ok(tool);
  const pageImage = await renderToolSocialCard(tool, "tools");
  const guideImage = await renderToolSocialCard(tool, "guides");
  assert.deepEqual(guideImage, pageImage, "the same branded artwork is used for the tool page and its guide");
});

test("a registered non-indexable tool can still render its own branded share card", async () => {
  const toolsById = new Map([...getAllTools(), ...getSearchableTools()].map((tool) => [tool.id, tool]));
  const tool = [...toolsById.values()].find((candidate) => !isIndexableTool(candidate));
  assert.ok(tool, "the runtime catalogue includes tool pages intentionally excluded from search indexing");
  const image = await renderToolSocialCard(tool, "tools");
  assert.deepEqual(dimensions(image), { width: 1200, height: 630 });
});

test("tool and guide metadata point to distinct stable URLs for the same branded image", () => {
  const tool = getToolById("music-downloader");
  assert.ok(tool);
  const page = toolSocialCard(tool, [tool], "tools");
  const guide = toolSocialCard(tool, [tool], "guides");
  assert.match(page.image, /\/api\/og\/tools\/music-downloader\?v=9$/);
  assert.match(guide.image, /\/api\/og\/guides\/music-downloader\?v=9$/);
  assert.equal(page.imageWidth, 1200);
  assert.equal(page.imageHeight, 630);
  assert.match(page.imageAlt, /official homepage logo in the upper-right/i);
  assert.match(guide.imageAlt, /official homepage logo in the upper-right/i);
});
