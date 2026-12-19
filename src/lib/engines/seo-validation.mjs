/** @typedef {{ directive: "allow" | "disallow", pattern: string }} RobotsRule */
/** @typedef {{ agents: string[], rules: RobotsRule[] }} RobotsGroup */
/** @typedef {{ name: string, localName: string, namespace: string, text: string, children: XmlNode[] }} XmlNode */
/** @typedef {{ root: XmlNode | null, errors: string[] }} ParsedXml */

/** @type {string} */
const SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9";

/** @param {string} value @returns {URL | null} */
function absoluteHttpUrl(value) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname || url.username || url.password || url.hash) return null;
    return url;
  } catch { return null; }
}

/** @param {string} pattern @param {string} target @returns {boolean} */
function robotsPatternMatches(pattern, target) {
  if (!pattern) return false;
  const anchoredAtEnd = pattern.endsWith("$");
  const source = anchoredAtEnd ? pattern.slice(0, -1) : pattern;
  const escaped = source.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&").replace(/\\\*/g, ".*");
  try { return new RegExp("^" + escaped + (anchoredAtEnd ? "$" : "")).test(target); }
  catch { return false; }
}

/** @param {string} robotsText @param {string} requestedPath @param {string} [userAgent] */
export function evaluateRobotsRules(robotsText, requestedPath, userAgent = "*") {
  let target;
  const rawPath = String(requestedPath ?? "").trim();
  if (!rawPath.startsWith("/")) {
    return { allowed: false, matchedRule: null, userAgent, path: rawPath, errors: ["The requested path must begin with /."] };
  }
  try {
    const parsed = new URL(rawPath, "https://robots-validation.invalid");
    target = parsed.pathname + parsed.search;
  } catch {
    return { allowed: false, matchedRule: null, userAgent, path: rawPath, errors: ["The requested path is not a valid URL path."] };
  }
  if (!target.startsWith("/")) {
    return { allowed: false, matchedRule: null, userAgent, path: target, errors: ["The requested path must begin with /."] };
  }

  /** @type {RobotsGroup[]} */
  const groups = [];
  /** @type {RobotsGroup | null} */
  let current = null;
  for (const raw of String(robotsText ?? "").split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) {
      current = null;
      continue;
    }
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!current || current.rules.length) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      if (value) current.agents.push(value.toLowerCase());
    } else if (key === "allow" || key === "disallow") {
      if (current && !(key === "disallow" && !value)) current.rules.push({ directive: key, pattern: value });
    }
  }

  const requestedAgent = String(userAgent || "*").toLowerCase().trim();
  /** @type {RobotsGroup[]} */
  let selectedGroups = [];
  let bestAgentMatch = 0;
  for (const group of groups) {
    const matched = group.agents
      .filter((agent) => agent !== "*" && requestedAgent.includes(agent))
      .sort((a, b) => b.length - a.length)[0];
    if (!matched) continue;
    if (matched.length > bestAgentMatch) {
      bestAgentMatch = matched.length;
      selectedGroups = [group];
    } else if (matched.length === bestAgentMatch) selectedGroups.push(group);
  }
  if (!selectedGroups.length) selectedGroups = groups.filter((group) => group.agents.includes("*"));

  const applicableRules = selectedGroups.flatMap((group) => group.rules)
    .map((rule) => ({ ...rule, specificity: rule.pattern.replace(/\*/g, "").replace(/\$$/, "").length }))
    .filter((rule) => robotsPatternMatches(rule.pattern, target))
    .sort((a, b) => b.specificity - a.specificity || Number(b.directive === "allow") - Number(a.directive === "allow"));
  const winner = applicableRules[0];
  return {
    userAgent: requestedAgent,
    path: target,
    allowed: winner ? winner.directive === "allow" : true,
    matchedRule: winner ? winner.directive + ": " + winner.pattern : null,
    matchingRuleCount: applicableRules.length,
    errors: [],
  };
}

/** @param {string} value @returns {string} */
function decodeXmlEntities(value) {
  return String(value).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, token) => {
    const key = token.toLowerCase();
    if (key === "amp") return "&";
    if (key === "lt") return "<";
    if (key === "gt") return ">";
    if (key === "quot") return '"';
    if (key === "apos") return "'";
    if (key.startsWith("#x") || key.startsWith("#")) {
      const codePoint = key.startsWith("#x")
        ? Number.parseInt(key.slice(2), 16)
        : Number.parseInt(key.slice(1), 10);
      if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff
          || (codePoint >= 0xd800 && codePoint <= 0xdfff)) return "\uFFFD";
      return String.fromCodePoint(codePoint);
    }
    return entity;
  });
}

/** @param {string} xmlText @returns {ParsedXml} */
function parseXmlDocument(xmlText) {
  const source = String(xmlText ?? "").replace(/^\uFEFF/, "");
  if (!source.trim()) return { root: null, errors: ["The XML document is empty."] };
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) return { root: null, errors: ["DOCTYPE and custom entities are not accepted in sitemap XML."] };

  /** @type {XmlNode} */
  const root = { name: "#document", localName: "#document", namespace: "", text: "", children: [] };
  /** @type {XmlNode[]} */
  const stack = [root];
  /** @type {string[]} */
  const errors = [];
  const tokenPattern = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[A-Za-z_][\w:.-]*(?:\s+[^<>]*?)?\s*\/?>|[^<]+|</g;
  let cursor = 0;
  let token;
  while ((token = tokenPattern.exec(source))) {
    if (token.index !== cursor) {
      errors.push("The XML contains malformed markup near character " + cursor + ".");
      break;
    }
    cursor = tokenPattern.lastIndex;
    const value = token[0];
    if (value.startsWith("<!--") || value.startsWith("<?")) continue;
    if (value.startsWith("<![CDATA[")) {
      stack[stack.length - 1].text += value.slice(9, -3);
      continue;
    }
    if (value.startsWith("</")) {
      const name = value.slice(2, -1).trim();
      if (stack.length === 1 || stack[stack.length - 1].name !== name) {
        errors.push("Unexpected closing element: " + name + ".");
        break;
      }
      stack.pop();
      continue;
    }
    if (value.startsWith("<")) {
      if (value === "<") {
        errors.push("An XML element is incomplete.");
        break;
      }
      const name = value.match(/^<([A-Za-z_][\w:.-]*)/)?.[1];
      if (!name) {
        errors.push("An XML element name is invalid.");
        break;
      }
      const selfClosing = /\/\s*>$/.test(value);
      const parent = stack[stack.length - 1];
      const localName = name.includes(":") ? (name.split(":").pop() ?? name) : name;
      const nsMatch = value.match(/\bxmlns(?::([\w.-]+))?\s*=\s*("([^"]*)"|'([^']*)')/);
      const namespace = nsMatch ? decodeXmlEntities(nsMatch[3] ?? nsMatch[4] ?? "") : parent.namespace;
      const node = { name, localName, namespace, text: "", children: [] };
      parent.children.push(node);
      if (!selfClosing) stack.push(node);
      continue;
    }
    stack[stack.length - 1].text += decodeXmlEntities(value);
  }
  if (cursor < source.length && !errors.length) errors.push("The XML contains unparsed content.");
  if (stack.length !== 1 && !errors.length) errors.push("The XML contains an unclosed element.");
  if (root.children.length !== 1 && !errors.length) errors.push("The XML document must contain exactly one root element.");
  return { root: root.children[0] ?? null, errors };
}

/** @param {XmlNode | null | undefined} node @param {string} name @returns {XmlNode[]} */
function directChildren(node, name) { return (node?.children ?? []).filter((child) => child.localName === name); }
/** @param {XmlNode | null | undefined} node @returns {string} */
function nodeText(node) { return String(node?.text ?? "").trim(); }
/** @param {string} value @returns {boolean} */
function validLastmod(value) {
  if (!value) return true;
  const match = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) return false;
  const parsedDate = new Date(match[1] + "T00:00:00Z");
  return parsedDate.toISOString().slice(0, 10) === match[1];
}

/** @param {string} xmlText */
export function inspectSitemapXml(xmlText) {
  const parsed = parseXmlDocument(xmlText);
  const errors = [...parsed.errors];
  const root = parsed.root;
  if (!root) return { valid: false, type: null, urlCount: 0, duplicateCount: 0, invalidUrlCount: 0, invalidUrls: [], errors };
  const isUrlset = root.localName === "urlset";
  const isIndex = root.localName === "sitemapindex";
  const type = isUrlset ? "urlset" : isIndex ? "sitemapindex" : null;
  if (!type) errors.push("The root element must be urlset or sitemapindex.");
  if (root.namespace !== SITEMAP_NS) errors.push("The root element must use the official Sitemap XML namespace.");

  const itemName = isUrlset ? "url" : "sitemap";
  const items = root.children.filter((child) => child.localName === itemName);
  if (type && root.children.some((child) => child.localName !== itemName)) errors.push("The sitemap root contains an unexpected child element.");
  /** @type {string[]} */
  const locations = [];
  /** @type {string[]} */
  const invalidUrls = [];
  for (const [index, item] of items.entries()) {
    if (item.namespace !== SITEMAP_NS) errors.push("Sitemap entry " + (index + 1) + " has an incorrect namespace.");
    const locs = directChildren(item, "loc");
    if (locs.length !== 1 || !nodeText(locs[0])) errors.push("Sitemap entry " + (index + 1) + " must contain exactly one non-empty direct loc element.");
    else if (locs[0].namespace !== SITEMAP_NS) errors.push("Sitemap entry " + (index + 1) + " loc element has an incorrect namespace.");
    else {
      const value = nodeText(locs[0]);
      const url = absoluteHttpUrl(value);
      if (!url) invalidUrls.push(value);
      else locations.push(url.href);
    }
    const allowedChildren = isUrlset ? new Set(["loc", "lastmod", "changefreq", "priority"]) : new Set(["loc", "lastmod"]);
    for (const child of item.children) {
      if (!allowedChildren.has(child.localName)) errors.push("Sitemap entry " + (index + 1) + " contains unsupported element " + child.localName + ".");
      if (child.localName === "lastmod" && !validLastmod(nodeText(child))) errors.push("Sitemap entry " + (index + 1) + " has an invalid lastmod date.");
    }
    if (isUrlset) {
      if (directChildren(item, "changefreq").some((child) => !["always", "hourly", "daily", "weekly", "monthly", "yearly", "never"].includes(nodeText(child).toLowerCase()))) errors.push("Sitemap entry " + (index + 1) + " has an invalid changefreq value.");
      if (directChildren(item, "priority").some((child) => !/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(nodeText(child)))) errors.push("Sitemap entry " + (index + 1) + " has a priority outside 0.0-1.0.");
    }
  }
  const duplicateCount = locations.length - new Set(locations).size;
  if (items.length > 50_000) errors.push("The sitemap exceeds the 50,000-entry protocol limit.");
  if (invalidUrls.length) errors.push(invalidUrls.length + " loc value(s) are not absolute HTTP(S) URLs without credentials or fragments.");
  if (duplicateCount) errors.push(duplicateCount + " duplicate URL(s) were found.");
  return { valid: errors.length === 0, type, urlCount: items.length, duplicateCount, invalidUrlCount: invalidUrls.length, invalidUrls: invalidUrls.slice(0, 20), errors };
}

/** @param {unknown} source */
export function inspectJsonLd(source) {
  /** @type {unknown} */
  let parsed;
  try { parsed = typeof source === "string" ? JSON.parse(source) : source; }
  catch (error) {
    return { validJson: false, structureValid: false, types: [], nodeCount: 0, errors: ["Invalid JSON: " + (error instanceof Error ? error.message : String(error))] };
  }
  /** @type {unknown[]} */
  const roots = Array.isArray(parsed) ? parsed : [parsed];
  /** @type {string[]} */
  const errors = [];
  /** @type {Set<string>} */
  const types = new Set();
  let nodeCount = 0;
  /** @param {unknown} node @param {unknown} inheritedContext @returns {void} */
  const visitTopLevel = (node, inheritedContext) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) {
      errors.push("Each top-level JSON-LD entity must be an object.");
      return;
    }
    const entity = /** @type {Record<string, unknown>} */ (node);
    const context = entity["@context"] ?? inheritedContext;
    const validContext = typeof context === "string"
      ? context.trim().length > 0
      : Array.isArray(context)
        ? context.length > 0
        : Boolean(context && typeof context === "object");
    if (!validContext) errors.push("A top-level JSON-LD entity has no valid inherited or local @context.");
    const rawType = entity["@type"];
    /** @type {unknown[]} */
    const nodeTypes = Array.isArray(rawType) ? rawType : typeof rawType === "string" ? [rawType] : [];
    const graph = entity["@graph"];
    if (!nodeTypes.length && graph === undefined) errors.push("A top-level JSON-LD entity must declare a non-empty @type.");
    else if (nodeTypes.some((value) => typeof value !== "string" || !value.trim())) errors.push("A top-level JSON-LD entity has an invalid @type.");
    else {
      for (const value of nodeTypes) {
        if (typeof value === "string") types.add(value);
      }
    }
    if (nodeTypes.length) nodeCount += 1;
    if (graph !== undefined) {
      if (!Array.isArray(graph)) errors.push("@graph must be an array when present.");
      else for (const entity of graph) visitTopLevel(entity, context);
    }
  };
  for (const node of roots) visitTopLevel(node, undefined);
  return {
    validJson: true,
    structureValid: errors.length === 0,
    types: [...types].sort(),
    nodeCount,
    errors,
    note: "This checks JSON-LD structure only. Confirm vocabulary and rich-result eligibility with Schema.org and Google's Rich Results Test.",
  };
}

/** @param {string} rowsText */
export function parseHreflangRows(rowsText) {
  const rows = String(rowsText ?? "").split(/\r?\n/).map((row) => row.trim()).filter(Boolean);
  /** @type {string[]} */
  const errors = [];
  /** @type {{ language: string, url: string }[]} */
  const entries = [];
  /** @type {Set<string>} */
  const seenLanguages = new Set();
  for (const [index, row] of rows.entries()) {
    const separator = row.indexOf(",");
    if (separator < 1 || separator === row.length - 1) {
      errors.push("Row " + (index + 1) + " must use language-tag,absolute-URL format.");
      continue;
    }
    const rawLanguage = row.slice(0, separator).trim();
    const rawUrl = row.slice(separator + 1).trim();
    let language;
    try { language = rawLanguage.toLowerCase() === "x-default" ? "x-default" : Intl.getCanonicalLocales(rawLanguage)[0]; }
    catch { language = undefined; }
    if (!language) {
      errors.push("Row " + (index + 1) + " has an invalid BCP 47 language tag.");
      continue;
    }
    if (seenLanguages.has(language.toLowerCase())) {
      errors.push("Row " + (index + 1) + " repeats hreflang " + language + ".");
      continue;
    }
    const url = absoluteHttpUrl(rawUrl);
    if (!url) {
      errors.push("Row " + (index + 1) + " must contain an absolute HTTP(S) URL without credentials or a fragment.");
      continue;
    }
    seenLanguages.add(language.toLowerCase());
    entries.push({ language, url: url.href });
  }
  if (!rows.length) errors.push("Enter at least one language-tag,absolute-URL row.");
  return { valid: errors.length === 0, entries, errors };
}
