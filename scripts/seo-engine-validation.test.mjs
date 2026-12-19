import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateRobotsRules,
  inspectJsonLd,
  inspectSitemapXml,
  parseHreflangRows,
} from "../src/lib/engines/seo-validation.mjs";

test("robots tester combines multiple agents in one group and applies the most specific path rule", () => {
  const robots = [
    "User-agent: Googlebot",
    "User-agent: Bingbot",
    "Disallow: /private",
    "Allow: /private/public",
    "",
    "User-agent: *",
    "Disallow: /",
  ].join("\n");
  assert.equal(evaluateRobotsRules(robots, "/private/account", "Googlebot").allowed, false);
  assert.equal(evaluateRobotsRules(robots, "/private/public/page", "Bingbot").allowed, true);
  assert.equal(evaluateRobotsRules(robots, "/public", "OtherBot").allowed, false);
});

test("robots tester respects the most specific agent group, wildcard and end anchor", () => {
  const robots = [
    "User-agent: Googlebot",
    "Disallow: /",
    "",
    "User-agent: Googlebot-Image",
    "Allow: /images/",
    "Disallow: /images/private$",
    "",
    "User-agent: *",
    "Disallow: /admin",
  ].join("\n");
  assert.equal(evaluateRobotsRules(robots, "/images/photo.png", "Googlebot-Image").allowed, true);
  assert.equal(evaluateRobotsRules(robots, "/images/private", "Googlebot-Image").allowed, false);
  assert.equal(evaluateRobotsRules(robots, "/images/private/child", "Googlebot-Image").allowed, true);
  assert.equal(evaluateRobotsRules(robots, "/admin", "OtherBot").allowed, false);
});

test("robots tester matches case-sensitive paths and allows on equal-specificity ties", () => {
  const robots = [
    "User-agent: *",
    "Disallow: /Private",
    "Allow: /Private",
  ].join("\n");
  assert.equal(evaluateRobotsRules(robots, "/Private", "ExampleBot").allowed, true);
  assert.equal(evaluateRobotsRules(robots, "/private", "ExampleBot").allowed, true);
});

test("sitemap validator accepts a namespaced urlset and decodes escaped URLs", () => {
  const result = inspectSitemapXml(
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    '<url><loc>https://envtools.store/blog/example?a=1&amp;b=2</loc><lastmod>2026-12-14</lastmod></url>' +
    '</urlset>',
  );
  assert.equal(result.valid, true);
  assert.equal(result.type, "urlset");
  assert.equal(result.urlCount, 1);
  assert.deepEqual(result.errors, []);
});

test("sitemap validator rejects non-HTTP URLs, duplicate locations and nested loc elements", () => {
  const result = inspectSitemapXml(
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    '<url><loc>ftp://envtools.store/file</loc></url>' +
    '<url><loc>https://envtools.store/</loc></url>' +
    '<url><loc>https://envtools.store/</loc></url>' +
    '<url><meta><loc>https://envtools.store/nested</loc></meta></url>' +
    '</urlset>',
  );
  assert.equal(result.valid, false);
  assert.equal(result.invalidUrlCount, 1);
  assert.equal(result.duplicateCount, 1);
  assert.ok(result.errors.some((message) => message.includes("direct loc")));
});

test("sitemap validator accepts sitemap indexes and rejects wrong namespaces or DTDs", () => {
  const validIndex = inspectSitemapXml(
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    '<sitemap><loc>https://envtools.store/sitemaps/sitemap-001.xml</loc></sitemap>' +
    '</sitemapindex>',
  );
  assert.equal(validIndex.valid, true);
  assert.equal(validIndex.type, "sitemapindex");
  const badNamespace = inspectSitemapXml('<urlset><url><loc>https://envtools.store/</loc></url></urlset>');
  assert.equal(badNamespace.valid, false);
  assert.ok(badNamespace.errors.some((message) => message.includes("namespace")));
  const dtd = inspectSitemapXml('<!DOCTYPE urlset [<!ENTITY x "y">]><urlset/>');
  assert.equal(dtd.valid, false);
});

test("JSON-LD validator requires a context and typed page entities", () => {
  const valid = inspectJsonLd('{"@context":"https://schema.org","@type":"WebSite","name":"enV"}');
  assert.equal(valid.validJson, true);
  assert.equal(valid.structureValid, true);
  assert.deepEqual(valid.types, ["WebSite"]);
  const missingType = inspectJsonLd('{"@context":"https://schema.org","name":"enV"}');
  assert.equal(missingType.structureValid, false);
  assert.ok(missingType.errors.some((message) => message.includes("@type")));
  const missingContext = inspectJsonLd('{"@type":"WebSite","name":"enV"}');
  assert.equal(missingContext.structureValid, false);
  const invalidJson = inspectJsonLd("{");
  assert.equal(invalidJson.validJson, false);
});

test("JSON-LD validator inherits @context into typed graph entities", () => {
  const result = inspectJsonLd({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "name": "chAs Technologies LLC" },
      { "@type": "WebSite", "name": "enV" },
    ],
  });
  assert.equal(result.structureValid, true);
  assert.deepEqual(result.types, ["Organization", "WebSite"]);
  assert.equal(result.nodeCount, 2);
});

test("hreflang parser validates BCP 47 tags and preserves commas inside URLs", () => {
  const result = parseHreflangRows(
    "en-US,https://envtools.store/en?next=a,b\nfr-FR,https://envtools.store/fr\nx-default,https://envtools.store/",
  );
  assert.equal(result.valid, true);
  assert.equal(result.entries[0].url, "https://envtools.store/en?next=a,b");
  assert.equal(result.entries[2].language, "x-default");
});

test("hreflang parser rejects duplicate locales, invalid tags and unsafe URLs", () => {
  const result = parseHreflangRows(
    "en-us,https://envtools.store/en\nEN-US,https://envtools.store/us\nnot_a_tag,https://envtools.store/x\nfr,https://user:pass@envtools.store/fr\nes,https://envtools.store/es#section",
  );
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((message) => message.includes("repeats hreflang")));
  assert.ok(result.errors.some((message) => message.includes("BCP 47")));
  assert.ok(result.errors.some((message) => message.includes("absolute HTTP(S)")));
});
