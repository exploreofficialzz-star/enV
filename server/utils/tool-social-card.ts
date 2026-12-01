import { getToolById } from "../../src/lib/registry";
import homeLogoData from "../../public/logo-home-dark.png?inline";
import {
  registerToolSocialCardBrandLogo,
  renderToolSocialCard,
} from "../../src/lib/og/tool-social-card.server";

function decodeImageDataUrl(dataUrl: string): Buffer {
  const separator = dataUrl.indexOf(",");
  if (separator < 0) throw new Error("The official enV homepage logo data URL is invalid.");
  return Buffer.from(dataUrl.slice(separator + 1), "base64");
}

registerToolSocialCardBrandLogo(decodeImageDataUrl(homeLogoData));

export async function handleToolSocialCard(id: string, kind: "tools" | "guides"): Promise<Response> {
  const tool = getToolById(id);
  if (!tool) return new Response("Not found", { status: 404 });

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
}
