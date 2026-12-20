import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AI_MICRO_TOOL_CLUSTERS,
  AI_MICRO_TOOL_CORE_IDS,
  AI_MICRO_TOOL_HUB_DESCRIPTION,
  AI_MICRO_TOOL_HUB_TITLE,
  AI_MICRO_TOOL_IDS,
  AI_MICRO_TOOL_SEO_CONTENT,
  getAiMicroToolSeoContent,
  getAiMicroToolResearchTarget,
  getAiMicroToolIndexPolicy,
  isAiMicroToolIndexable,
} from "./micro-tools-seo.ts";

const expectedIds = [
  "alt-text-generator", "prompt-improver", "content-brief-generator", "blog-outline-generator",
  "resume-bullet-generator", "faq-generator", "prompt-generator", "meta-description-generator",
  "meeting-action-items", "feature-benefit-generator", "ai-meeting-agenda-generator", "pros-cons-generator",
  "youtube-title-helper", "product-title-generator", "youtube-description-helper", "social-hook-generator",
  "rewrite-helper", "call-to-action-generator", "product-description-generator", "ad-copy-generator",
  "email-generator", "bio-generator", "caption-generator", "shorten-helper", "expand-helper",
  "tiktok-caption-helper", "title-generator", "idea-generator",
];

test("the SEO directory preserves the 28 research-paper tool records", () => {
  assert.equal(AI_MICRO_TOOL_IDS.length, 28);
  assert.deepEqual([...AI_MICRO_TOOL_IDS].sort(), [...expectedIds].sort());
  assert.deepEqual(Object.keys(AI_MICRO_TOOL_SEO_CONTENT).sort(), [...expectedIds].sort());
});

test("the seven clusters cover every tool exactly once", () => {
  assert.equal(AI_MICRO_TOOL_CLUSTERS.length, 7);
  const grouped = AI_MICRO_TOOL_CLUSTERS.flatMap((cluster) => cluster.tools);
  assert.equal(grouped.length, 28);
  assert.equal(new Set(grouped).size, 28);
  assert.deepEqual([...grouped].sort(), [...expectedIds].sort());
});

test("priority tiers and core workflow match the research-paper counts", () => {
  const counts: Record<"A" | "B" | "C", number> = { A: 0, B: 0, C: 0 };
  for (const item of Object.values(AI_MICRO_TOOL_SEO_CONTENT)) counts[item.tier] += 1;
  assert.deepEqual(counts, { A: 8, B: 15, C: 5 });
  assert.equal(AI_MICRO_TOOL_CORE_IDS.length, 8);
  for (const id of AI_MICRO_TOOL_CORE_IDS) assert.equal(AI_MICRO_TOOL_SEO_CONTENT[id].tier, "A");
});

test("Tier A and B pages contain complete, tool-specific guidance", () => {
  for (const [id, page] of Object.entries(AI_MICRO_TOOL_SEO_CONTENT)) {
    assert.ok(page.seoTitle.trim(), id + ": SEO title");
    assert.ok(page.seoDescription.length >= 70 && page.seoDescription.length <= 200, id + ": SEO description");
    assert.ok(page.intro.trim(), id + ": introduction");
    assert.ok(page.directAnswer.trim(), id + ": direct answer");
    assert.ok(page.howTo.length >= 3, id + ": usage steps");
    assert.ok(page.capabilities.length >= 2, id + ": supported capabilities");
    assert.ok(page.limitations.length >= 2, id + ": limitations");
    assert.ok(page.processing.trim(), id + ": processing and access disclosure");
    assert.ok(page.faqs.length >= (page.tier === "A" ? 4 : 2), id + ": FAQs");
    for (const related of page.related) assert.ok(AI_MICRO_TOOL_IDS.includes(related), id + ": related link " + related);
  }
});

function countWords(value: string): number {
  return (value.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

test("research targets, use cases, examples and category links cover all 28 tools", () => {
  for (const id of AI_MICRO_TOOL_IDS) {
    const page = getAiMicroToolSeoContent(id);
    const target = getAiMicroToolResearchTarget(id);
    assert.ok(page, id + ": enriched content exists");
    assert.ok(target, id + ": research target exists");
    assert.ok(target.primaryKeyword.trim(), id + ": primary keyword");
    assert.ok(target.supportingKeywords.length >= 2, id + ": supporting keywords");
    assert.ok(page.useCases && page.useCases.length >= 3, id + ": contextual use cases");
    assert.ok(page.relatedCategoryLinks && page.relatedCategoryLinks.length >= 2, id + ": contextual category links");
    if (page.tier !== "C") assert.ok(page.examples && page.examples.length >= 1, id + ": worked example");
    for (const link of page.relatedCategoryLinks ?? []) assert.match(link.href, /^\/tools\/[a-z-]+$/);
  }
});

test("Tier A and B detail content meets the research depth ranges", () => {
  for (const id of AI_MICRO_TOOL_IDS) {
    const page = getAiMicroToolSeoContent(id)!;
    if (page.tier === "C") continue;
    const intro = countWords(page.intro);
    const directAnswer = countWords(page.directAnswer);
    const howTo = countWords(page.howTo.join(" "));
    const capabilities = countWords(page.capabilities.join(" "));
    const useCases = countWords([...(page.useCases ?? []), page.useCaseNote ?? ""].join(" "));
    const limitations = countWords(page.limitations.join(" "));
    const processing = countWords(page.processing);
    const examples = page.examples?.length ?? 0;
    assert.ok(intro >= 80 && intro <= 120, id + ": introduction words " + intro);
    assert.ok(directAnswer >= 30 && directAnswer <= 70, id + ": direct answer words " + directAnswer);
    assert.ok(howTo >= (page.tier === "A" ? 100 : 70) && howTo <= 180, id + ": how-to words " + howTo);
    assert.ok(capabilities >= (page.tier === "A" ? 100 : 80) && capabilities <= 200, id + ": capabilities words " + capabilities);
    assert.ok(useCases >= 85 && useCases <= 150, id + ": use-case words " + useCases);
    assert.ok(limitations >= 60 && limitations <= 130, id + ": limitation words " + limitations);
    assert.ok(processing >= 45 && processing <= 90, id + ": processing disclosure words " + processing);
    assert.ok(examples >= (page.tier === "A" ? 2 : 1) && examples <= (page.tier === "A" ? 3 : 2), id + ": example count " + examples);
  }
});

test("Tier C has no independent index page and its companion/canonical destinations are explicit", () => {
  const tierC = AI_MICRO_TOOL_IDS.filter((id) => AI_MICRO_TOOL_SEO_CONTENT[id].tier === "C");
  assert.deepEqual([...tierC].sort(), ["expand-helper", "idea-generator", "shorten-helper", "tiktok-caption-helper", "title-generator"].sort());
  assert.equal(AI_MICRO_TOOL_IDS.filter(isAiMicroToolIndexable).length, 23);
  for (const id of tierC) assert.equal(isAiMicroToolIndexable(id), false, id + ": Tier C must remain hub-led");
  assert.equal(getAiMicroToolIndexPolicy("tiktok-caption-helper").canonicalToolId, "caption-generator");
  assert.deepEqual(getAiMicroToolIndexPolicy("shorten-helper").companionToolIds, ["rewrite-helper"]);
  assert.deepEqual(getAiMicroToolIndexPolicy("expand-helper").companionToolIds, ["rewrite-helper"]);
  assert.deepEqual(getAiMicroToolIndexPolicy("title-generator").companionToolIds, ["youtube-title-helper", "product-title-generator", "blog-outline-generator"]);
  assert.deepEqual(getAiMicroToolIndexPolicy("idea-generator").companionToolIds, ["prompt-generator", "content-brief-generator"]);
});

test("AI-tool marketing copy does not promise free access or offline execution", () => {
  const publicCopy = [
    AI_MICRO_TOOL_HUB_TITLE,
    AI_MICRO_TOOL_HUB_DESCRIPTION,
    ...AI_MICRO_TOOL_CLUSTERS.flatMap((cluster) => [cluster.title, cluster.description]),
    ...Object.values(AI_MICRO_TOOL_SEO_CONTENT).flatMap((page) => [
      page.seoTitle, page.seoDescription, page.intro, page.directAnswer, ...page.howTo,
      ...page.capabilities, ...page.limitations, page.processing,
      ...page.faqs.flatMap((faq) => [faq.question, faq.answer]),
    ]),
  ].join(" ");
  assert.doesNotMatch(publicCopy, /\bfree\b|\boffline\b|works? without ai|available without ai|local templates/i);
});

test("the website, Android copy and AI documentation do not imply free or offline AI access", () => {
  const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
  const aiFeatures = readFileSync(new URL("./features.ts", import.meta.url), "utf8");
  const androidForm = readFileSync(new URL("../../../apps/android/app/src/main/java/com/chastech/env/NativeAiToolForm.kt", import.meta.url), "utf8");
  const androidReadme = readFileSync(new URL("../../../apps/android/README.md", import.meta.url), "utf8");
  const iosReadme = readFileSync(new URL("../../../apps/ios/README.md", import.meta.url), "utf8");
  const androidAssist = readFileSync(new URL("../../../apps/android/app/src/main/java/com/chastech/env/NativeAiAssistPanel.kt", import.meta.url), "utf8");
  const androidActivity = readFileSync(new URL("../../../apps/android/app/src/main/java/com/chastech/env/MainActivity.kt", import.meta.url), "utf8");
  const iosCatalogCore = readFileSync(new URL("../../../apps/ios/enV/CatalogCore.swift", import.meta.url), "utf8");
  const androidCategoryCopy = readFileSync(new URL("../../../src/data/categories.ts", import.meta.url), "utf8");
  const catalogGenerator = readFileSync(new URL("../../../scripts/gen-catalog.mjs", import.meta.url), "utf8");
  const offlineCapabilities = readFileSync(new URL("../offline/capabilities.ts", import.meta.url), "utf8");
  const aiDocumentation = readme.split("## Optional AI features")[1]?.split("## Project structure")[0] ?? "";
  const categorySection = readme.split("## Category 20 — AI micro-tools")[1] ?? "";
  const categoryDocumentation = categorySection.split("\n## ")[0] ?? "";
  assert.doesNotMatch(aiDocumentation, /\bfree\b|\boffline\b|every deterministic tool works without it/i);
  assert.doesNotMatch(categoryDocumentation, /\bfree\b|\boffline\b|works without ai/i);
  assert.doesNotMatch(aiFeatures, /keeps working without AI/i);
  assert.doesNotMatch(androidForm, /remain available offline|runs locally with deterministic templates|does not send your text to an AI service|local\/native tool still works|native Kotlin → enV AI API/i);
  assert.doesNotMatch(androidReadme + iosReadme, /deterministic AI micro-tools|AI micro-tools[^\n]*offline|offline[^\n]*AI micro-tools/i);
  assert.doesNotMatch(androidCategoryCopy, /local templates|offline|free/i);
  assert.doesNotMatch(catalogGenerator.match(/\[.*?\"ai\".*?\]/g)?.join(" ") ?? "", /local templates|offline|without an AI API|free/i);
  assert.match(offlineCapabilities, /tool\.category === "ai" \|\| !isOfflineLocalTool\(tool\.id\)/);
  assert.doesNotMatch(androidAssist, /keeps working without AI/i);
  assert.match(androidActivity, /category\.lowercase\(Locale\.ROOT\) != "ai"/);
  assert.match(iosCatalogCore, /category\.lowercased\(\) != "ai"/);
});
