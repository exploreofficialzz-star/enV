import { evaluateRobotsRules, inspectJsonLd, inspectSitemapXml, parseHreflangRows } from "./seo-validation.mjs";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function runSeo(
  op: string,
  opts: Record<string, string>,
): { title?: string; code: string; preview?: string } {
  const title = opts.title || opts.name || "Page title";
  const desc = opts.description || "A short description.";
  const url = opts.url || opts.canonical || "https://example.com/";
  switch (op) {
    case "meta":
      return {
        code: [
          `<title>${esc(title)}</title>`,
          `<meta name="description" content="${esc(desc)}" />`,
          opts.canonical ? `<link rel="canonical" href="${esc(opts.canonical)}" />` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      };
    case "serp":
      return {
        code: `${title}\n${url}\n${desc}`,
        preview: `<p style="font:16px/1.4 Arial,sans-serif"><span style="color:#1a0dab">${esc(title)}</span><br/><span style="color:#006621">${esc(url)}</span><br/><span style="color:#545454">${esc(desc)}</span></p>`,
      };
    case "og":
      return {
        code: [
          `<meta property="og:title" content="${esc(title)}" />`,
          `<meta property="og:description" content="${esc(desc)}" />`,
          `<meta property="og:image" content="${esc(opts.image || "")}" />`,
          `<meta property="og:url" content="${esc(url)}" />`,
          `<meta property="og:type" content="website" />`,
        ].join("\n"),
      };
    case "twitter-card":
      return {
        code: [
          `<meta name="twitter:card" content="summary_large_image" />`,
          `<meta name="twitter:title" content="${esc(title)}" />`,
          `<meta name="twitter:description" content="${esc(desc)}" />`,
          `<meta name="twitter:image" content="${esc(opts.image || "")}" />`,
        ].join("\n"),
      };
    case "schema": {
      const kind = opts.kind || "WebSite";
      const obj = { "@context": "https://schema.org", "@type": kind, name: title, description: desc };
      return { code: `<script type="application/ld+json">\n${JSON.stringify(obj, null, 2)}\n</script>` };
    }
    case "sitemap": {
      const urls = (opts.urls || url)
        .split("\n")
        .map((u) => u.trim())
        .filter(Boolean);
      const body = urls
        .map((u) => `  <url>\n    <loc>${esc(u)}</loc>\n  </url>`)
        .join("\n");
      return {
        code: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>`,
      };
    }
    case "robots": {
      const disallow = (opts.disallow || "")
        .split("\n")
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => `Disallow: ${p}`)
        .join("\n");
      return {
        code: `User-agent: *\nAllow: /\n${disallow}${opts.sitemap ? `\nSitemap: ${opts.sitemap}` : ""}`.trim(),
      };
    }
    case "canonical":
      return { code: `<link rel="canonical" href="${esc(url)}" />` };
    case "hreflang": {
      const result = parseHreflangRows(opts.rows || "");
      if (!result.valid) throw new Error(result.errors.join(" "));
      return {
        code: result.entries
          .map(({ language, url }) => \`<link rel="alternate" hreflang="\${esc(language)}" href="\${esc(url)}" />\`)
          .join("\n"),
      };
    }
    case "utm": {
      const u = new URL(opts.url || "https://example.com/");
      if (opts.source) u.searchParams.set("utm_source", opts.source);
      if (opts.medium) u.searchParams.set("utm_medium", opts.medium);
      if (opts.campaign) u.searchParams.set("utm_campaign", opts.campaign);
      return { code: u.toString() };
    }
    case "redirect":
      return {
        code: [
          `# nginx\nrewrite ^${opts.from || "/old"}$ ${opts.to || "/"} permanent;`,
          `# netlify\n${opts.from || "/old"} ${opts.to || "/"} 301`,
          `<!-- meta -->\n<meta http-equiv="refresh" content="0;url=${esc(opts.to || "/")}">`,
        ].join("\n\n"),
      };
    case "robots-test": {
      const result = evaluateRobotsRules(opts.robots || "", opts.path || "/", opts.agent || "*");
      return {
        code: JSON.stringify(result, null, 2),
        preview: \`<div><strong>\${result.allowed ? "Allowed" : "Blocked"}</strong><div class="mt-1 text-sm">\${esc(result.path)}</div><div class="mt-1 text-xs">\${esc(result.matchedRule || "No matching rule; allowed by default.")}</div></div>\`,
      };
    }
    case "sitemap-validator": {
      const xml = opts.xml || "";
      if (!xml.trim()) throw new Error("Paste sitemap XML first.");
      const result = inspectSitemapXml(xml);
      return {
        code: JSON.stringify(result, null, 2),
        preview: \`<div><strong>\${result.valid ? "Valid sitemap structure" : "Issues found"}</strong><div class="mt-1 text-sm">\${result.urlCount} locations checked · \${result.errors.length} issue(s)</div></div>\`,
      };
    }
    case "jsonld-validator": {
      const raw = opts.jsonld || "";
      if (!raw.trim()) throw new Error("Paste JSON-LD first.");
      const result = inspectJsonLd(raw);
      return {
        code: JSON.stringify(result, null, 2),
        preview: \`<div><strong>\${result.structureValid ? "JSON-LD structure is valid" : "JSON-LD structure needs attention"}</strong><div class="mt-1 text-sm">\${result.nodeCount} entity node(s) · \${result.errors.length} issue(s)</div></div>\`,
      };
    }
    case "headings": {
      const html = opts.html || ""; if (!html.trim()) throw new Error("Paste HTML containing your headings."); const doc = new DOMParser().parseFromString(html, "text/html");
      const headings = Array.from(doc.querySelectorAll("h1,h2,h3,h4,h5,h6")).map((el) => ({ level: Number(el.tagName.substring(1)), text: (el.textContent || "").trim() })); const h1s = headings.filter((h) => h.level === 1);
      const skips = headings.filter((h, i) => i > 0 && h.level > headings[i - 1].level + 1); const empty = headings.filter((h) => !h.text);
      return { code: JSON.stringify({ headingCount: headings.length, h1Count: h1s.length, missingH1: h1s.length === 0, multipleH1: h1s.length > 1, skippedLevels: skips, emptyHeadings: empty, outline: headings }, null, 2), preview: `<div><strong>${headings.length} headings found</strong><div class="mt-1 text-sm">H1: ${h1s.length} · skipped: ${skips.length} · empty: ${empty.length}</div></div>` };
    }
    case "slug": {
      const text = (opts.text || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); const stop = new Set((opts.stopwords || "the,a,an,and,or,of,to,in,on,for,with,by").split(",").map((x) => x.trim()).filter(Boolean));
      const slug = text.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").split("-").filter((x) => !stop.has(x)).join("-"); return { code: slug, preview: `<div><strong>/${esc(slug)}</strong></div>` };
    }
    case "title-length": { const value = opts.text || ""; const n = [...value].length; return { code: JSON.stringify({ characters: n, guidance: n <= 60 ? "Within common working guidance; search engines may still rewrite it." : "Above common guidance; consider shortening the visible title." }, null, 2), preview: `<div><strong>${n} characters</strong></div>` }; }
    case "description-length": { const value = opts.text || ""; const n = [...value].length; return { code: JSON.stringify({ characters: n, guidance: n <= 160 ? "Within common working guidance; snippets are not guaranteed." : "Above common guidance; search engines may truncate or rewrite it." }, null, 2), preview: `<div><strong>${n} characters</strong></div>` }; }
    case "meta-robots": { const parts = [opts.index === "noindex" ? "noindex" : "index", opts.follow === "nofollow" ? "nofollow" : "follow"]; if (opts.snippet === "nosnippet") parts.push("nosnippet"); if (opts.maxSnippet) parts.push(`max-snippet:${opts.maxSnippet}`); if (opts.maxImage) parts.push(`max-image-preview:${opts.maxImage}`); return { code: `<meta name="robots" content="${esc(parts.join(", "))}" />` }; }
    case "llms-txt": return { code: `# ${title}\n\n> ${desc}\n\n## About\n- ${url}\n\n## Important pages\n- ${opts.pages || "/"}` };
    case "manifest":
      return {
        code: JSON.stringify(
          {
            name: opts.name || "App",
            short_name: opts.short_name || "App",
            start_url: "/",
            display: "standalone",
            background_color: "#ffffff",
            theme_color: opts.theme || "#0d9f8a",
          },
          null,
          2,
        ),
      };
    default:
      throw new Error("Unknown SEO operation.");
  }
}
