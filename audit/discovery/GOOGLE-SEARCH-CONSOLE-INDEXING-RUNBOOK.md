# enV Google Search Console indexing runbook

**Canonical property:** `https://envtools.store/`  
**Scope:** Google Search Console Page indexing, URL Inspection, sitemap reconciliation and post-deployment validation.

## 1. Indexing policy

A URL belongs in the XML sitemap only when it is a canonical, public page intended to appear in search. A successful sitemap submission is a discovery signal; it is not a request that guarantees indexing.

The application distinguishes these URL classes:

- **Indexable:** active or beta canonical tool pages, populated category directories, public platform and information pages, published articles, and tool guides with authored studio-specific or operation-specific instructions.
- **Accessible but not indexable:** guide routes whose current content uses only generic engine, category or catalogue fallback instructions. They remain available to visitors and reachable from the documentation experience, but they receive `noindex,follow` and are omitted from the XML sitemap and selected guide links in `llms.txt`.
- **Private or interaction-only:** account, authentication, wallet, history, settings, search-result/filter states, internal dashboards and other non-public application routes. These should remain out of the sitemap and use the route's private robots policy.
- **Aliases and retired routes:** these should permanently redirect to one canonical destination, or return a real 404/410 when no replacement exists. They should not be published as separate canonical sitemap entries.
- **Missing or planned product routes:** do not publish them as indexable pages until the route returns a complete, useful, production-ready page.

Do not try to force every URL into the index. Expected noindex, redirect, duplicate-canonical and not-found exclusions are not defects when they match the policy above.

## 2. Triage each Page indexing reason

| Search Console reason | Required investigation | Correct outcome |
|---|---|---|
| **Crawled — currently not indexed** | Inspect the visible main content, uniqueness, usefulness, canonical, internal links and server-rendered HTML. Check whether the page substantially repeats a category/engine template. | Improve the page with original task-level information, consolidate it with the canonical page, or intentionally noindex it until it provides distinct value. |
| **Discovered — currently not indexed** | Confirm the URL is canonical and in the sitemap, has crawlable internal links, resolves directly, and the origin is stable and responsive. Review crawl/host availability. | Keep a clean canonical route, strengthen meaningful internal linking and remove crawl waste. Do not keep resubmitting unchanged URLs. |
| **Duplicate — Google chose a different canonical** | Compare user-declared canonical, Google's selected canonical, redirects, internal links and sitemap URL. Check protocol, host, path case, query strings and trailing slash. | Make all signals consistently identify one canonical URL. |
| **Duplicate — submitted URL not selected as canonical** | Check whether the submitted URL is an alias, filtered state or near-identical page. | Remove the alias from the sitemap and redirect or canonicalize it to the preferred page. |
| **Alternate page with proper canonical** | Confirm the canonical target is the intended public page and is indexable. | Usually expected; no corrective action when the canonical is correct. |
| **Excluded by 'noindex' tag** | Check whether the URL is a private/interaction route or a fallback-only guide excluded by the editorial gate. | Expected for those classes. For an intended landing page, upgrade the content and deliberately restore indexability before removing noindex. |
| **Blocked by robots.txt** | Check the exact user-agent group and path rule. Verify the live `robots.txt`, not only a local copy. | Allow crawling for intended public pages. A blocked page cannot be reliably evaluated for its page-level noindex or canonical. |
| **Page with redirect** | Inspect the redirect chain, destination status and canonical target. | Expected for aliases when the final destination is a canonical 200 page. Remove redirecting URLs from the sitemap. |
| **Not found (404) / Soft 404** | Verify status code and visible page content. A branded empty/error page returning 200 is a soft-404 risk. | Restore a useful page with HTTP 200, redirect to a truly equivalent destination, or return a real 404/410 and remove the URL from the sitemap. |
| **Server error (5xx)** | Check current deployment SHA, SSR logs, platform bindings, database readiness and route response. | Restore stable 200 HTML for indexable routes. Do not request indexing until the live response is correct. |
| **Blocked due to other 4xx** | Inspect authentication, WAF, rate limits, redirects and access policies for the crawler request. | Public intended pages must be accessible to crawlers without a login or browser-only challenge. |

## 3. URL Inspection procedure

After the deployment serving the intended Git commit is live:

1. Inspect the homepage, one representative tool page, one category page, one published article, one indexable tool guide, one deliberately noindex fallback guide and one legacy alias.
2. Use **Test Live URL** before requesting indexing. Confirm that crawling is allowed, page fetch succeeds, indexing is allowed for intended landing pages, and the declared canonical matches the intended canonical route.
3. Compare Google's selected canonical with the user's declared canonical. Resolve any mismatch before submitting the URL again.
4. Request indexing only for changed, indexable canonical pages. Do not request indexing for private routes, fallback guides that intentionally remain noindex, aliases, 404s or filtered search states.
5. Check the Page indexing report after Google has processed the latest crawl. Record the reason, affected count, sample URL and validation status for each issue group.

## 4. Sitemap and crawl validation

- Submit only `https://envtools.store/sitemap.xml` for the canonical property.
- Verify that the sitemap returns HTTP 200 and valid XML with the Sitemap namespace.
- Every listed URL must be an absolute canonical HTTPS URL, return HTTP 200, be indexable and have a self-referencing canonical.
- Keep redirects, 404s, noindex pages, private routes and query/filter states out of the sitemap.
- Do not fabricate `lastmod`. Add it only when the source contains a trustworthy significant-update timestamp.
- Compare the submitted sitemap's discovered URL count with the generated canonical inventory. A large difference needs investigation; a sitemap's “Success” status alone does not confirm that pages are indexed.
- Use the full rendered discovery audit to verify server-rendered title, description, canonical, robots, structured data, Open Graph/Twitter metadata and the served build SHA across the generated sitemap routes.

## 5. Content requirements before promoting a guide

A guide should be promoted to indexable only after it explains the specific tool rather than restating an engine or category template. It should accurately describe the operation, required inputs, available controls, an actionable example, output validation, relevant limitations and processing requirements. The instructions must be checked against the actual registered implementation. A unique title or URL alone is not sufficient.

When the guide is upgraded, update its authored guidance and tests, regenerate SEO artifacts, verify the rendered route, and confirm that its sitemap entry and robots policy change together.

## 6. Evidence to retain

For every validation cycle, retain:

- Git commit/build SHA actually served by `envtools.store`.
- Search Console Page indexing reason, example URL and affected count.
- URL Inspection results: crawl allowed, fetch status, indexing allowed, user canonical and Google canonical.
- Sitemap status, last-read date and discovered URL count.
- Full rendered discovery report and any failed route samples.
- Fix commit and the follow-up validation result.

**Important:** neither a sitemap submission, IndexNow acceptance, URL Inspection request nor a passing local audit guarantees indexing or ranking. The final decision belongs to Google's crawler and indexing systems; the engineering objective is to make every intended landing page accessible, canonical, technically indexable and genuinely useful.
