/**
 * The gate every file must pass before it goes anywhere near training: the "required rights, consent and provenance manifest"
 * (section K of the data-sources research, 28 Nov 2026) and its "automated ingestion rule", as code.
 *
 * A file is only let in when its manifest record says who made it, where it came from, under what licence, that the licence
 * allows training (and fine-tuning, and a commercial model), that no "NoAI" marker is set, that any person, property or voice in
 * it has a release, and that a named reviewer approved it. Anything missing, unknown or prohibited is refused, with the reason
 * in plain words. Nothing is guessed and nothing is looked up on the network: a person fills the record in, this checks it.
 *
 * This is guidance turned into a checklist, not legal advice. The research says so, and so does `training/README.md`.
 */

export const MEDIA_TYPES = ["image", "vector", "mesh", "pointcloud", "texture", "hdri", "animation", "motion", "audio", "video", "text", "geometry", "scientific_data"] as const;
export const YES_NO = ["yes", "no", "conditional", "unknown"] as const;
export const TRAINING_PERMISSIONS = ["explicit_yes", "cc0_pd", "cc_by_review", "contract_required", "prohibited", "unknown"] as const;
export const SHARE_ALIKE = ["yes", "no", "review"] as const;
export const TRI = ["true", "false", "unknown"] as const;
export const RELEASE = ["yes", "no", "not_applicable", "unknown"] as const;
export const REVIEW = ["pass", "fail", "pending"] as const;
export const PURPOSES = ["scene-understanding", "speech-commands", "voice-cloning", "identity-recognition"] as const;
export type Purpose = (typeof PURPOSES)[number];

/** Every field the research says a record must have before the file enters the pipeline. */
export const REQUIRED_FIELDS = [
  "asset_id", "source_platform", "source_item_id", "source_url", "download_url", "retrieved_at", "source_version", "media_type", "file_format", "sha256",
  "creator_or_rightsholder", "license_spdx", "license_url", "license_snapshot", "commercial_product_use", "raw_file_redistribution", "ai_training_permission",
  "fine_tuning_permission", "commercial_model_deployment", "share_alike_obligation", "noai_marker", "model_release", "property_release", "performer_voice_release",
  "privacy_review", "trademark_or_brand_review", "cultural_or_sensitive_content_review", "retention_and_deletion_terms", "approved_by", "approval_date",
] as const;
/** Fields that may be left empty (attribution is required in addition whenever the licence asks for it). */
export const OPTIONAL_FIELDS = ["attribution_text", "opt_out_or_takedown_contact", "notes", "contract_id", "purpose_consent"] as const;

export type RightsRecord = Record<(typeof REQUIRED_FIELDS)[number], string> & Partial<Record<"attribution_text" | "opt_out_or_takedown_contact" | "notes" | "contract_id", string>> & { purpose_consent?: string[] };

export type SourceStatus = "green" | "amber" | "discovery" | "contract" | "red";
export interface SourceEntry {
  number: number;
  name: string;
  slug: string;
  status: SourceStatus;
  raw_tag: string;
  scope?: string;
}
export interface SourcePolicy {
  snapshot: string;
  entries: readonly SourceEntry[];
  strictest_by_slug?: Readonly<Record<string, SourceStatus>>;
}

const RANK: Record<SourceStatus, number> = { green: 0, amber: 1, discovery: 2, contract: 3, red: 4 };

export const slugOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Finds the research entries for a platform name. Exact name first; otherwise a name that contains, or is contained in, an entry's
 * name (at least 5 letters, so "polyhaven.com" finds "POLY HAVEN"). When several entries match, the strictest one decides.
 */
export function lookupSource(policy: SourcePolicy, platform: string): { status: SourceStatus; entries: SourceEntry[] } | null {
  const slug = slugOf(platform);
  if (slug.length < 3) return null;
  let matches = policy.entries.filter((e) => e.slug === slug);
  if (matches.length === 0 && slug.length >= 5) matches = policy.entries.filter((e) => e.slug.length >= 5 && (e.slug.includes(slug) || slug.includes(e.slug)));
  if (matches.length === 0) return null;
  const status = matches.reduce<SourceStatus>((worst, e) => (RANK[e.status] > RANK[worst] ? e.status : worst), "green");
  return { status, entries: matches };
}

export interface GateOptions {
  /** The parsed `training/source-policy.json`. Without it the platform is not cross-checked (the record is still checked). */
  policy?: SourcePolicy;
  /** Ids of contracts that are signed and on file. A `contract_required` record passes only when its `contract_id` is in this list. */
  contracts?: readonly string[];
  /** Is the model going to be used commercially? Default true; that is the strict reading and the one to assume. */
  commercial?: boolean;
  /** What the file will be used to teach. Voice cloning and identity recognition need explicit consent for that purpose. */
  purpose?: Purpose;
}

export interface GateResult {
  ok: boolean;
  /** Why the file was refused, in plain words. Empty when `ok`. */
  reasons: string[];
  /** Things to know even though the file passed. */
  warnings: string[];
}

const isString = (v: unknown): v is string => typeof v === "string";
const blank = (v: unknown): boolean => !isString(v) || v.trim() === "";
const oneOf = <T extends string>(v: unknown, list: readonly T[]): v is T => isString(v) && (list as readonly string[]).includes(v);
const ISO = /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** Licences that ask for credit. A record under one of these needs an attribution text. */
const needsAttribution = (spdx: string): boolean => /^(CC-BY|ODbL|MIT|Apache|BSD|ISC|OFL)/i.test(spdx) || /\bBY\b/i.test(spdx);
const isNonCommercial = (spdx: string): boolean => /(^|[-_ ])NC([-_ ]|$)/i.test(spdx);
const isNoDerivatives = (spdx: string): boolean => /(^|[-_ ])ND([-_ ]|$)/i.test(spdx);

export function checkTrainingRecord(input: unknown, options: GateOptions = {}): GateResult {
  const reasons: string[] = [];
  const warnings: string[] = [];
  const commercial = options.commercial !== false;
  if (typeof input !== "object" || input === null || Array.isArray(input)) return { ok: false, reasons: ["The record is not an object."], warnings };
  const r = input as Record<string, unknown>;
  const label = isString(r.asset_id) && r.asset_id !== "" ? r.asset_id : "(no asset_id)";

  // 1. nothing may be missing
  const missing = REQUIRED_FIELDS.filter((f) => blank(r[f]));
  if (missing.length > 0) reasons.push(`Missing: ${missing.join(", ")}. Every field in the manifest must be filled in before a file enters the pipeline.`);

  const text = (f: string): string => (isString(r[f]) ? (r[f] as string).trim() : "");
  const spdx = text("license_spdx");
  const platform = text("source_platform");

  // 2. values must be from the allowed lists
  const enumChecks: Array<[string, readonly string[]]> = [
    ["media_type", MEDIA_TYPES], ["commercial_product_use", YES_NO], ["raw_file_redistribution", YES_NO], ["ai_training_permission", TRAINING_PERMISSIONS],
    ["fine_tuning_permission", TRAINING_PERMISSIONS], ["commercial_model_deployment", YES_NO], ["share_alike_obligation", SHARE_ALIKE], ["noai_marker", TRI],
    ["model_release", RELEASE], ["property_release", RELEASE], ["performer_voice_release", RELEASE], ["privacy_review", REVIEW], ["trademark_or_brand_review", REVIEW],
    ["cultural_or_sensitive_content_review", REVIEW],
  ];
  for (const [f, list] of enumChecks) if (!blank(r[f]) && !oneOf(r[f], list)) reasons.push(`${f} is "${text(f)}"; it must be one of ${list.join(", ")}.`);
  if (!blank(r.sha256) && !/^[0-9a-f]{64}$/.test(text("sha256"))) reasons.push("sha256 must be 64 lower-case hex characters (the hash of the exact downloaded bytes).");
  for (const f of ["retrieved_at", "approval_date"]) if (!blank(r[f]) && !ISO.test(text(f))) reasons.push(`${f} must be a UTC date or date-time such as 2026-11-28 or 2026-11-28T09:30:00Z.`);
  if (!blank(r.source_url) && !/^https?:\/\//i.test(text("source_url"))) reasons.push("source_url must be the canonical item page (a web address), not only a file path.");

  // 3. who made it and under what licence
  if (/^unknown$/i.test(text("creator_or_rightsholder"))) reasons.push("The creator or rights holder is unknown. Files with no known creator are refused.");
  if (/^unknown$/i.test(spdx)) reasons.push("The licence is unknown. Files with no known licence are refused.");
  if (spdx !== "" && needsAttribution(spdx) && blank(r.attribution_text)) reasons.push(`The licence (${spdx}) requires credit, so attribution_text must hold the exact notice to publish.`);

  // 4. the training decision (training and fine-tuning are separate decisions)
  const contractId = text("contract_id");
  for (const f of ["ai_training_permission", "fine_tuning_permission"]) {
    const v = text(f);
    if (v === "prohibited") reasons.push(`${f} is prohibited.`);
    else if (v === "unknown") reasons.push(`${f} is unknown. Unknown means no.`);
    else if (v === "contract_required") {
      if (contractId === "") reasons.push(`${f} needs a signed contract and none is recorded (contract_id).`);
      else if (!(options.contracts ?? []).includes(contractId)) reasons.push(`${f} needs a signed contract, and "${contractId}" is not in the list of contracts on file.`);
    } else if (v === "cc_by_review" && blank(r.attribution_text)) reasons.push(`${f} is cc_by_review, which needs an attribution text.`);
  }
  if (text("share_alike_obligation") === "review") reasons.push("The share-alike question is still marked review. Settle it (yes or no) with legal review before the file is used.");
  else if (text("share_alike_obligation") === "yes") warnings.push("Share-alike applies to this file; legal review of what that means for model weights and outputs is recommended.");

  // 5. commercial use
  if (commercial) {
    if (isNonCommercial(spdx)) reasons.push(`${spdx} is a non-commercial licence, which cannot be used for a commercial model.`);
    for (const f of ["commercial_product_use", "commercial_model_deployment"]) {
      if (text(f) === "no") reasons.push(`${f} is "no".`);
      else if (text(f) === "unknown") reasons.push(`${f} is unknown. Unknown means no.`);
      else if (text(f) === "conditional") warnings.push(`${f} is conditional; check the conditions in notes.`);
    }
  }
  if (isNoDerivatives(spdx)) reasons.push(`${spdx} forbids derivatives; training transforms the file, so it is refused.`);

  // 6. markers, people, brands
  if (text("noai_marker") === "true") reasons.push("A NoAI marker is set on this file.");
  else if (text("noai_marker") === "unknown") reasons.push("It is not known whether a NoAI marker is set. Check and record it.");
  for (const [f, what] of [["model_release", "a person's likeness"], ["property_release", "property"], ["performer_voice_release", "a performer's voice"]] as const) {
    if (text(f) === "no") reasons.push(`${f} is "no": there is no release for ${what}.`);
    else if (text(f) === "unknown") reasons.push(`${f} is unknown. A CC0 licence is not a release for ${what}; record yes, or not_applicable if none is in the file.`);
  }
  for (const f of ["privacy_review", "trademark_or_brand_review", "cultural_or_sensitive_content_review"]) {
    if (text(f) === "fail") reasons.push(`${f} failed.`);
    else if (text(f) === "pending") reasons.push(`${f} is still pending.`);
  }

  // 7. what it will be used for
  const purpose = options.purpose ?? "scene-understanding";
  if ((purpose === "voice-cloning" || purpose === "identity-recognition") && !(Array.isArray(r.purpose_consent) && (r.purpose_consent as unknown[]).includes(purpose))) {
    reasons.push(`This file may not be used for ${purpose}: its record does not list that purpose in purpose_consent. Contributor data is never used for it unless the consent explicitly covers it.`);
  }
  if (purpose === "speech-commands" && text("media_type") === "audio" && text("performer_voice_release") === "not_applicable") warnings.push("Audio of a human voice marked performer_voice_release = not_applicable; check that is true.");

  // 8. the platform the file came from
  if (options.policy && platform !== "") {
    const found = lookupSource(options.policy, platform);
    if (!found) reasons.push(`"${platform}" is not in the source policy (snapshot ${options.policy.snapshot}). Add it to the research and rebuild the policy first.`);
    else if (found.status === "red") reasons.push(`"${platform}" is red in the source policy (${found.entries.map((e) => e.raw_tag).join("; ")}): not a training source.`);
    else if (found.status === "discovery") reasons.push(`"${platform}" is only a place to search; it clears nothing. Record the underlying source and its licence.`);
    else if (found.status === "contract" && !((contractId !== "" && (options.contracts ?? []).includes(contractId)))) reasons.push(`"${platform}" is contract-only and no signed contract is on file for this record.`);
    else if (found.status === "amber") warnings.push(`"${platform}" is conditional in the source policy: this record is only valid because it is for one eligible item (${found.entries[0].raw_tag}).`);
  }

  return { ok: reasons.length === 0, reasons: reasons.map((x) => `${label}: ${x}`), warnings: warnings.map((x) => `${label}: ${x}`) };
}

export interface BatchResult {
  accepted: unknown[];
  rejected: Array<{ record: unknown; reasons: string[] }>;
  warnings: string[];
}

/** Checks many records. Duplicate asset ids are refused (the second one); the same bytes under two ids only warn. */
export function checkTrainingBatch(records: readonly unknown[], options: GateOptions = {}): BatchResult {
  const accepted: unknown[] = [];
  const rejected: BatchResult["rejected"] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  const hashes = new Map<string, string>();
  for (const record of records) {
    const result = checkTrainingRecord(record, options);
    const r = (typeof record === "object" && record !== null ? record : {}) as Record<string, unknown>;
    const id = isString(r.asset_id) ? r.asset_id : "";
    const reasons = [...result.reasons];
    if (id !== "") {
      if (ids.has(id)) reasons.push(`${id}: this asset_id is already used by an earlier record.`);
      ids.add(id);
    }
    const sha = isString(r.sha256) ? r.sha256 : "";
    if (sha !== "") {
      const other = hashes.get(sha);
      if (other !== undefined && other !== id) warnings.push(`${id || "(no asset_id)"}: the same bytes as ${other}. Keep one record per file.`);
      else hashes.set(sha, id);
    }
    warnings.push(...result.warnings);
    if (reasons.length === 0) accepted.push(record);
    else rejected.push({ record, reasons });
  }
  return { accepted, rejected, warnings };
}

/** The credit lines to publish with a model, one per distinct notice, with the licence link. */
export function attributionNotice(records: readonly unknown[]): string[] {
  const lines = new Set<string>();
  for (const record of records) {
    const r = record as Record<string, unknown>;
    if (isString(r.attribution_text) && r.attribution_text.trim() !== "") lines.add(`${r.attribution_text.trim()}${isString(r.license_url) && r.license_url !== "" ? ` (${r.license_url.trim()})` : ""}`);
  }
  return [...lines].sort();
}

/**
 * A file was withdrawn or found invalid. Returns the records that stay and which asset ids were actually in the pool; when any were,
 * `retrain` is true: a model that already learned from them has to be trained again without them, where the law or the licence requires.
 */
export function withdrawAssets(records: readonly unknown[], withdrawn: readonly string[]): { kept: unknown[]; removed: string[]; retrain: boolean } {
  const gone = new Set(withdrawn);
  const kept: unknown[] = [];
  const removed: string[] = [];
  for (const record of records) {
    const id = (record as Record<string, unknown>)?.asset_id;
    if (isString(id) && gone.has(id)) removed.push(id);
    else kept.push(record);
  }
  return { kept, removed, retrain: removed.length > 0 };
}
