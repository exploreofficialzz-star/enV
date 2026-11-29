import { defineHandler } from "nitro/h3";
import { getToolById } from "../../../../src/lib/registry";
import interFontData from "../../../../public/uxui/fonts/inter.ttf?inline";
import { registerToolSocialCardFonts, renderToolSocialCard } from "../../../../src/lib/og/tool-social-card.server";

function decodeFontDataUrl(dataUrl: string): Buffer {
  const separator = dataUrl.indexOf(",");
  if (separator < 0) throw new Error("The enV Inter font data URL is invalid.");
  return Buffer.from(dataUrl.slice(separator + 1), "base64");
}

registerToolSocialCardFonts(decodeFontDataUrl(interFontData));

export default defineHandler(async (event) => {
  const params = event.context.params ?? {};
  const kind = params.kind;
  const id = params.id;

  if ((kind !== "tools" && kind !== "guides") || !id) {
    return new Response("Not found", { status: 404 });
  }

  const tool = getToolById(id);
  if (!tool) {
    return new Response("Not found", { status: 404 });
  }

  const image = await renderToolSocialCard(tool, kind);
  const body = new Uint8Array(image.byteLength);
  body.set(image);
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(body.byteLength),
      "Cache-Control": "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
