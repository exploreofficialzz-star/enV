import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { attributionNotice, checkTrainingBatch, checkTrainingRecord, lookupSource, MEDIA_TYPES, OPTIONAL_FIELDS, RELEASE, REQUIRED_FIELDS, REVIEW, slugOf, TRAINING_PERMISSIONS, withdrawAssets, YES_NO } from "./training-rights.ts";
import type { SourcePolicy } from "./training-rights.ts";

const root = new URL("../../../training/", import.meta.url);
const policy = JSON.parse(readFileSync(new URL("source-policy.json", root), "utf8")) as SourcePolicy & { counts: Record<string, number>; first_commercial_pool: string[] };
const schema = JSON.parse(readFileSync(new URL("rights-manifest.schema.json", root), "utf8")) as { required: string[]; properties: Record<string, { enum?: string[] }> };

/** A made-up record for tests only (the hash is not of any real file). */
const good = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  asset_id: "test-0001", source_platform: "Poly Haven", source_item_id: "test_item", source_url: "https://polyhaven.com/a/test_item", download_url: "https://example.invalid/test_item.png",
  retrieved_at: "2026-11-28T09:00:00Z", source_version: "2026-11-28", media_type: "texture", file_format: "png", sha256: "a".repeat(64), creator_or_rightsholder: "Test Creator",
  license_spdx: "CC0-1.0", license_url: "https://creativecommons.org/publicdomain/zero/1.0/", license_snapshot: "legal-ref-0001", commercial_product_use: "yes", raw_file_redistribution: "yes",
  ai_training_permission: "cc0_pd", fine_tuning_permission: "cc0_pd", commercial_model_deployment: "yes", share_alike_obligation: "no", noai_marker: "false", model_release: "not_applicable",
  property_release: "not_applicable", performer_voice_release: "not_applicable", privacy_review: "pass", trademark_or_brand_review: "pass", cultural_or_sensitive_content_review: "pass",
  retention_and_deletion_terms: "Keep until withdrawn.", approved_by: "Test Reviewer", approval_date: "2026-11-28", ...over,
});
const refused = (over: Record<string, unknown>, options = {}) => checkTrainingRecord(good(over), { policy, ...options });
const why = (r: { reasons: string[] }) => r.reasons.join(" | ");

test("a complete CC0 record from a green source passes with no reasons and no warnings", () => {
  const r = checkTrainingRecord(good(), { policy });
  assert.equal(r.ok, true, why(r));
  assert.deepEqual(r.reasons, []);
  assert.deepEqual(r.warnings, []);
});

test("anything missing is refused and every missing field is named", () => {
  const rec = good();
  delete rec.creator_or_rightsholder;
  delete rec.approved_by;
  rec.license_url = "  ";
  const r = checkTrainingRecord(rec, { policy });
  assert.equal(r.ok, false);
  assert.match(why(r), /Missing: .*license_url.*creator_or_rightsholder.*approved_by|Missing: (?=.*creator_or_rightsholder)(?=.*approved_by)(?=.*license_url)/);
  assert.equal(checkTrainingRecord(null).ok, false);
  assert.equal(checkTrainingRecord([]).ok, false);
  assert.equal(checkTrainingRecord("x").ok, false);
});

test("values outside the allowed lists, a bad hash and a bad date are refused", () => {
  assert.match(why(refused({ media_type: "painting" })), /media_type/);
  assert.match(why(refused({ ai_training_permission: "maybe" })), /ai_training_permission/);
  assert.match(why(refused({ sha256: "ABC" })), /sha256/);
  assert.match(why(refused({ sha256: "A".repeat(64) })), /sha256/, "upper-case hex is not the canonical form");
  assert.match(why(refused({ retrieved_at: "yesterday" })), /retrieved_at/);
  assert.match(why(refused({ source_url: "/tmp/file.png" })), /source_url/);
});

test("unknown creator or unknown licence is refused", () => {
  assert.match(why(refused({ creator_or_rightsholder: "Unknown" })), /creator or rights holder is unknown/);
  assert.match(why(refused({ license_spdx: "unknown" })), /licence is unknown/);
});

test("a licence that asks for credit needs an attribution text", () => {
  const by = { license_spdx: "CC-BY-4.0", ai_training_permission: "cc_by_review", fine_tuning_permission: "cc_by_review" };
  assert.match(why(refused(by)), /requires credit/);
  const ok = refused({ ...by, attribution_text: "Photo by Test Creator, CC BY 4.0" });
  assert.equal(ok.ok, true, why(ok));
  assert.equal(refused({ license_spdx: "MIT" }).ok, false);
  assert.equal(refused({ license_spdx: "CC0-1.0" }).ok, true);
});

test("prohibited and unknown training decisions are refused, and training and fine-tuning are judged separately", () => {
  assert.match(why(refused({ ai_training_permission: "prohibited" })), /ai_training_permission is prohibited/);
  assert.match(why(refused({ ai_training_permission: "unknown" })), /Unknown means no/);
  const split = refused({ fine_tuning_permission: "prohibited" });
  assert.equal(split.ok, false);
  assert.match(why(split), /fine_tuning_permission is prohibited/);
  assert.doesNotMatch(why(split), /ai_training_permission/);
});

test("contract_required passes only with a contract id that is on file", () => {
  const c = { ai_training_permission: "contract_required", fine_tuning_permission: "contract_required" };
  assert.match(why(refused(c)), /none is recorded/);
  assert.match(why(refused({ ...c, contract_id: "C-7" })), /not in the list of contracts on file/);
  assert.match(why(refused({ ...c, contract_id: "C-7" }, { contracts: ["C-9"] })), /not in the list/);
  assert.equal(refused({ ...c, contract_id: "C-7" }, { contracts: ["C-7"] }).ok, true);
});

test("non-commercial and no-derivatives licences are refused; only 'commercial: false' lets non-commercial through", () => {
  assert.match(why(refused({ license_spdx: "CC-BY-NC-4.0", attribution_text: "x" })), /non-commercial/);
  assert.match(why(refused({ license_spdx: "CC-BY-NC-SA-4.0", attribution_text: "x" })), /non-commercial/);
  assert.match(why(refused({ license_spdx: "CC-BY-ND-4.0", attribution_text: "x" })), /forbids derivatives/);
  const research = refused({ license_spdx: "CC-BY-NC-4.0", attribution_text: "x", commercial_product_use: "no", commercial_model_deployment: "no" }, { commercial: false });
  assert.equal(research.ok, true, why(research));
  assert.equal(refused({ commercial_model_deployment: "no" }).ok, false);
  assert.match(why(refused({ commercial_product_use: "unknown" })), /Unknown means no/);
  const conditional = refused({ commercial_product_use: "conditional" });
  assert.equal(conditional.ok, true);
  assert.equal(conditional.warnings.length, 1);
});

test("a NoAI marker that is set, or not known, is refused", () => {
  assert.match(why(refused({ noai_marker: "true" })), /NoAI marker is set/);
  assert.match(why(refused({ noai_marker: "unknown" })), /not known whether/);
});

test("people, property and voices: no release or an unknown one is refused; CC0 is not a release", () => {
  assert.match(why(refused({ model_release: "no" })), /no release for a person's likeness/);
  assert.match(why(refused({ property_release: "unknown" })), /CC0 licence is not a release/);
  assert.match(why(refused({ performer_voice_release: "unknown" })), /performer's voice/);
  assert.equal(refused({ model_release: "yes", performer_voice_release: "yes" }).ok, true);
});

test("reviews must all have passed", () => {
  assert.match(why(refused({ privacy_review: "pending" })), /privacy_review is still pending/);
  assert.match(why(refused({ trademark_or_brand_review: "fail" })), /trademark_or_brand_review failed/);
  assert.match(why(refused({ cultural_or_sensitive_content_review: "pending" })), /cultural/);
});

test("share-alike marked 'review' is refused until settled; 'yes' passes with a warning", () => {
  assert.match(why(refused({ share_alike_obligation: "review" })), /share-alike question is still marked review/);
  const yes = refused({ license_spdx: "CC-BY-SA-4.0", attribution_text: "x", ai_training_permission: "cc_by_review", fine_tuning_permission: "cc_by_review", share_alike_obligation: "yes" });
  assert.equal(yes.ok, true, why(yes));
  assert.ok(yes.warnings.some((w) => w.includes("Share-alike")));
});

test("voice cloning and identity recognition are refused unless the record's consent names that purpose", () => {
  const voice = { media_type: "audio", performer_voice_release: "yes", file_format: "wav" };
  assert.equal(refused(voice, { purpose: "speech-commands" }).ok, true);
  assert.match(why(refused(voice, { purpose: "voice-cloning" })), /may not be used for voice-cloning/);
  assert.match(why(refused({ ...voice, purpose_consent: ["identity-recognition"] }, { purpose: "voice-cloning" })), /voice-cloning/);
  assert.equal(refused({ ...voice, purpose_consent: ["voice-cloning"] }, { purpose: "voice-cloning" }).ok, true);
  assert.match(why(refused({}, { purpose: "identity-recognition" })), /identity-recognition/);
});

test("the platform is checked against the research: red, discovery-only, unknown and contract-only sources are refused", () => {
  assert.match(why(refused({ source_platform: "Pexels" })), /red in the source policy/);
  assert.match(why(refused({ source_platform: "Sonniss GDC Game Audio Bundles" })), /red/);
  assert.match(why(refused({ source_platform: "Hugging Face Datasets" })), /only a place to search/);
  assert.match(why(refused({ source_platform: "Some Brand New Site" })), /not in the source policy/);
  assert.match(why(refused({ source_platform: "Shutterstock Data Licensing" })), /contract-only/);
  const signed = { ai_training_permission: "contract_required", fine_tuning_permission: "contract_required", contract_id: "SS-2026-1" };
  assert.equal(refused({ source_platform: "Shutterstock Data Licensing", ...signed }, { contracts: ["SS-2026-1"] }).ok, true);
  const amber = refused({ source_platform: "Objaverse 1.0", license_spdx: "CC-BY-4.0", attribution_text: "x", ai_training_permission: "cc_by_review", fine_tuning_permission: "cc_by_review" });
  assert.equal(amber.ok, true, why(amber));
  assert.ok(amber.warnings.some((w) => w.includes("conditional")));
});

test("without a policy the record itself is still fully checked", () => {
  assert.equal(checkTrainingRecord(good({ source_platform: "Pexels" })).ok, true, "no policy given: not cross-checked");
  assert.equal(checkTrainingRecord(good({ noai_marker: "true" })).ok, false);
});

test("lookupSource: exact, contained and ambiguous names; the stricter listing wins when a source appears twice", () => {
  assert.equal(lookupSource(policy, "Poly Haven")!.status, "green");
  assert.equal(lookupSource(policy, "polyhaven.com")!.status, "green");
  assert.equal(lookupSource(policy, "Pexels")!.status, "red");
  assert.equal(lookupSource(policy, "BBC Sound Effects")!.status, "contract");
  assert.equal(lookupSource(policy, "no")!, null);
  assert.equal(lookupSource(policy, "zzzzzzzz"), null);
  assert.equal(slugOf("Poly Haven!"), "polyhaven");
  assert.equal(policy.strictest_by_slug!["sonnissgameaudiobundles"], "red");
});

test("the source policy built from the research has all 141 sources, in order, with sane statuses", () => {
  assert.equal(policy.snapshot, "28 November 2026");
  assert.equal(policy.entries.length, 141);
  assert.deepEqual(policy.entries.map((e) => e.number), Array.from({ length: 141 }, (_v, i) => i + 1));
  const counts = { green: 0, amber: 0, discovery: 0, contract: 0, red: 0 };
  for (const e of policy.entries) counts[e.status]++;
  assert.deepEqual(counts, policy.counts);
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), 141);
  const named = (n: string) => policy.entries.find((e) => e.name === n)!;
  assert.equal(named("UNSPLASH DATASET").status, "green");
  assert.equal(named("UNSPLASH STANDARD STOCK").status, "red");
  assert.equal(named("SHUTTERSTOCK DATA LICENSING").status, "contract");
  assert.equal(named("OPENSTREETMAP").status, "amber");
  assert.equal(named("COMMON CRAWL").status, "discovery");
  assert.equal(named("SKETCHFAB").status, "red");
  assert.equal(named("AMASS").status, "red");
  assert.equal(named("INATURALIST").status, "red", "'red by default; amber for a subset' takes the stricter reading");
  assert.equal(named("AMAZON BERKELEY OBJECTS (ABO)").status, "amber");
  assert.ok(policy.first_commercial_pool.length === 8 && policy.first_commercial_pool[0].includes("Unsplash"));
});

test("the JSON schema lists exactly the fields and allowed values the checker uses", () => {
  assert.deepEqual([...schema.required].sort(), [...REQUIRED_FIELDS].sort());
  for (const f of OPTIONAL_FIELDS) assert.ok(f in schema.properties, f);
  assert.deepEqual(Object.keys(schema.properties).sort(), [...REQUIRED_FIELDS, ...OPTIONAL_FIELDS, "opt_out_or_takedown_contact"].filter((v, i, a) => a.indexOf(v) === i).sort());
  assert.deepEqual(schema.properties.media_type.enum, [...MEDIA_TYPES]);
  assert.deepEqual(schema.properties.ai_training_permission.enum, [...TRAINING_PERMISSIONS]);
  assert.deepEqual(schema.properties.fine_tuning_permission.enum, [...TRAINING_PERMISSIONS]);
  assert.deepEqual(schema.properties.commercial_product_use.enum, [...YES_NO]);
  assert.deepEqual(schema.properties.model_release.enum, [...RELEASE]);
  assert.deepEqual(schema.properties.privacy_review.enum, [...REVIEW]);
});

test("a batch refuses a repeated asset_id, warns about the same bytes twice, and lists what was refused and why", () => {
  const a = good();
  const b = good({ asset_id: "test-0002", source_item_id: "other" });
  const dupId = good({ sha256: "b".repeat(64) });
  const bad = good({ asset_id: "test-0004", sha256: "c".repeat(64), noai_marker: "true" });
  const batch = checkTrainingBatch([a, b, dupId, bad], { policy });
  assert.equal(batch.accepted.length, 2);
  assert.equal(batch.rejected.length, 2);
  assert.ok(batch.rejected.some((r) => r.reasons.some((x) => x.includes("already used"))));
  assert.ok(batch.rejected.some((r) => r.reasons.some((x) => x.includes("NoAI"))));
  assert.ok(batch.warnings.some((w) => w.includes("same bytes as test-0001")));
});

test("attribution notices are deduplicated and carry the licence link; withdrawing a file says a retrain is due", () => {
  const recs = [good({ attribution_text: "Credit A" }), good({ asset_id: "t2", attribution_text: "Credit A" }), good({ asset_id: "t3", attribution_text: "Credit B", license_url: "https://example.invalid/l" })];
  assert.deepEqual(attributionNotice(recs), ["Credit A (https://creativecommons.org/publicdomain/zero/1.0/)", "Credit B (https://example.invalid/l)"]);
  const w = withdrawAssets(recs, ["t2", "not-in-pool"]);
  assert.equal(w.kept.length, 2);
  assert.deepEqual(w.removed, ["t2"]);
  assert.equal(w.retrain, true);
  assert.equal(withdrawAssets(recs, ["nope"]).retrain, false);
});
