import assert from "node:assert/strict";
import test from "node:test";
import { getToolsByCategory } from "@/lib/registry";
import {
  AI_MICRO_TOOL_CLUSTERS,
  AI_MICRO_TOOL_DISCOVERY,
  AI_MICRO_TOOL_IDS,
  AI_MICRO_TOOLS_HUB_DESCRIPTION,
  AI_MICRO_TOOLS_HUB_DIRECT_ANSWER,
} from "./ai-micro-tools-discovery.ts";

test("AI micro-tool SEO content maps one-to-one to all 28 catalog records", () => {
  const catalogIds = getToolsByCategory("ai").map((tool) => tool.id).sort();
  const contentIds = [...AI_MICRO_TOOL_IDS].sort();
  assert.equal(catalogIds.length, 28);
  assert.deepEqual(catalogIds, contentIds);
  assert.deepEqual(Object.keys(AI_MICRO_TOOL_DISCOVERY).sort(), contentIds);
});

test("AI micro-tool clusters cover every catalog record exactly once", () => {
  const clustered = AI_MICRO_TOOL_CLUSTERS.flatMap((cluster) => cluster.toolIds);
  assert.equal(clustered.length, AI_MICRO_TOOL_IDS.length);
  assert.equal(new Set(clustered).size, AI_MICRO_TOOL_IDS.length);
  assert.deepEqual([...clustered].sort(), [...AI_MICRO_TOOL_IDS].sort());
});

test("every AI micro-tool has a distinct search target and complete page guidance", () => {
  const keywords = new Set<string>();
  for (const id of AI_MICRO_TOOL_IDS) {
    const entry = AI_MICRO_TOOL_DISCOVERY[id];
    assert.ok(entry.primaryKeyword.trim(), id + " needs a primary keyword");
    assert.ok(!keywords.has(entry.primaryKeyword), "Duplicate primary keyword: " + entry.primaryKeyword);
    keywords.add(entry.primaryKeyword);
    assert.ok(entry.metaDescription.length >= 70 && entry.metaDescription.length <= 160, id + " meta description length");
    assert.ok(entry.directAnswer.length >= 70, id + " direct answer is too short");
    assert.ok(entry.howTo.length >= 2, id + " needs operating steps");
    assert.ok(entry.useCases.length >= 1, id + " needs a use case");
    assert.ok(entry.limitations.length >= 40, id + " needs limitations");
    assert.ok(entry.faqs.length >= 3, id + " needs FAQs");
    for (const related of entry.related) {
      assert.ok(Object.hasOwn(AI_MICRO_TOOL_DISCOVERY, related), id + " links to missing AI tool " + related);
      assert.notEqual(related, id, id + " must not link to itself");
    }
  }
});

test("AI micro-tool SEO copy avoids unverified free, offline and local-execution claims", () => {
  const strings = [
    AI_MICRO_TOOLS_HUB_DESCRIPTION,
    AI_MICRO_TOOLS_HUB_DIRECT_ANSWER,
    ...Object.values(AI_MICRO_TOOL_DISCOVERY).flatMap((entry) => [
      entry.metaDescription, entry.cardDescription, entry.directAnswer, entry.limitations,
      ...entry.howTo, ...entry.useCases,
      ...entry.faqs.flatMap((item) => [item.question, item.answer]),
    ]),
  ];
  assert.doesNotMatch(strings.join("\n"), /\bfree\b|\boffline\b|\blocal templates?\b|\bwithout an AI API\b|\bno account required\b|\bno sign[- ]?in required\b/iu);
});
