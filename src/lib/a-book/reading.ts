// A book — local reading helpers. Pure functions only: no DOM, no network, no alias imports,
// so they run under `node --experimental-strip-types --test` as well as in the browser.

export type ReadingTheme = "paper" | "white" | "sepia" | "night";
export type ReadingFont = "serif" | "sans" | "easy" | "mono";
export type ReadingMargin = "narrow" | "normal" | "wide";
export type ReadingMode = "write" | "read";

export type ReadingPrefs = {
  theme: ReadingTheme;
  font: ReadingFont;
  size: number;
  lineHeight: number;
  margin: ReadingMargin;
};

export const READING_THEMES: readonly ReadingTheme[] = ["paper", "white", "sepia", "night"];
export const READING_FONTS: readonly ReadingFont[] = ["serif", "sans", "easy", "mono"];
export const READING_MARGINS: readonly ReadingMargin[] = ["narrow", "normal", "wide"];
export const READING_SIZE_RANGE = { min: 14, max: 30 } as const;
export const READING_LINE_HEIGHT_RANGE = { min: 1.3, max: 2.2 } as const;

export const DEFAULT_READING_PREFS: ReadingPrefs = {
  theme: "paper",
  font: "serif",
  size: 17,
  lineHeight: 1.7,
  margin: "normal",
};

export const READING_FONT_LABELS: Record<ReadingFont, string> = {
  serif: "Book serif",
  sans: "Clean sans",
  easy: "Easy reading",
  mono: "Typewriter",
};

export const READING_THEME_LABELS: Record<ReadingTheme, string> = {
  paper: "Paper",
  white: "White",
  sepia: "Sepia",
  night: "Night",
};

// System font stacks only: nothing is downloaded, so reading works offline.
const FONT_STACKS: Record<ReadingFont, string> = {
  serif: 'ui-serif, "Iowan Old Style", "Palatino Linotype", Georgia, serif',
  sans: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  easy: 'Verdana, Tahoma, "Trebuchet MS", system-ui, sans-serif',
  mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
};

const MARGINS: Record<ReadingMargin, { pad: string; measure: string }> = {
  narrow: { pad: "8px", measure: "92ch" },
  normal: { pad: "20px", measure: "70ch" },
  wide: { pad: "40px", measure: "56ch" },
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function sanitizeReadingPrefs(value: unknown): ReadingPrefs {
  const source = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const size = typeof source.size === "number" && Number.isFinite(source.size) ? source.size : DEFAULT_READING_PREFS.size;
  const lineHeight = typeof source.lineHeight === "number" && Number.isFinite(source.lineHeight)
    ? source.lineHeight
    : DEFAULT_READING_PREFS.lineHeight;
  return {
    theme: pick(source.theme, READING_THEMES, DEFAULT_READING_PREFS.theme),
    font: pick(source.font, READING_FONTS, DEFAULT_READING_PREFS.font),
    size: Math.round(clamp(size, READING_SIZE_RANGE.min, READING_SIZE_RANGE.max)),
    lineHeight: Math.round(clamp(lineHeight, READING_LINE_HEIGHT_RANGE.min, READING_LINE_HEIGHT_RANGE.max) * 20) / 20,
    margin: pick(source.margin, READING_MARGINS, DEFAULT_READING_PREFS.margin),
  };
}

/** CSS custom properties consumed by a-book-book.css. */
export function readingPrefsStyle(prefs: ReadingPrefs): Record<string, string> {
  const safe = sanitizeReadingPrefs(prefs);
  const margin = MARGINS[safe.margin];
  return {
    "--abook-font": FONT_STACKS[safe.font],
    "--abook-size": safe.size + "px",
    "--abook-lh": String(safe.lineHeight),
    // Whole-pixel line height so ruled-paper lines stay aligned with the text baseline.
    "--abook-lh-px": Math.round(safe.size * safe.lineHeight) + "px",
    "--abook-pad": margin.pad,
    "--abook-measure": margin.measure,
    "--abook-letter": safe.font === "easy" ? "0.02em" : "0",
  };
}

// ---------- Small local preference + position memory ----------

export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const PREFS_KEY = "env.abook.reading.prefs.v1";
const POSITION_KEY = "env.abook.reading.position.v1:";
const PDF_PAGES_KEY = "env.abook.reading.pdf-pages.v1";
const MAX_REMEMBERED_PDFS = 200;

function readJson(storage: KeyValueStorage, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(storage: KeyValueStorage, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadReadingPrefs(storage: KeyValueStorage): ReadingPrefs {
  return sanitizeReadingPrefs(readJson(storage, PREFS_KEY));
}

export function saveReadingPrefs(storage: KeyValueStorage, prefs: ReadingPrefs): boolean {
  return writeJson(storage, PREFS_KEY, sanitizeReadingPrefs(prefs));
}

export type ReadingPosition = { noteId: string | null; mode: ReadingMode };

export function loadReadingPosition(storage: KeyValueStorage, scope: string): ReadingPosition {
  const value = readJson(storage, POSITION_KEY + scope);
  const source = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    noteId: typeof source.noteId === "string" && source.noteId.length > 0 && source.noteId.length <= 200 ? source.noteId : null,
    mode: source.mode === "read" ? "read" : "write",
  };
}

export function saveReadingPosition(storage: KeyValueStorage, scope: string, patch: Partial<ReadingPosition>): boolean {
  const next = { ...loadReadingPosition(storage, scope), ...patch };
  return writeJson(storage, POSITION_KEY + scope, next);
}

function loadPdfPages(storage: KeyValueStorage): Record<string, number> {
  const value = readJson(storage, PDF_PAGES_KEY);
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, number> = {};
  for (const [key, page] of Object.entries(value as Record<string, unknown>)) {
    if (typeof page === "number" && Number.isSafeInteger(page) && page >= 1) result[key] = page;
  }
  return result;
}

export function recallPdfPage(storage: KeyValueStorage, key: string): number {
  return loadPdfPages(storage)[key] ?? 1;
}

export function rememberPdfPage(storage: KeyValueStorage, key: string, page: number): boolean {
  if (!key || key.length > 300 || !Number.isSafeInteger(page) || page < 1) return false;
  const pages = loadPdfPages(storage);
  delete pages[key]; // re-insert so the most recently read PDF is the newest entry
  pages[key] = page;
  const keys = Object.keys(pages);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_REMEMBERED_PDFS))) delete pages[old];
  return writeJson(storage, PDF_PAGES_KEY, pages);
}

export function clampPage(page: number, pageCount: number): number {
  if (!Number.isFinite(page) || pageCount < 1) return 1;
  return Math.min(pageCount, Math.max(1, Math.trunc(page)));
}

// ---------- Highlights, quotes and annotation export (stored inside the note's Markdown) ----------

export type SelectionEdit = { body: string; selectionStart: number; selectionEnd: number; changed: boolean };

/** Wraps the selection in ==highlight== markers per line, or removes them if already highlighted. */
export function toggleHighlight(body: string, start: number, end: number): SelectionEdit {
  const unchanged = (): SelectionEdit => ({ body, selectionStart: start, selectionEnd: end, changed: false });
  let from = Math.max(0, Math.min(start, end, body.length));
  let to = Math.min(body.length, Math.max(start, end));
  while (from < to && /\s/.test(body[from] ?? "")) from += 1;
  while (to > from && /\s/.test(body[to - 1] ?? "")) to -= 1;
  if (from >= to) return unchanged();

  // Already wrapped just outside the selection → remove the markers.
  if (from >= 2 && body.slice(from - 2, from) === "==" && body.slice(to, to + 2) === "==") {
    const next = body.slice(0, from - 2) + body.slice(from, to) + body.slice(to + 2);
    return { body: next, selectionStart: from - 2, selectionEnd: to - 2, changed: true };
  }
  // Selection includes its own markers → remove them.
  const selected = body.slice(from, to);
  if (selected.length >= 5 && selected.startsWith("==") && selected.endsWith("==")) {
    const inner = selected.slice(2, -2);
    return { body: body.slice(0, from) + inner + body.slice(to), selectionStart: from, selectionEnd: from + inner.length, changed: true };
  }

  const wrapped = selected
    .replaceAll("==", "")
    .split("\n")
    .map((line) => {
      const lead = /^\s*/.exec(line)?.[0] ?? "";
      const core = line.trim();
      return core ? lead + "==" + core + "==" : line;
    })
    .join("\n");
  return { body: body.slice(0, from) + wrapped + body.slice(to), selectionStart: from, selectionEnd: from + wrapped.length, changed: true };
}

export function quoteMarkdown(text: string, source?: { name?: string; page?: number }): string {
  const paragraphs = text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, " ").replace(/[ \t]+/g, " ").trim())
    .filter(Boolean);
  if (!paragraphs.length) return "";
  const lines = paragraphs.flatMap((paragraph, index) => (index ? [">", "> " + paragraph] : ["> " + paragraph]));
  const name = (source?.name ?? "").replace(/[*_`[\]]/g, "").trim();
  const page = source?.page && Number.isSafeInteger(source.page) && source.page > 0 ? source.page : undefined;
  if (name || page) {
    const label = [name, page ? "p. " + page : ""].filter(Boolean).join(", ");
    lines.push(">", "> — *" + label + "*");
  }
  return lines.join("\n");
}

export function appendQuote(body: string, quote: string): string {
  if (!quote.trim()) return body;
  return [body.trimEnd(), quote].filter(Boolean).join("\n\n") + "\n";
}

export type NoteAnnotations = {
  highlights: string[];
  quotes: Array<{ text: string; attribution: string }>;
};

export function extractAnnotations(body: string): NoteAnnotations {
  const highlights: string[] = [];
  const quotes: Array<{ text: string; attribution: string }> = [];
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  let block: string[] = [];
  const flush = () => {
    if (!block.length) return;
    const clean = block.map((line) => line.replace(/^>\s?/, ""));
    let attribution = "";
    const last = clean[clean.length - 1] ?? "";
    if (/^—\s+\S/.test(last)) {
      attribution = last.replace(/^—\s+/, "").replace(/^\*(.*)\*$/, "$1").trim();
      clean.pop();
    }
    const text = clean.filter((line) => line.trim()).join(" ").trim();
    if (text) quotes.push({ text, attribution });
    block = [];
  };
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; flush(); continue; }
    if (inFence) continue;
    if (/^\s*>/.test(line)) { block.push(line.trim()); continue; }
    flush();
    for (const match of line.matchAll(/==([^=\s](?:[^=]|=(?!=))*?)==/g)) {
      const text = (match[1] ?? "").trim();
      if (text) highlights.push(text);
    }
  }
  flush();
  return { highlights, quotes };
}

export function countAnnotations(body: string): number {
  const found = extractAnnotations(body);
  return found.highlights.length + found.quotes.length;
}

export function buildAnnotationsMarkdown(note: { title: string; notebook: string; body: string }): string {
  const { highlights, quotes } = extractAnnotations(note.body);
  const lines = ["# Annotations — " + (note.title.trim() || "Untitled note"), "", "Notebook: " + (note.notebook || "Inbox"), ""];
  lines.push("## Highlights", "");
  if (highlights.length) for (const text of highlights) lines.push("- " + text);
  else lines.push("_No highlights yet._");
  lines.push("", "## Quotes", "");
  if (quotes.length) {
    for (const quote of quotes) {
      lines.push("> " + quote.text);
      if (quote.attribution) lines.push(">", "> — *" + quote.attribution + "*");
      lines.push("");
    }
  } else lines.push("_No quotes yet._", "");
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

// ---------- Safe Markdown-lite parser (no HTML is ever produced or injected) ----------

export type Inline =
  | { t: "text"; v: string }
  | { t: "bold" | "italic" | "mark"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "link"; href: string; c: Inline[] };

export type ListItem = { c: Inline[]; checked?: boolean };
export type Block =
  | { t: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "ul" | "ol"; items: ListItem[] }
  | { t: "quote"; c: Block[] }
  | { t: "code"; v: string }
  | { t: "hr" };

const MAX_INLINE_LINE = 4000;
const MAX_INLINE_DEPTH = 4;
const MAX_BLOCK_DEPTH = 3;

function isSafeHref(href: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(href.trim());
}

export function parseInline(source: string, depth = 0): Inline[] {
  if (source.length > MAX_INLINE_LINE || depth > MAX_INLINE_DEPTH) return source ? [{ t: "text", v: source }] : [];
  const out: Inline[] = [];
  let text = "";
  const pushText = () => { if (text) { out.push({ t: "text", v: text }); text = ""; } };
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    if (rest.startsWith("`")) {
      const close = source.indexOf("`", i + 1);
      if (close > i + 1) { pushText(); out.push({ t: "code", v: source.slice(i + 1, close) }); i = close + 1; continue; }
    }
    if (rest.startsWith("==")) {
      const close = source.indexOf("==", i + 2);
      if (close > i + 2) { pushText(); out.push({ t: "mark", c: parseInline(source.slice(i + 2, close), depth + 1) }); i = close + 2; continue; }
    }
    if (rest.startsWith("**")) {
      const close = source.indexOf("**", i + 2);
      if (close > i + 2) { pushText(); out.push({ t: "bold", c: parseInline(source.slice(i + 2, close), depth + 1) }); i = close + 2; continue; }
    }
    const marker = source[i];
    if ((marker === "*" || marker === "_") && source[i + 1] !== marker && source[i + 1] !== " ") {
      const previous = i > 0 ? source[i - 1] ?? "" : "";
      const boundaryOk = marker === "*" || !/[A-Za-z0-9]/.test(previous);
      const close = boundaryOk ? source.indexOf(marker, i + 1) : -1;
      if (close > i + 1 && source[close - 1] !== " ") {
        pushText(); out.push({ t: "italic", c: parseInline(source.slice(i + 1, close), depth + 1) }); i = close + 1; continue;
      }
    }
    if (marker === "[") {
      const closeText = source.indexOf("](", i + 1);
      const closeUrl = closeText > 0 ? source.indexOf(")", closeText + 2) : -1;
      if (closeText > i && closeUrl > closeText) {
        const href = source.slice(closeText + 2, closeUrl).trim();
        if (isSafeHref(href)) {
          pushText(); out.push({ t: "link", href, c: parseInline(source.slice(i + 1, closeText), depth + 1) }); i = closeUrl + 1; continue;
        }
      }
    }
    text += source[i];
    i += 1;
  }
  pushText();
  return out;
}

export function parseBlocks(body: string, depth = 0): Block[] {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length) { blocks.push({ t: "p", c: parseInline(paragraph.join(" ")) }); paragraph = []; }
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (/^\s*(```|~~~)/.test(line)) {
      flushParagraph();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^\s*(```|~~~)/.test(lines[index] ?? "")) { code.push(lines[index] ?? ""); index += 1; }
      blocks.push({ t: "code", v: code.join("\n") });
      continue;
    }
    if (!line.trim()) { flushParagraph(); continue; }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      blocks.push({ t: "heading", level: (heading[1] ?? "#").length as 1 | 2 | 3 | 4 | 5 | 6, c: parseInline((heading[2] ?? "").trim()) });
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { flushParagraph(); blocks.push({ t: "hr" }); continue; }
    if (/^\s*>/.test(line)) {
      flushParagraph();
      const quoted: string[] = [];
      while (index < lines.length && /^\s*>/.test(lines[index] ?? "")) { quoted.push((lines[index] ?? "").replace(/^\s*>\s?/, "")); index += 1; }
      index -= 1;
      blocks.push({ t: "quote", c: depth >= MAX_BLOCK_DEPTH ? [{ t: "p", c: parseInline(quoted.join(" ")) }] : parseBlocks(quoted.join("\n"), depth + 1) });
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d{1,9}[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      const items: ListItem[] = [];
      while (index < lines.length) {
        const current = lines[index] ?? "";
        const match = ordered ? /^\s*\d{1,9}[.)]\s+(.*)$/.exec(current) : /^\s*[-*+]\s+(.*)$/.exec(current);
        if (!match) break;
        let content = match[1] ?? "";
        let checked: boolean | undefined;
        const task = /^\[([ xX])\]\s+(.*)$/.exec(content);
        if (task && !ordered) { checked = task[1] !== " "; content = task[2] ?? ""; }
        items.push(checked === undefined ? { c: parseInline(content) } : { c: parseInline(content), checked });
        index += 1;
      }
      index -= 1;
      blocks.push({ t: ordered ? "ol" : "ul", items });
      continue;
    }
    paragraph.push(line.trim());
  }
  flushParagraph();
  return blocks;
}

export function inlineToText(nodes: Inline[]): string {
  return nodes.map((node) => (node.t === "text" || node.t === "code" ? node.v : inlineToText(node.c))).join("");
}

export function blocksToPlainText(blocks: Block[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.t === "heading" || block.t === "p") parts.push(inlineToText(block.c));
    else if (block.t === "ul" || block.t === "ol") for (const item of block.items) parts.push(inlineToText(item.c));
    else if (block.t === "quote") parts.push(blocksToPlainText(block.c));
  }
  return parts.filter(Boolean).join("\n\n");
}

// ---------- Text-to-speech chunking ----------

/** Splits text into short sentence-sized pieces; some engines cut off long utterances. */
export function splitForSpeech(text: string, maxLength = 200): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const sentences = normalized.match(/[^.!?…。！？]+[.!?…。！？]*\s*/g) ?? [normalized];
  const chunks: string[] = [];
  for (const raw of sentences) {
    let sentence = raw.trim();
    while (sentence.length > maxLength) {
      let cut = sentence.lastIndexOf(" ", maxLength);
      if (cut < Math.floor(maxLength / 2)) cut = maxLength;
      chunks.push(sentence.slice(0, cut).trim());
      sentence = sentence.slice(cut).trim();
    }
    if (sentence) chunks.push(sentence);
  }
  return chunks;
}
