import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_READING_PREFS,
  appendQuote,
  blocksToPlainText,
  buildAnnotationsMarkdown,
  clampPage,
  countAnnotations,
  extractAnnotations,
  loadReadingPosition,
  loadReadingPrefs,
  parseBlocks,
  parseInline,
  quoteMarkdown,
  readingPrefsStyle,
  recallPdfPage,
  rememberPdfPage,
  sanitizeReadingPrefs,
  saveReadingPosition,
  saveReadingPrefs,
  splitForSpeech,
  toggleHighlight,
  type KeyValueStorage,
} from "./reading.ts";

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}

test("reading preferences are clamped and unknown values fall back to defaults", () => {
  assert.deepEqual(sanitizeReadingPrefs(null), DEFAULT_READING_PREFS);
  assert.deepEqual(sanitizeReadingPrefs({ theme: "neon", font: 4, size: 400, lineHeight: -3, margin: "huge" }), {
    ...DEFAULT_READING_PREFS, size: 30, lineHeight: 1.3,
  });
  assert.equal(sanitizeReadingPrefs({ size: Number.NaN }).size, DEFAULT_READING_PREFS.size);
  assert.equal(sanitizeReadingPrefs({ theme: "night" }).theme, "night");
});

test("reading style exposes whole-pixel line height for ruled paper", () => {
  const style = readingPrefsStyle({ ...DEFAULT_READING_PREFS, size: 18, lineHeight: 1.65, font: "easy", margin: "wide" });
  assert.equal(style["--abook-size"], "18px");
  assert.equal(style["--abook-lh-px"], "30px");
  assert.equal(style["--abook-pad"], "40px");
  assert.equal(style["--abook-letter"], "0.02em");
});

test("preferences and reading position persist, and survive corrupt or blocked storage", () => {
  const storage = memoryStorage();
  assert.equal(saveReadingPrefs(storage, { ...DEFAULT_READING_PREFS, theme: "sepia", size: 20 }), true);
  assert.equal(loadReadingPrefs(storage).theme, "sepia");
  assert.equal(loadReadingPrefs(storage).size, 20);

  assert.deepEqual(loadReadingPosition(storage, "guest"), { noteId: null, mode: "write" });
  saveReadingPosition(storage, "guest", { noteId: "n1" });
  saveReadingPosition(storage, "guest", { mode: "read" });
  assert.deepEqual(loadReadingPosition(storage, "guest"), { noteId: "n1", mode: "read" });
  assert.deepEqual(loadReadingPosition(storage, "someone-else"), { noteId: null, mode: "write" });

  const corrupt = memoryStorage({ "env.abook.reading.prefs.v1": "{not json" });
  assert.deepEqual(loadReadingPrefs(corrupt), DEFAULT_READING_PREFS);

  const blocked: KeyValueStorage = {
    getItem: () => { throw new Error("denied"); },
    setItem: () => { throw new Error("quota"); },
    removeItem: () => { throw new Error("denied"); },
  };
  assert.deepEqual(loadReadingPrefs(blocked), DEFAULT_READING_PREFS);
  assert.equal(saveReadingPrefs(blocked, DEFAULT_READING_PREFS), false);
});

test("remembered PDF pages are bounded and validated", () => {
  const storage = memoryStorage();
  assert.equal(recallPdfPage(storage, "a"), 1);
  assert.equal(rememberPdfPage(storage, "a", 7), true);
  assert.equal(recallPdfPage(storage, "a"), 7);
  assert.equal(rememberPdfPage(storage, "a", 0), false);
  assert.equal(rememberPdfPage(storage, "a", 2.5), false);
  for (let index = 0; index < 260; index += 1) rememberPdfPage(storage, "pdf-" + index, index + 1);
  const stored = JSON.parse(storage.data.get("env.abook.reading.pdf-pages.v1") ?? "{}") as Record<string, number>;
  assert.ok(Object.keys(stored).length <= 200);
  assert.equal(recallPdfPage(storage, "pdf-259"), 260);
  assert.equal(recallPdfPage(storage, "pdf-0"), 1);
  assert.equal(clampPage(99, 10), 10);
  assert.equal(clampPage(-4, 10), 1);
  assert.equal(clampPage(3, 0), 1);
});

test("highlight toggling wraps, unwraps and ignores empty selections", () => {
  const body = "Read this carefully today.";
  const wrapped = toggleHighlight(body, 5, 20);
  assert.equal(wrapped.body, "Read ==this carefully== today.");
  assert.equal(wrapped.changed, true);

  const again = toggleHighlight(wrapped.body, 7, 21);
  assert.equal(again.body, body);

  const selfContained = toggleHighlight(wrapped.body, 5, 24);
  assert.equal(selfContained.body, body);

  assert.equal(toggleHighlight(body, 4, 4).changed, false);
  assert.equal(toggleHighlight(body, 4, 5).changed, false); // whitespace only
  assert.equal(toggleHighlight("a == b", 0, 6).body, "==a  b==");
});

test("multi-line highlights are wrapped per line so Markdown stays valid", () => {
  const edit = toggleHighlight("one\n\ntwo", 0, 8);
  assert.equal(edit.body, "==one==\n\n==two==");
});

test("quotes carry a source and page and append cleanly", () => {
  const quote = quoteMarkdown("First line\nwraps here.\n\nSecond paragraph.", { name: "My *Book*.pdf", page: 12 });
  assert.equal(quote, "> First line wraps here.\n>\n> Second paragraph.\n>\n> — *My Book.pdf, p. 12*");
  assert.equal(quoteMarkdown("   ", { page: 1 }), "");
  assert.equal(appendQuote("Notes", "> q"), "Notes\n\n> q\n");
  assert.equal(appendQuote("", "> q"), "> q\n");
  assert.equal(appendQuote("keep", ""), "keep");
});

test("annotations are extracted from highlights and quotes and exported as Markdown", () => {
  const body = [
    "Intro with ==a key idea== and ==second one==.",
    "",
    quoteMarkdown("Quoted passage.", { name: "Paper.pdf", page: 3 }),
    "",
    "```",
    "==not a highlight inside code==",
    "```",
    "a = b == c == d",
  ].join("\n");
  const found = extractAnnotations(body);
  assert.deepEqual(found.highlights, ["a key idea", "second one"]);
  assert.deepEqual(found.quotes, [{ text: "Quoted passage.", attribution: "Paper.pdf, p. 3" }]);
  assert.equal(countAnnotations(body), 3);

  const markdown = buildAnnotationsMarkdown({ title: "Reading log", notebook: "Study", body });
  assert.match(markdown, /^# Annotations — Reading log\n\nNotebook: Study\n\n## Highlights\n\n- a key idea\n- second one\n/);
  assert.match(markdown, /> Quoted passage\.\n>\n> — \*Paper\.pdf, p\. 3\*/);
  assert.match(buildAnnotationsMarkdown({ title: "", notebook: "", body: "plain" }), /_No highlights yet\._[\s\S]*_No quotes yet\._/);
});

test("markdown reading view parses blocks and never emits raw HTML or unsafe links", () => {
  const blocks = parseBlocks([
    "# Title",
    "Some **bold**, *italic*, ==marked== and `code`.",
    "",
    "- [x] done",
    "- [ ] todo",
    "",
    "1. first",
    "2. second",
    "",
    "> quoted",
    "",
    "---",
    "<script>alert(1)</script>",
  ].join("\n"));
  assert.deepEqual(blocks.map((block) => block.t), ["heading", "p", "ul", "ol", "quote", "hr", "p"]);
  const list = blocks[2];
  assert.ok(list && list.t === "ul");
  assert.deepEqual(list.items.map((item) => item.checked), [true, false]);
  const last = blocks[6];
  assert.ok(last && last.t === "p");
  assert.deepEqual(last.c, [{ t: "text", v: "<script>alert(1)</script>" }]);

  const links = parseInline("[ok](https://example.com) [bad](javascript:alert(1)) [mail](mailto:a@b.co)");
  assert.deepEqual(links.filter((node) => node.t === "link").map((node) => (node.t === "link" ? node.href : "")), ["https://example.com", "mailto:a@b.co"]);
  assert.ok(!JSON.stringify(links).includes('"href":"javascript'));

  assert.deepEqual(parseInline("snake_case_name stays"), [{ t: "text", v: "snake_case_name stays" }]);
  assert.equal(blocksToPlainText(parseBlocks("# Hi\n\nA ==b== **c**")), "Hi\n\nA b c");
});

test("markdown parsing stays bounded on hostile input", () => {
  const started = Date.now();
  parseBlocks("*".repeat(50_000));
  parseBlocks(("[a](" + "(".repeat(100)).repeat(300));
  parseBlocks(">".repeat(500) + " deep");
  assert.ok(Date.now() - started < 2000);
});

test("speech text is split into sentence-sized chunks", () => {
  assert.deepEqual(splitForSpeech("One. Two! Three?"), ["One.", "Two!", "Three?"]);
  assert.deepEqual(splitForSpeech("   "), []);
  const long = "word ".repeat(120);
  const chunks = splitForSpeech(long, 80);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 80));
  assert.equal(chunks.join(" ").replace(/\s+/g, " "), long.trim());
});
