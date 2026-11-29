import { createCanvas, loadImage, GlobalFonts, type SKRSContext2D } from "@napi-rs/canvas";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CATEGORY_MAP } from "@/data/categories";
import { toolIcon } from "@/lib/icons";
import type { ToolMeta } from "@/types/tool";

const WIDTH = 1200;
const HEIGHT = 630;
const NAVY = "#101d2d";
const NAVY_LIGHT = "#1b3045";
const WHITE = "#f8fafc";
const MUTED = "#bdc9d4";
let fontsRegistered = false;

export function registerToolSocialCardFonts(font: Uint8Array): void {
  if (fontsRegistered) return;
  if (!GlobalFonts.register(Buffer.from(font), "Inter")) {
    throw new Error("The enV Inter font could not be registered.");
  }
  fontsRegistered = true;
}

const FONT = "Inter";

function roundedRect(ctx: SKRSContext2D, x: number, y: number, width: number, height: number, radius: number) {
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

function wrapText(ctx: SKRSContext2D, value: string, maxWidth: number, maxLines: number): string[] {
  const words = String(value ?? "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? line + " " + word : word;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const clipped = lines.slice(0, maxLines);
  let last = clipped[maxLines - 1];
  while (last && ctx.measureText(last + "…").width > maxWidth) {
    last = last.slice(0, -1).trimEnd();
  }
  clipped[maxLines - 1] = last + "…";
  return clipped;
}

function drawLines(ctx: SKRSContext2D, lines: string[], x: number, y: number, lineHeight: number) {
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
}

function drawChip(ctx: SKRSContext2D, label: string, x: number, y: number, maxWidth: number): number {
  ctx.font = "600 15px " + FONT;
  const text = label.toUpperCase();
  const width = Math.min(maxWidth, Math.max(76, ctx.measureText(text).width + 30));
  roundedRect(ctx, x, y, width, 32, 16);
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#dbe5ec";
  ctx.fillText(text, x + 15, y + 21);
  return width;
}

function uniqueCardTags(tool: ToolMeta): string[] {
  const excluded = new Set(["active", "beta", "new", "featured", "tool", "tools", "online"]);
  const source = [tool.subcategory ?? "", ...(tool.tags ?? []), ...(tool.keywords ?? [])];
  const seen = new Set<string>();
  const output: string[] = [];
  for (const raw of source) {
    const tag = String(raw).replace(/\s+/g, " ").trim();
    const key = tag.toLowerCase();
    if (!tag || excluded.has(key) || key.length < 3 || seen.has(key)) continue;
    seen.add(key);
    output.push(tag);
    if (output.length === 3) break;
  }
  return output;
}

async function makeToolIcon(tool: ToolMeta) {
  const Icon = toolIcon(tool.icon);
  const markup = renderToStaticMarkup(createElement(Icon, {
    width: 132,
    height: 132,
    color: "#ffffff",
    strokeWidth: 1.7,
    fill: "none",
    "aria-hidden": true,
  })).replace(/currentColor/g, "#ffffff");
  return loadImage(Buffer.from(markup));
}

export async function renderToolSocialCard(
  tool: ToolMeta,
  kind: "tools" | "guides" = "tools",
): Promise<Buffer> {
  if (!fontsRegistered) throw new Error("The Inter font must be registered before rendering tool share cards.");

  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");
  const iconBackground = validColor(tool.iconBackground, "#0f766e");
  const iconAccent = validColor(tool.iconAccent, "#2dd4bf");
  const category = CATEGORY_MAP[tool.category];
  const categoryName = category?.name ?? tool.category;
  const subcategory = tool.subcategory?.trim();

  const pageGradient = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  pageGradient.addColorStop(0, "#eaf1f4");
  pageGradient.addColorStop(1, "#dce8ec");
  ctx.fillStyle = pageGradient;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.fillStyle = "rgba(15,118,110,0.07)";
  ctx.beginPath();
  ctx.arc(1080, 36, 190, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(199,243,107,0.13)";
  ctx.beginPath();
  ctx.arc(58, 620, 170, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.shadowColor = "rgba(10,25,38,0.22)";
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;
  roundedRect(ctx, 32, 28, 1136, 574, 32);
  const panelGradient = ctx.createLinearGradient(32, 28, 1168, 602);
  panelGradient.addColorStop(0, NAVY);
  panelGradient.addColorStop(1, NAVY_LIGHT);
  ctx.fillStyle = panelGradient;
  ctx.fill();
  ctx.restore();

  roundedRect(ctx, 32, 28, 12, 574, 6);
  ctx.fillStyle = iconAccent;
  ctx.fill();

  ctx.fillStyle = "#c7f36b";
  ctx.font = "700 46px " + FONT;
  ctx.fillText("enV", 84, 112);
  ctx.font = "500 17px " + FONT;
  ctx.fillStyle = "#a9bac7";
  ctx.fillText("USEFUL TOOLS. ONE PLACE.", 191, 108);

  ctx.font = "700 14px " + FONT;
  ctx.fillStyle = iconAccent;
  ctx.fillText(kind === "guides" ? "TOOL GUIDE" : (tool.featured ? "FEATURED TOOL" : "PRACTICAL TOOL"), 86, 173);

  const categoryLine = (subcategory ? categoryName + "  /  " + subcategory : categoryName).toUpperCase();
  ctx.font = "600 16px " + FONT;
  const categoryWidth = Math.min(650, ctx.measureText(categoryLine).width + 34);
  roundedRect(ctx, 82, 192, categoryWidth, 36, 18);
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#e2eaf0";
  ctx.fillText(categoryLine, 99, 216);

  const title = kind === "guides" ? tool.name + " Guide" : tool.name;
  const titleFontSize = title.length > 34 ? 48 : title.length > 25 ? 54 : 62;
  ctx.font = "700 " + titleFontSize + "px " + FONT;
  ctx.fillStyle = WHITE;
  const titleLines = wrapText(ctx, title, 670, 2);
  drawLines(ctx, titleLines, 84, 304, titleFontSize + 10);

  const description = kind === "guides"
    ? "How to use " + tool.name + ": " + tool.description
    : tool.description;
  ctx.font = "400 23px " + FONT;
  ctx.fillStyle = MUTED;
  const descriptionLines = wrapText(ctx, description, 650, 2);
  const descriptionY = 304 + titleLines.length * (titleFontSize + 10) + 23;
  drawLines(ctx, descriptionLines, 86, descriptionY, 33);

  let chipX = 84;
  for (const tag of uniqueCardTags(tool)) {
    const width = drawChip(ctx, tag, chipX, 510, 195);
    chipX += width + 10;
    if (chipX > 790) break;
  }

  const iconX = 850;
  const iconY = 177;
  const iconSize = 248;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.25)";
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 12;
  roundedRect(ctx, iconX, iconY, iconSize, iconSize, 48);
  const iconGradient = ctx.createLinearGradient(iconX, iconY, iconX + iconSize, iconY + iconSize);
  iconGradient.addColorStop(0, iconBackground);
  iconGradient.addColorStop(1, NAVY_LIGHT);
  ctx.fillStyle = iconGradient;
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundedRect(ctx, iconX + 1, iconY + 1, iconSize - 2, iconSize - 2, 47);
  ctx.clip();
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = iconAccent;
  ctx.beginPath();
  ctx.arc(iconX + 218, iconY + 24, 105, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 0.12;
  ctx.beginPath();
  ctx.arc(iconX + 18, iconY + 226, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const icon = await makeToolIcon(tool);
  ctx.drawImage(icon, iconX + 62, iconY + 57, 124, 124);

  ctx.fillStyle = iconAccent;
  ctx.beginPath();
  ctx.arc(iconX + 194, iconY + 202, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.beginPath();
  ctx.arc(iconX + 194, iconY + 202, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = "600 16px " + FONT;
  ctx.fillStyle = "#dbe6ec";
  ctx.textAlign = "center";
  ctx.fillText(categoryName, iconX + iconSize / 2, 466);
  ctx.textAlign = "left";

  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(84, 555);
  ctx.lineTo(1116, 555);
  ctx.stroke();

  ctx.font = "600 18px " + FONT;
  ctx.fillStyle = "#d2dce4";
  ctx.fillText("ENVTOOLS.STORE", 84, 582);
  ctx.font = "400 14px " + FONT;
  ctx.fillStyle = "#91a4b3";
  ctx.fillText("PRACTICAL TOOLS FOR EVERYDAY WORK", 760, 581);

  return canvas.toBuffer("image/png");
}
