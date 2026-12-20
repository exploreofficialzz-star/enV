import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { getToolsByCategory } from "@/lib/registry.ts";
import {
  AI_MICRO_TOOL_IDS,
  AI_MICRO_TOOLS_CATEGORY,
  aiMicroToolContent,
  aiMicroToolFaqs,
  aiMicroToolGuide,
  aiMicroToolRelatedTools,
  aiMicroToolSearchTerms,
  aiMicroToolSeoDescription,
  aiMicroToolSeoTitle,
  aiMicroToolTier,
  assertAiMicroToolCoverage,
} from "@/lib/ai-micro-tools-discovery.ts";
import {
  aiMicroToolsCategorySchema,
  toolSchema,
  toolSeoDescription,
  toolSeoTitle,
} from "@/lib/seo-metadata.ts";

const tools = getToolsByCategory("ai");
const forbiddenClaims = /\b(?:free|offline|on-device|locally|local templates|without an AI API|no AI API)\b/i;

test("AI micro-tool discovery covers the exact 28-tool category inventory", () => {
  assert.equal(AI_MICRO_TOOL_IDS.length, 28);
  assert.equal(tools.length, 28);
  assertAiMicroToolCoverage(tools);
  assert.deepEqual(
    [...tools.map((tool) => tool.id)].sort(),
    [...AI_MICRO_TOOL_IDS].sort(),
  );
});

test("every AI micro-tool has unique search metadata and a useful direct answer", () => {
  const titles = new Set<string>();
  const primaryKeywords = new Set<string>();
  for (const tool of tools) {
    const copy = aiMicroToolContent(tool.id);
    assert.ok(copy, "Missing discovery content for " + tool.id);
    assert.ok(copy.directAnswer.split(/\s+/u).length >= 30, "Direct answer is too thin for " + tool.id);
    assert.ok(copy.summary.length >= 45, "Search description is too short for " + tool.id);
    assert.ok(copy.inputs.length > 12, "Missing input guidance for " + tool.id);
    assert.ok(copy.example.length > 40, "Missing practical example for " + tool.id);
    assert.ok(copy.limitation.length > 40, "Missing limitation for " + tool.id);
    assert.ok(copy.primaryKeyword.length > 4, "Missing primary keyword for " + tool.id);
    assert.ok(!titles.has(aiMicroToolSeoTitle(tool.id)), "Duplicate AI SEO title: " + tool.id);
    assert.ok(!primaryKeywords.has(copy.primaryKeyword), "Duplicate primary search intent: " + tool.id);
    titles.add(aiMicroToolSeoTitle(tool.id));
    primaryKeywords.add(copy.primaryKeyword);
    assert.ok(aiMicroToolSeoDescription(tool.id).length <= 160, "SEO description exceeds 160 characters: " + tool.id);
    assert.ok(aiMicroToolSearchTerms(tool.id).length >= 3, "Search term coverage is incomplete: " + tool.id);
    assert.ok(["A", "B", "C"].includes(aiMicroToolTier(tool.id)), "Missing prioritization tier: " + tool.id);
    assert.ok(!forbiddenClaims.test(copy.summary + " " + copy.directAnswer + " " + copy.limitation), "Unsupported free/offline/local claim in " + tool.id);
  }
});

test("each AI micro-tool has related existing tools and operation-specific guide content", () => {
  for (const tool of tools) {
    const related = aiMicroToolRelatedTools(tool, tools);
    const guide = aiMicroToolGuide(tool.id);
    assert.ok(related.length >= 2, "Expected at least two related tools for " + tool.id);
    assert.ok(related.every((candidate) => candidate.category === "ai"), "Related tool escaped the AI category for " + tool.id);
    assert.ok(guide, "Missing operation-specific guide for " + tool.id);
    assert.equal(guide.source, "operation-specific");
    assert.ok(guide.steps.length >= 4, "Incomplete usage steps for " + tool.id);
    assert.ok(aiMicroToolFaqs(tool.id).length >= 2, "Missing answer guidance for " + tool.id);
  }
});

test("category hub has complete list schema and direct factual answers", () => {
  assert.equal(AI_MICRO_TOOLS_CATEGORY.faqs.length, 5);
  assert.ok(!forbiddenClaims.test(
    AI_MICRO_TOOLS_CATEGORY.description + " " +
    AI_MICRO_TOOLS_CATEGORY.directAnswer + " " +
    AI_MICRO_TOOLS_CATEGORY.intro + " " +
    AI_MICRO_TOOLS_CATEGORY.faqs.map((faq) => faq.answer).join(" "),
  ));
  const schema = aiMicroToolsCategorySchema(AI_MICRO_TOOLS_CATEGORY.description, tools) as {
    "@graph": Array<Record<string, unknown>>;
  };
  const itemList = schema["@graph"].find((entry) => entry["@type"] === "CollectionPage")?.mainEntity as {
    itemListElement: Array<{ url: string }>;
  };
  assert.equal(itemList.itemListElement.length, 28);
  assert.equal(new Set(itemList.itemListElement.map((item) => item.url)).size, 28);
  assert.ok(!schema["@graph"].some((entry) => entry["@type"] === "FAQPage"), "Do not emit deprecated FAQ rich-result markup; keep answers visible in the page content.");
});

test("every AI tool page exposes WebApplication schema without retired FAQ markup and has a distinct title", () => {
  const titles = new Set<string>();
  for (const tool of tools) {
    const schema = toolSchema(tool) as { "@graph": Array<Record<string, unknown>> };
    assert.ok(schema["@graph"].some((entry) => entry["@type"] === "WebApplication"), "Missing WebApplication schema for " + tool.id);
    assert.ok(!schema["@graph"].some((entry) => entry["@type"] === "FAQPage"), "FAQ markup is intentionally omitted because Google retired FAQ rich results.");
    const title = toolSeoTitle(tool, tools);
    assert.ok(!titles.has(title), "Duplicate rendered page title: " + tool.id);
    titles.add(title);
    assert.ok(!forbiddenClaims.test(toolSeoDescription(tool, tools)), "Unsupported processing/access claim in SEO metadata for " + tool.id);
  }
});

test("AI tool cards and execution notices do not promise free, offline or local-only processing", () => {
  const sourceFiles = [
    "src/components/tools/tool-card.tsx",
    "src/components/tools/tool-shell.tsx",
    "src/components/engines/ai-engine.tsx",
    "apps/android/app/src/main/java/com/chastech/env/NativeAiToolForm.kt",
    "apps/android/app/src/main/java/com/chastech/env/NativeAiMicroEngine.kt",
    "apps/android/app/src/main/java/com/chastech/env/MainActivity.kt",
    "apps/android/app/src/main/java/com/chastech/env/data/AiMicroToolCopy.kt",
    "apps/android/app/src/main/java/com/chastech/env/data/NativeCatalogSearch.kt",
    "apps/ios/enV/CatalogCore.swift",
    "apps/ios/enV/NativeCatalogSearchEngine.swift",
    "apps/ios/enV/ToolViews.swift",
    "apps/ios/enV/ContentViews.swift",
  ];
  const renderedCopy = sourceFiles
    .map((path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8"))
    .join("\n");
  assert.doesNotMatch(
    renderedCopy,
    /Runs on this device with deterministic templates|Your text stays here|Native deterministic tools remain available offline|Runs locally with deterministic templates|This tool does not send your text to an AI service|using local templates|without an AI API|local\/native tool still works/i,
  );
  assert.match(
    readFileSync(new URL("../../src/components/tools/tool-card.tsx", import.meta.url), "utf8"),
    /tool\.category === "ai" \? aiMicroToolSummary\(tool\.id\)/,
    "All-tool and search cards must use reviewed AI micro-tool descriptions.",
  );
  const androidMain = readFileSync(new URL("../../apps/android/app/src/main/java/com/chastech/env/MainActivity.kt", import.meta.url), "utf8");
  assert.match(androidMain, /category\.equals\("ai", ignoreCase = true\)\) return displayDescription/, "Android AI descriptions must bypass generic offline labels.");
  assert.match(androidMain, /nativeOfflineSupported\(/, "AI micro-tools must not be counted as offline-native merely because their UI is native.");
  const androidSearch = readFileSync(new URL("../../apps/android/app/src/main/java/com/chastech/env/data/NativeCatalogSearch.kt", import.meta.url), "utf8");
  assert.match(androidSearch, /val reviewed = discoveryDescription\(\)/, "Android native search must index the reviewed AI description.");
  const iosCore = readFileSync(new URL("../../apps/ios/enV/CatalogCore.swift", import.meta.url), "utf8");
  assert.match(iosCore, /var discoveryDescription: String/, "iOS must expose a reviewed native discovery description.");
  assert.match(iosCore, /guard category\.lowercased\(\) != "ai" else \{ return false \}/, "iOS AI micro-tools must not inherit generic offline eligibility.");
  assert.match(iosCore, /name, discoveryDescription, category/, "iOS native search text must use the reviewed description.");
  const iosSearch = readFileSync(new URL("../../apps/ios/enV/NativeCatalogSearchEngine.swift", import.meta.url), "utf8");
  assert.match(iosSearch, /indexedTool\.discoveryDescription/, "iOS native search index must use the reviewed description.");
  const iosToolViews = readFileSync(new URL("../../apps/ios/enV/ToolViews.swift", import.meta.url), "utf8");
  assert.match(iosToolViews, /enVCharacterSpacedText\\(tool\\.discoveryDescription\\)/, "iOS tool cards and detail copy must use reviewed descriptions.");
  assert.doesNotMatch(iosToolViews, /enVCharacterSpacedText\\(tool\\.description\\)/, "iOS tool cards must not surface raw AI catalogue copy.");
});
