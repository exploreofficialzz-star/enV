import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { offlineAwareToolDescription } from "@/lib/offline/capabilities";
import {
  AI_MICRO_TOOL_CLUSTERS,
  AI_MICRO_TOOL_CORE_IDS,
  AI_MICRO_TOOL_HUB_DESCRIPTION,
  AI_MICRO_TOOL_HUB_TITLE,
  AI_MICRO_TOOL_IDS,
  AI_MICRO_TOOL_SEO_CONTENT,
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
  const androidAssist = readFileSync(new URL("../../../apps/android/app/src/main/java/com/chastech/env/NativeAiAssistPanel.kt", import.meta.url), "utf8");
  const androidActivity = readFileSync(new URL("../../../apps/android/app/src/main/java/com/chastech/env/MainActivity.kt", import.meta.url), "utf8");
  const iosCatalogCore = readFileSync(new URL("../../../apps/ios/enV/CatalogCore.swift", import.meta.url), "utf8");
  const androidCategoryCopy = readFileSync(new URL("../../../src/data/categories.ts", import.meta.url), "utf8");
  const catalogGenerator = readFileSync(new URL("../../../scripts/gen-catalog.mjs", import.meta.url), "utf8");
  const aiDocumentation = readme.split("## Optional AI features")[1]?.split("## Project structure")[0] ?? "";
  const categorySection = readme.split("## Category 20 — AI micro-tools")[1] ?? "";
  const categoryDocumentation = categorySection.split("\n## ")[0] ?? "";
  assert.doesNotMatch(aiDocumentation, /\bfree\b|\boffline\b|every deterministic tool works without it/i);
  assert.doesNotMatch(categoryDocumentation, /\bfree\b|\boffline\b|works without ai/i);
  assert.doesNotMatch(aiFeatures, /keeps working without AI/i);
  assert.doesNotMatch(androidForm, /remain available offline|runs locally with deterministic templates|does not send your text to an AI service|local\/native tool still works|native Kotlin → enV AI API/i);
  assert.doesNotMatch(androidCategoryCopy, /local templates|offline|free/i);
  assert.doesNotMatch(catalogGenerator.match(/\[.*?\"ai\".*?\]/g)?.join(" ") ?? "", /local templates|offline|without an AI API|free/i);
  assert.equal(offlineAwareToolDescription({ id: "ai-micro-tool-test", category: "ai", description: "Prepare a writing draft." }), "Prepare a writing draft.");
  assert.doesNotMatch(androidAssist, /keeps working without AI/i);
  assert.match(androidActivity, /category\.lowercase\(Locale\.ROOT\) != "ai"/);
  assert.match(iosCatalogCore, /category\.lowercased\(\) != "ai"/);
});
