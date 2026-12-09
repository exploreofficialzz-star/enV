import test from "node:test";
import assert from "node:assert/strict";
import { parseBrief, MAX_PROMPT_CHARS } from "./director-parse.ts";
import { checkBrief, emptyBrief, MAX_GENERATORS, MAX_SUBJECTS } from "./director-brief.ts";
import { hash01 } from "./particles.ts";

const subjectsOf = (p: string) => parseBrief(p).subjects.map((s) => `${s.name ?? s.noun}${s.count > 1 ? `x${s.count}` : ""}:${s.behaviour ?? "-"}${s.target ? `>${s.target}` : ""}`);

test("who does what, and who chases whom", () => {
  assert.deepEqual(subjectsOf("a girl chasing a dog through a rainy park, pencil style"), ["girl:chase>dog", "dog:run"]);
  assert.deepEqual(subjectsOf("a man and a woman walk down a street"), ["man:walk", "woman:walk"]);
  assert.deepEqual(subjectsOf("three red balls bounce on the ground"), ["ballx3:bounce"]);
  const b = parseBrief("two small green cubes roll across a beach at sunset");
  assert.equal(b.subjects[0].colour, "#4f9d5d");
  assert.equal(b.subjects[0].scale, 0.7);
  assert.equal(b.subjects[0].count, 2);
});

test("container words describe groups without becoming extra scene subjects", () => {
  const brief = parseBrief("a tower of five wooden crates collapses, slow zoom in, black and white comic, vertical");
  assert.deepEqual(brief.subjects.map((subject) => [subject.noun, subject.count, subject.behaviour]), [["crate", 5, "fall"]]);
  assert.equal(brief.look, "ink");
  assert.equal(brief.camera, "pushIn");
  assert.equal(brief.format, "vertical");
  const standalone = parseBrief("a tower collapses");
  assert.ok(standalone.subjects.some((subject) => subject.noun === "tower"), "a standalone tower remains a real subject");
});

test("names: given names become people, speech belongs to its speaker, and captions are switched on", () => {
  const b = parseBrief('Mia and Leo run through the snow at night. Mia says "Wait for me!"');
  assert.deepEqual(b.subjects.map((s) => [s.name, s.behaviour]), [["Mia", "run"], ["Leo", "run"]]);
  assert.deepEqual(b.speech, [{ speaker: "Mia", text: "Wait for me!" }]);
  assert.equal(b.sky, "night");
  assert.deepEqual(b.weather, ["snow"]);
  assert.equal(b.captions, true);
});

test("a name right after a noun belongs to that noun, with or without 'named'", () => {
  for (const text of ["my dog Max runs around the garden", "a dog named Max runs around the garden", "a dog called Max runs around the garden"]) {
    const b = parseBrief(text);
    assert.deepEqual(b.subjects.map((s) => [s.noun, s.name]), [["dog", "Max"]], text);
  }
});

test("natural-language prompts assign male and female voices to their named speakers", () => {
  const brief = parseBrief('Anna says "Hello there." Ben says "Hi there." Use a British female voice for Anna and a male voice for Ben.');
  assert.deepEqual(brief.speech.map((line) => [line.speaker, line.voice]), [["Anna", "british female"], ["Ben", "male"]]);
  assert.deepEqual(brief.subjects.map((subject) => subject.name ?? subject.noun), ["Anna", "Ben"], "voice direction words must not create phantom visual subjects");
  const global = parseBrief('The narrator says "Welcome." Use a female voice throughout the scene.');
  assert.equal(global.speech[0]?.voice, "female");
});

test("look words: the explicit look wins over a hint, wherever it is written", () => {
  assert.equal(parseBrief("a short lesson: graph of y = x^2, pencil style").look, "pencil");
  assert.equal(parseBrief("pencil sketch of a movie scene with a man").look, "pencil");
  assert.equal(parseBrief("a funny cartoon of a cat").look, "cartoon");
  assert.equal(parseBrief("a maths lesson: graph of y = x^2").look, "flat");
  assert.equal(parseBrief("a girl walks").look, "realistic");
  const stickFigure = parseBrief("a stick figure waves, line drawing");
  assert.equal(stickFigure.look, "line");
  assert.deepEqual(stickFigure.subjects.map((subject) => [subject.noun, subject.behaviour]), [["person", "wave"]]);
  assert.equal(parseBrief("a pencil art portrait").look, "pencil");
  assert.equal(parseBrief("a cross-hatched ink drawing").look, "ink");
  assert.equal(parseBrief("a 2D anime illustration").look, "cartoon");
  assert.equal(parseBrief("a watercolor landscape").look, "flat");
  assert.equal(parseBrief("a watercolor landscape").notes.some((n) => n.includes("dedicated watercolor")), true);
  assert.equal(parseBrief("a flat-canvas realistic illustration").dimension, "2d");
});

test("the first explicit art treatment wins when a prompt names conflicting looks", () => {
  const b = parseBrief("a 3D ink drawing with pencil shading of a house");
  assert.equal(b.dimension, "3d");
  assert.equal(b.look, "ink");
  assert.ok(b.notes.some((n) => n.includes("more than one art treatment")));
});

test("dimension phrases are read independently from artistic style", () => {
  const cases: [string, string, string][] = [
    ["a 1D graph of y = x^2 in pencil", "1d", "pencil"],
    ["a one-dimensional ink number line", "1d", "ink"],
    ["a single-axis cartoon diagram", "1d", "cartoon"],
    ["a 2D pencil sketch of a girl", "2d", "pencil"],
    ["a two-dimensional ink comic scene", "2d", "ink"],
    ["a flat-canvas realistic illustration", "2d", "realistic"],
    ["a 3D ink drawing of a house", "3d", "ink"],
    ["a three-dimensional pencil animation", "3d", "pencil"],
    ["a volumetric flat illustration", "3d", "flat"],
    ["a 2D scene with 3D-looking lighting", "2d", "realistic"],
    ["a 3D scene with a 2D title overlay", "3d", "realistic"],
  ];
  for (const [prompt, dimension, look] of cases) {
    const brief = parseBrief(prompt);
    assert.equal(brief.dimension, dimension, prompt);
    assert.equal(brief.look, look, prompt);
  }
});

test("charts stop where the numbers stop, so the style and length words after them still count", () => {
  const b = parseBrief("a bar chart of cats 4, dogs 7, birds 2, in pencil style, vertical video, 12 seconds");
  assert.deepEqual(b.generators, [{ kind: "chart", chart: "bar", labels: ["Cats", "Dogs", "Birds"], values: [4, 7, 2] }]);
  assert.equal(b.look, "pencil");
  assert.equal(b.format, "vertical");
  assert.equal(b.duration, 12);
  const none = parseBrief("a pie chart");
  assert.equal(none.generators.length, 1);
  assert.ok(none.notes.some((n) => n.includes("example numbers")));
});

test("lessons: graphs, number lines, titles and diagrams", () => {
  const b = parseBrief('title "Fractions", then a number line from -5 to 5 marking 0 and 3, then graph of y = x^2 - 3 from -4 to 4');
  assert.deepEqual(b.generators.map((g) => g.kind).sort(), ["graph", "numberLine", "title"]);
  const line = b.generators.find((g) => g.kind === "numberLine");
  assert.deepEqual(line && line.kind === "numberLine" ? [line.from, line.to, line.marks] : null, [-5, 5, [0, 3]]);
  const graph = b.generators.find((g) => g.kind === "graph");
  assert.ok(graph && graph.kind === "graph" && graph.xMin === -4 && graph.xMax === 4);
  const flow = parseBrief("a flowchart: sunlight, leaves, glucose, oxygen");
  assert.deepEqual(flow.generators, [{ kind: "diagram", diagram: "flowchart", items: ["Sunlight", "Leaves", "Glucose", "Oxygen"] }]);
});

test("place, weather, sky, camera and format each come from their own words", () => {
  const b = parseBrief("a boy walks in a foggy forest at sunset, aerial view, tiktok, 15 seconds");
  assert.equal(b.place, "forest");
  assert.equal(b.ground, "grass");
  assert.deepEqual(b.weather, ["fog"]);
  assert.equal(b.sky, "sunset");
  assert.equal(b.camera, "aerial");
  assert.equal(b.format, "vertical");
  assert.equal(b.duration, 15);
});

test("AI-supplied named skin tones use the human palette, not generic object colours", () => {
  const parsed = parseBrief("a girl walking");
  const subject = parsed.subjects[0];
  const checked = checkBrief({
    ...parsed,
    subjects: [{ ...subject, appearance: { skin: "dark", hair: "long", hairColor: "black", shirt: "red" } }],
  });
  assert.equal(checked.brief.subjects[0].appearance?.skin, "#6b4226");
  assert.equal(checked.brief.subjects[0].appearance?.hairColor, "#1f1f24");
  assert.equal(checked.brief.subjects[0].appearance?.shirt, "#d64545");
  assert.deepEqual(checked.issues.filter((issue) => issue.severity === "error"), []);
});

test("explicit human appearance words are carried into the checked Brief", () => {
  const b = parseBrief("a 2D pencil drawing of a dark-skinned girl with long black hair wearing a red dress");
  assert.notEqual(b.sky, "night", '"dark" in "dark-skinned" is not a night-time cue');
  assert.equal(b.subjects[0].appearance?.skin, "#6b4226");
  assert.equal(parseBrief("a girl walking on a dark night").sky, "night");
  assert.equal(b.subjects[0].appearance?.hair, "long");
  assert.equal(b.subjects[0].appearance?.hairColor, "#1f1f24");
  assert.equal(b.subjects[0].appearance?.shirt, "#d64545");
  assert.equal(b.subjects[0].appearance?.pants, "#d64545");
  const checked = checkBrief(JSON.parse(JSON.stringify(b)));
  assert.deepEqual(checked.issues.filter((i) => i.severity === "error"), []);
  assert.deepEqual(checked.brief.subjects[0].appearance, b.subjects[0].appearance);
});

test("upper and lower clothing colours are both extracted from one person's description", () => {
  const b = parseBrief("a woman with long black hair wearing a red shirt and blue trousers");
  assert.equal(b.subjects[0].appearance?.shirt, "#d64545");
  assert.equal(b.subjects[0].appearance?.pants, "#3f7fd9");
});

test("one person's appearance does not leak onto the next described person", () => {
  const b = parseBrief("a girl with long black hair wearing a red shirt and a boy with short brown hair wearing a blue jacket");
  assert.equal(b.subjects[0].appearance?.hair, "long");
  assert.equal(b.subjects[0].appearance?.hairColor, "#1f1f24");
  assert.equal(b.subjects[0].appearance?.shirt, "#d64545");
  assert.equal(b.subjects[0].appearance?.pants, undefined);
  assert.equal(b.subjects[1].appearance?.hair, "short");
  assert.equal(b.subjects[1].appearance?.hairColor, "#2b2118");
  assert.equal(b.subjects[1].appearance?.shirt, "#3f7fd9");
});

test("an empty or meaningless description gets a friendly starting scene and a note, never a crash", () => {
  for (const text of ["", "   ", "asdf qwerty", "!!!???", "🙂🙂🙂"]) {
    const b = parseBrief(text);
    assert.ok(Array.isArray(b.subjects) && Array.isArray(b.notes), JSON.stringify(text));
  }
  const b = parseBrief("asdf qwerty");
  assert.equal(b.subjects.length, 1);
  assert.ok(b.notes.some((n) => n.includes("did not recognise")));
});

test("long and hostile input is cut down and still parses", () => {
  const long = `a girl walks ${"and a dog runs ".repeat(400)}`;
  const b = parseBrief(long);
  assert.ok(long.length > MAX_PROMPT_CHARS);
  assert.ok(b.notes.some((n) => n.includes("first")));
  assert.ok(b.subjects.length <= MAX_SUBJECTS);
  const many = parseBrief(Array.from({ length: 20 }, (_v, i) => `graph of y = ${i}x`).join(", then "));
  assert.ok(many.generators.length <= MAX_GENERATORS);
  assert.ok(parseBrief("a ball ".repeat(300)).subjects.every((s) => s.count <= 12));
  // a typed "§" is the parser's own marker for set-aside speech: it must not be taken for one
  assert.deepEqual(parseBrief("a girl §0 walks §§ 5 \u0000 and \"\"").subjects.map((s) => s.noun), ["girl"]);
});

test("anything a person could type gives a Brief that checkBrief accepts unchanged", () => {
  const alphabet = ["a", "the", "girl", "dog", "ball", "chasing", "rain", "park", "pencil", "\"hi\"", "3", "red", "-", "y = x^2", "graph", "of", "chart", "Mia", "says", ",", ".", "seconds", "10", "at", "night", ":", "from", "to"];
  let k = 0;
  for (let n = 0; n < 400; n++) {
    const words: string[] = [];
    const length = 1 + Math.floor(hash01(5, k++, 1) * 14);
    for (let w = 0; w < length; w++) words.push(alphabet[Math.floor(hash01(5, k++, 2) * alphabet.length)]);
    const text = words.join(" ");
    const brief = parseBrief(text);
    const checked = checkBrief(JSON.parse(JSON.stringify(brief)));
    assert.deepEqual(checked.issues.filter((i) => i.severity === "error"), [], text);
    assert.deepEqual(checked.brief.subjects, brief.subjects, text);
    assert.deepEqual(checked.brief.generators, brief.generators, text);
  }
});

test("checkBrief repairs a model's answer and says what it changed", () => {
  const bad = checkBrief({ look: "watercolour", format: "huge", duration: 9999, subjects: [{ noun: "spaceship", count: 2 }, { noun: "girl", count: 50, behaviour: "dance" }], weather: ["rain", "hail"], speech: [{ speaker: "girl", text: "x".repeat(900) }] });
  assert.equal(bad.brief.look, "realistic");
  assert.equal(bad.brief.duration, 120);
  assert.deepEqual(bad.brief.subjects.map((s) => s.noun), ["girl"]);
  assert.equal(bad.brief.subjects[0].count, 12);
  assert.deepEqual(bad.brief.weather, ["rain"]);
  assert.ok(bad.brief.speech[0].text.length <= 240);
  assert.ok(bad.issues.length >= 4);
  assert.ok(bad.issues.every((i) => i.fix.length > 0 && i.message.length > 0));
  const notObject = checkBrief("hello");
  assert.equal(notObject.issues[0].severity, "error");
  assert.deepEqual(checkBrief(emptyBrief()).issues, []);
});
