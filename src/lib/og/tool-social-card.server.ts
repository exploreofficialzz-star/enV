import { createCanvas, loadImage, type SKRSContext2D } from "@napi-rs/canvas";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toolIcon } from "@/lib/icons";
import type { ToolMeta } from "@/types/tool";

const WIDTH = 1200;
const HEIGHT = 630;
const TILE_SIZE = 360;
const TILE_X = (WIDTH - TILE_SIZE) / 2;
const TILE_Y = (HEIGHT - TILE_SIZE) / 2;
const ICON_SIZE = 240;
const ICON_X = (WIDTH - ICON_SIZE) / 2;
const ICON_Y = (HEIGHT - ICON_SIZE) / 2;
const BRAND_LOGO_WIDTH = 152;
const BRAND_LOGO_HEIGHT = 59;
const BRAND_LOGO_X = WIDTH - BRAND_LOGO_WIDTH - 48;
const BRAND_LOGO_Y = 34;
const NAVY = "#0b1624";
const NAVY_LIGHT = "#172b3d";
const WHITE = "#ffffff";
let brandLogoBytes: Buffer | null = null;

/** Register the exact dark-theme homepage logo asset for dark Open Graph artwork. */
export function registerToolSocialCardBrandLogo(logo: Uint8Array): void {
  if (logo.byteLength < 32) {
    throw new Error("The official enV homepage logo asset is empty or invalid.");
  }
  brandLogoBytes = Buffer.from(logo);
}

function roundedRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function validColor(value: string | undefined, fallback: string): string {
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function colorWithAlpha(color: string, alpha: number): string {
  const value = color.slice(1);
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return "rgba(" + red + ", " + green + ", " + blue + ", " + alpha + ")";
}

async function makeToolIcon(tool: ToolMeta) {
  const Icon = toolIcon(tool.icon);
  const markup = renderToStaticMarkup(createElement(Icon, {
    width: ICON_SIZE,
    height: ICON_SIZE,
    color: WHITE,
    strokeWidth: 1.7,
    fill: "none",
    "aria-hidden": true,
  })).replace(/currentColor/g, WHITE);
  return loadImage(Buffer.from(markup));
}

/**
 * Open Graph artwork keeps the tool's registered Lucide glyph as the main
 * graphic and places the exact homepage enV logo at the upper-right. No other
 * titles, descriptions, categories, tags or footer copy are drawn.
 */
export async function renderToolSocialCard(
  tool: ToolMeta,
  kind: "tools" | "guides" = "tools",
): Promise<Buffer> {
  // A tool page and its usage guide intentionally share the same icon-and-brand art.
  void kind;
  const registeredBrandLogo = brandLogoBytes;
  if (!registeredBrandLogo) {
    throw new Error("The official enV homepage logo must be registered before rendering tool share cards.");
  }

  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");
  const iconBackground = validColor(tool.iconBackground, "#0f766e");
  const iconAccent = validColor(tool.iconAccent, "#2dd4bf");

  const background = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  background.addColorStop(0, NAVY);
  background.addColorStop(1, NAVY_LIGHT);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const glow = ctx.createRadialGradient(
    WIDTH / 2,
    HEIGHT / 2,
    70,
    WIDTH / 2,
    HEIGHT / 2,
    470,
  );
  glow.addColorStop(0, colorWithAlpha(iconAccent, 0.15));
  glow.addColorStop(1, colorWithAlpha(iconAccent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.34)";
  ctx.shadowBlur = 38;
  ctx.shadowOffsetY = 15;
  roundedRect(ctx, TILE_X, TILE_Y, TILE_SIZE, TILE_SIZE, 76);
  const tileGradient = ctx.createLinearGradient(
    TILE_X,
    TILE_Y,
    TILE_X + TILE_SIZE,
    TILE_Y + TILE_SIZE,
  );
  tileGradient.addColorStop(0, iconBackground);
  tileGradient.addColorStop(1, NAVY_LIGHT);
  ctx.fillStyle = tileGradient;
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundedRect(ctx, TILE_X + 1, TILE_Y + 1, TILE_SIZE - 2, TILE_SIZE - 2, 75);
  ctx.clip();
  const tileGlow = ctx.createRadialGradient(
    TILE_X + TILE_SIZE * 0.78,
    TILE_Y + TILE_SIZE * 0.18,
    8,
    TILE_X + TILE_SIZE * 0.78,
    TILE_Y + TILE_SIZE * 0.18,
    TILE_SIZE * 0.72,
  );
  tileGlow.addColorStop(0, colorWithAlpha(iconAccent, 0.22));
  tileGlow.addColorStop(1, colorWithAlpha(iconAccent, 0));
  ctx.fillStyle = tileGlow;
  ctx.fillRect(TILE_X, TILE_Y, TILE_SIZE, TILE_SIZE);
  ctx.restore();

  ctx.strokeStyle = colorWithAlpha(iconAccent, 0.38);
  ctx.lineWidth = 2;
  roundedRect(ctx, TILE_X + 1, TILE_Y + 1, TILE_SIZE - 2, TILE_SIZE - 2, 75);
  ctx.stroke();

  const icon = await makeToolIcon(tool);
  ctx.drawImage(icon, ICON_X, ICON_Y, ICON_SIZE, ICON_SIZE);

  const brandLogo = await loadImage(registeredBrandLogo);
  ctx.drawImage(brandLogo, BRAND_LOGO_X, BRAND_LOGO_Y, BRAND_LOGO_WIDTH, BRAND_LOGO_HEIGHT);

  return canvas.toBuffer("image/png");
}
