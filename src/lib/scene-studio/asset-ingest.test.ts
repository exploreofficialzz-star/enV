import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { checkManifest } from "./assets.ts";
import type { AssetManifest } from "./assets.ts";
import { checkProvenance, manifestTextWithPack, planIngest, renderAsset, renderPack } from "./asset-ingest.ts";
import type { IngestItem, IngestRequest, Provenance } from "./asset-ingest.ts";
import { humanGlb } from "./glb-fixture.ts";
import type { HumanOptions } from "./glb-fixture.ts";

const MANIFEST_URL = new URL("../../../apps/shared/scene-studio/asset-manifest.json", import.meta.url);
const manifestText = readFileSync(MANIFEST_URL, "utf8");
const manifest = JSON.parse(manifestText) as AssetManifest;

const sha = (d: Uint8Array) => createHash("sha256").update(d).digest("hex");
const item = (id: string, o: HumanOptions = {}, tags = ["person", "rigged"]): IngestItem => {
  const data = humanGlb(o);
  return { data, sha256: sha(data), id, tags };
};
const request = (over: Partial<IngestRequest> = {}): IngestRequest => ({
  packId: "test-people",
  packName: "Test people",
  author: "Some Author",
  license: "CC0-1.0",
  sourceUrl: "https://example.org/pack",
  licenseProof: "https://example.org/pack/license",
  verifiedOn: "2026-11-30",
  sourceSlug: "kenneyassets",
  rightsStatus: "green",
  ingestedOn: "2026-11-30",
  ...over,
});

test("a good rigged human from a green source passes, and the pack, entry and record are complete", () => {
  const one = item("library/person_a");
  const r = planIngest(manifest, [one], request());
  assert.deepEqual(r.problems, []);
  assert.equal(r.pack?.status, "bundled");
  assert.equal(r.pack?.licenseProof, "https://example.org/pack/license");
  assert.equal(r.pack?.verifiedOn, "2026-11-30");
  assert.deepEqual(r.files, ["test-people/person_a.glb"]);
  const entry = r.pack?.assets[0];
  assert.deepEqual(entry, { id: "library/person_a", kind: "model", file: "test-people/person_a.glb", sha256: one.sha256, bytes: one.data.byteLength, tags: ["person", "rigged"], clips: ["Idle", "Walk", "Run"] });
  const rec = r.provenance[0] as Provenance;
  assert.equal(rec.asset, "library/person_a");
  assert.equal(rec.sha256, one.sha256);
  assert.equal(rec.rightsStatus, "green");
  assert.equal(rec.ingestedOn, "2026-11-30");
  assert.equal(rec.inspected.joints, 18);
  assert.deepEqual(rec.inspected.animations, ["CharacterArmature|Idle", "CharacterArmature|Walk", "CharacterArmature|Run"]);
  assert.equal(rec.signedOffBy, undefined);
  // the resulting manifest passes the same gate the build runs
  const problems = checkManifest(r.manifest as AssetManifest, { inspectFile: (p) => (p === "test-people/person_a.glb" ? { sha256: one.sha256, bytes: one.data.byteLength } : null) });
  assert.deepEqual(problems, []);
  assert.equal(manifest.packs.some((p) => p.id === "test-people"), false, "the input manifest is not changed");
});

test("rights: green passes; amber needs a named sign-off with a date and a note; red, contract, discovery and unknown are refused", () => {
  const go = (over: Partial<IngestRequest>) => planIngest(manifest, [item("library/person_a")], request(over)).problems.join(" | ");
  assert.equal(go({ rightsStatus: "green" }), "");
  assert.match(go({ rightsStatus: "amber" }), /amber.*sign/i);
  assert.match(go({ rightsStatus: "amber", signedOffBy: "Owner" }), /amber/);
  assert.match(go({ rightsStatus: "amber", signedOffBy: "Owner", signedOffOn: "2026-11-30" }), /amber/, "a note of what was checked is required too");
  assert.match(go({ rightsStatus: "amber", signedOffBy: " ", signedOffOn: "2026-11-30", rightsNote: "checked" }), /amber/);
  assert.match(go({ rightsStatus: "amber", signedOffBy: "Owner", signedOffOn: "yesterday", rightsNote: "checked" }), /amber/);
  assert.equal(go({ rightsStatus: "amber", signedOffBy: "Owner", signedOffOn: "2026-11-30", rightsNote: "Pack page says CC0" }), "");
  for (const status of ["red", "contract", "discovery"] as const) assert.match(go({ rightsStatus: status, signedOffBy: "Owner", signedOffOn: "2026-11-30", rightsNote: "x" }), new RegExp(`is ${status}`), `${status} cannot be signed off here`);
  assert.match(go({ rightsStatus: undefined }), /not in training\/source-policy\.json/);
  const rec = planIngest(manifest, [item("library/person_a")], request({ rightsStatus: "amber", signedOffBy: "Owner", signedOffOn: "2026-11-30", rightsNote: "Pack page says CC0" })).provenance[0];
  assert.equal(rec?.signedOffBy, "Owner");
  assert.equal(rec?.rightsNote, "Pack page says CC0");
});

test("the source policy agrees with what the gate assumes about the sources the project names", () => {
  const policy = JSON.parse(readFileSync(new URL("../../../training/source-policy.json", import.meta.url), "utf8")) as { strictest_by_slug: Record<string, string> };
  assert.equal(policy.strictest_by_slug.kenneyassets, "green");
  assert.equal(policy.strictest_by_slug.quaternius, "amber");
  assert.equal(policy.strictest_by_slug.khronosgltfsampleassets, "amber");
  for (const slug of ["mixamo", "sketchfab", "fab"]) if (slug in policy.strictest_by_slug) assert.ok(["red", "contract", "discovery"].includes(policy.strictest_by_slug[slug] as string), `${slug} must not be cleared`);
});

test("licence: on the allow-list, attribution when required, and the same as the pack's", () => {
  const go = (over: Partial<IngestRequest>, packId = "test-people") => planIngest(manifest, [item("library/person_a")], request({ ...over, packId })).problems.join(" | ");
  assert.match(go({ license: "GPL-3.0" }), /not on the allow-list/);
  assert.equal(go({ license: "PD-US-Gov" }), "", "US-government public-domain assets are explicitly allowed");
  assert.match(go({ license: "CC-BY-4.0" }), /requires attribution/);
  assert.equal(go({ license: "CC-BY-4.0", attribution: "Model by Someone (CC BY 4.0)" }), "");
  assert.match(go({ license: "CC-BY-4.0", attribution: "  " }), /requires attribution/);
  assert.match(go({ license: "CC-BY-4.0", attribution: "x" }, "kenney-audio"), /Files with a different licence go in their own pack/);
  const withCredit = planIngest(manifest, [item("library/person_a")], request({ license: "CC-BY-4.0", attribution: "Model by Someone (CC BY 4.0)" }));
  assert.equal(withCredit.pack?.attribution, "Model by Someone (CC BY 4.0)");
  assert.equal(planIngest(manifest, [item("library/person_a")], request()).pack?.attribution, undefined, "CC0 needs none");
});

test("the dates and links are claims a person makes: they must be present and real, and are never filled in", () => {
  const go = (over: Partial<IngestRequest>) => planIngest(manifest, [item("library/person_a")], request(over)).problems.join(" | ");
  assert.match(go({ verifiedOn: "" }), /verifiedOn/);
  assert.match(go({ verifiedOn: "2026-02-30" }), /verifiedOn/);
  assert.match(go({ verifiedOn: "30/11/2026" }), /verifiedOn/);
  assert.match(go({ ingestedOn: "soon" }), /ingestedOn/);
  assert.match(go({ sourceUrl: "http://example.org/pack" }), /sourceUrl/);
  assert.match(go({ sourceUrl: "pack.zip" }), /sourceUrl/);
  assert.match(go({ licenseProof: "" }), /licenseProof/);
  assert.match(go({ author: "  " }), /author/);
  assert.match(go({ packId: "Bad Pack" }), /Pack id/);
  assert.match(go({ packName: "" }), /give it a name/);
});

test("a file the app cannot load is refused, with the file's name in the message", () => {
  const r = planIngest(manifest, [item("library/person_a", { extensionsRequired: ["KHR_draco_mesh_compression"] })], request());
  assert.ok(r.problems.some((p) => p.startsWith("library/person_a:") && /Draco/.test(p)), r.problems.join(" | "));
  const web = planIngest(manifest, [item("library/person_a", { bufferUri: "https://example.com/x.bin" })], request());
  assert.ok(web.problems.some((p) => /never loads files from the internet/.test(p)));
  const garbage = planIngest(manifest, [{ data: new TextEncoder().encode("not a model, just words about one"), sha256: sha(new Uint8Array(1)), id: "library/person_a", tags: ["person"] }], request());
  assert.ok(garbage.problems.some((p) => /not a \.glb/.test(p)));
});

test("a model tagged as a person or rigged must have a skeleton and a clip; a non-humanoid skeleton and missing clips are warnings", () => {
  const stiff = planIngest(manifest, [item("library/person_a", { noSkin: true, clips: [] })], request());
  assert.ok(stiff.problems.some((p) => /no skeleton/.test(p)), stiff.problems.join(" | "));
  const frozen = planIngest(manifest, [item("library/person_a", { clips: [] })], request());
  assert.ok(frozen.problems.some((p) => /no animation clips.*T-pose/.test(p)), frozen.problems.join(" | "));
  const prop = planIngest(manifest, [item("library/crate_a", { noSkin: true, clips: [] }, ["crate", "prop"])], request());
  assert.deepEqual(prop.problems, [], "an untagged-as-person prop needs no skeleton");
  const spider = planIngest(manifest, [item("library/person_a", { joints: Array.from({ length: 20 }, (_, i) => `Bone${i}`) })], request());
  assert.ok(spider.warnings.some((w) => /do not look like a person's/.test(w)));
  assert.equal(spider.problems.length, 0);
  const partial = planIngest(manifest, [item("library/person_a")], request());
  assert.ok(partial.warnings.some((w) => /no clip for Wave, Talk, Swim, Fall, Sit; those play Idle instead/.test(w)), partial.warnings.join(" | "));
  const opaque = planIngest(manifest, [item("library/person_a", { clips: [["animation0", 1]] })], request());
  assert.ok(opaque.warnings.some((w) => /none of its clip names \(animation0\)/.test(w)));
  assert.equal(opaque.pack?.assets[0]?.clips, undefined, "no clips are promised in the manifest when none map");
});

test("ids: lower-case library names only, no duplicates in one import, none already taken by another pack", () => {
  assert.match(planIngest(manifest, [item("library/Person A")], request()).problems.join(" "), /must look like library/);
  assert.match(planIngest(manifest, [item("person_a")], request()).problems.join(" "), /must look like library/);
  assert.match(planIngest(manifest, [item("library/a_b"), item("library/a_b")], request()).problems.join(" "), /appears twice/);
  assert.match(planIngest(manifest, [item("library/tree_oak", {}, ["tree"])], request()).problems.join(" "), /already belongs to pack "quaternius-nature"/);
  assert.match(planIngest(manifest, [], request()).problems.join(" "), /No files/);
  assert.match(planIngest(manifest, [{ ...item("library/a_b"), sha256: "xyz" }], request()).problems.join(" "), /sha256/);
});

test("a planned pack becomes bundled only when the import covers every asset it lists; its tags are kept", () => {
  const characters = (over: Partial<IngestRequest> = {}) => request({ packId: "quaternius-characters", packName: undefined, author: "Quaternius", sourceSlug: "quaternius", rightsStatus: "amber", signedOffBy: "Owner", signedOffOn: "2026-11-30", rightsNote: "Pack page says CC0", ...over });
  const half = planIngest(manifest, [item("library/character_casual")], characters());
  assert.match(half.problems.join(" "), /also lists library\/character_officer, which have no file yet/);
  const both = planIngest(manifest, [item("library/character_casual", {}, ["ignored"]), item("library/character_officer", {}, ["ignored"])], characters());
  assert.deepEqual(both.problems, []);
  assert.equal(both.pack?.status, "bundled");
  assert.deepEqual(both.pack?.assets[0]?.tags, ["person", "casual", "rigged"], "the tags already in the manifest win");
  assert.deepEqual(both.pack?.assets[1]?.tags, ["person", "police", "uniform", "rigged"]);
  assert.equal(both.manifest?.packs.length, manifest.packs.length, "the planned pack was replaced, not duplicated");
  assert.equal(both.manifest?.packs.find((p) => p.id === "quaternius-nature")?.status, "planned", "other packs are untouched");
});

test("adding to a pack that is already bundled keeps its other files; replacing one swaps its hash", () => {
  const first = planIngest(manifest, [item("library/person_a")], request());
  const m1 = first.manifest as AssetManifest;
  const files = new Map<string, { sha256: string; bytes: number }>();
  const learn = (e: { file?: string; sha256?: string; bytes?: number }) => e.file && files.set(e.file, { sha256: e.sha256 as string, bytes: e.bytes as number });
  first.pack?.assets.forEach(learn);
  const env = { inspectFile: (p: string) => files.get(p) ?? null };
  const second = planIngest(m1, [item("library/person_b", { clips: [["Idle", 1], ["Walk", 1]] })], request(), env);
  assert.deepEqual(second.problems, []);
  assert.deepEqual(second.pack?.assets.map((a) => a.id), ["library/person_a", "library/person_b"]);
  const again = planIngest(m1, [item("library/person_a", { clips: [["Idle", 5]] })], request(), env);
  assert.deepEqual(again.problems, []);
  assert.equal(again.pack?.assets.length, 1);
  assert.notEqual(again.pack?.assets[0]?.sha256, first.pack?.assets[0]?.sha256);
  // a bundled file that has gone missing is caught through the caller's file check
  const lost = planIngest(m1, [item("library/person_b")], request(), { inspectFile: () => null });
  assert.match(lost.problems.join(" "), /is missing/);
});

test("provenance check: every bundled file needs a matching, rights-cleared record", () => {
  const plan = planIngest(manifest, [item("library/person_a")], request());
  const m = plan.manifest as AssetManifest;
  const good = plan.provenance[0] as Provenance;
  const check = (rec: Provenance | null) => checkProvenance(m, () => rec).map((p) => p.message).join(" | ");
  assert.equal(check(good), "");
  assert.match(check(null), /No provenance record/);
  assert.match(check({ ...good, sha256: "0".repeat(64) }), /different file/);
  assert.match(check({ ...good, asset: "library/other" }), /not this asset/);
  assert.match(check({ ...good, license: "MIT" }), /says MIT but the pack says CC0-1.0/);
  assert.match(check({ ...good, rightsStatus: "amber" }), /nobody has signed/);
  assert.equal(check({ ...good, rightsStatus: "amber", signedOffBy: "Owner", signedOffOn: "2026-11-30", rightsNote: "checked" }), "");
  assert.match(check({ ...good, rightsStatus: "red" }), /does not clear/);
  assert.match(check({ ...good, rightsStatus: "bogus" as Provenance["rightsStatus"] }), /Unknown rights status/);
  assert.match(check({ ...good, licenseProof: "page.html" }), /licenseProof/);
  assert.match(check({ ...good, verifiedOn: "" }), /verifiedOn/);
  assert.deepEqual(checkProvenance(manifest, () => null), [], "planned packs need no records");
});

// ---- manifest text ----------------------------------------------------------------------------------------------------------------

test("the real manifest: every pack renders back to exactly its own lines", () => {
  const lines = manifestText.split("\n");
  for (const pack of manifest.packs) {
    const start = lines.indexOf(`      "id": ${JSON.stringify(pack.id)},`) - 1;
    let end = start + 1;
    while (lines[end] !== "    }" && lines[end] !== "    },") end++;
    const original = lines.slice(start, end + 1).map((l) => l.replace(/,$/, (m) => (l === "    }," ? "" : m)));
    assert.deepEqual(renderPack(pack), original, pack.id);
  }
});

test("replacing a pack with itself changes nothing; replacing it with its bundled form changes only that pack", () => {
  for (const pack of manifest.packs) assert.equal(manifestTextWithPack(manifestText, pack), manifestText, pack.id);
  const plan = planIngest(manifest, [item("library/character_casual"), item("library/character_officer")], request({ packId: "quaternius-characters", packName: undefined, author: "Quaternius", sourceSlug: "quaternius", rightsStatus: "amber", signedOffBy: "Owner", signedOffOn: "2026-11-30", rightsNote: "x" }));
  assert.deepEqual(plan.problems, []);
  const text = manifestTextWithPack(manifestText, plan.pack as never) as string;
  assert.deepEqual(JSON.parse(text), plan.manifest);
  const before = manifestText.split("\n");
  const after = text.split("\n");
  const tail = (a: string[]) => a.slice(a.indexOf('      "id": "quaternius-nature",') - 1);
  assert.deepEqual(tail(after), tail(before), "everything after the replaced pack is byte-identical");
  assert.deepEqual(after.slice(0, 4), before.slice(0, 4));
  assert.match(text, /"status": "bundled"/);
  assert.match(text, /"licenseProof": "https:\/\/example\.org\/pack\/license"/);
});

test("a new pack is added at the end, leaving every earlier line as it was", () => {
  const plan = planIngest(manifest, [item("library/person_a")], request());
  const text = manifestTextWithPack(manifestText, plan.pack as never) as string;
  assert.deepEqual(JSON.parse(text), plan.manifest);
  const before = manifestText.split("\n");
  const after = text.split("\n");
  const lastPackEnd = before.lastIndexOf("    }");
  assert.deepEqual(after.slice(0, lastPackEnd), before.slice(0, lastPackEnd));
  assert.equal(after[lastPackEnd], "    },");
  assert.equal(text.endsWith(before.slice(lastPackEnd + 1).join("\n")), true, "the closing brackets are unchanged");
});

test("a manifest laid out some other way is not rewritten (the caller prints the pack instead)", () => {
  const compact = JSON.stringify(manifest);
  const plan = planIngest(manifest, [item("library/person_a")], request());
  assert.equal(manifestTextWithPack(compact, plan.pack as never), undefined);
  assert.equal(manifestTextWithPack("", plan.pack as never), undefined);
});

test("renderAsset keeps the field order and quotes awkward text safely", () => {
  assert.equal(renderAsset({ id: "library/a_b", kind: "model", tags: ["x"] }), '{ "id": "library/a_b", "kind": "model", "tags": ["x"] }');
  const line = renderAsset({ id: "library/a_b", kind: "model", file: "p/a_b.glb", sha256: "0".repeat(64), bytes: 12, tags: ['say "hi"', "back\\slash"], clips: ["Idle"] });
  assert.deepEqual(JSON.parse(line), { id: "library/a_b", kind: "model", file: "p/a_b.glb", sha256: "0".repeat(64), bytes: 12, tags: ['say "hi"', "back\\slash"], clips: ["Idle"] });
  assert.ok(line.indexOf('"file"') < line.indexOf('"sha256"') && line.indexOf('"sha256"') < line.indexOf('"bytes"') && line.indexOf('"bytes"') < line.indexOf('"tags"'));
});
