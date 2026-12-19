# enV AI crawler and publisher policy

**Reviewed:** 19 December 2026  
**Canonical website:** https://envtools.store  
**Scope:** Public web content. This is a technical publisher-preference record, not legal advice, a licence, or a guarantee that a crawler will obey.

## Publisher intent

enV aims to make its public product pages and useful documentation discoverable through search engines and user-requested AI retrieval. Permission to fetch a page for search, permission to use it for grounding an answer, and permission to use it for model training are different decisions.

The owner-approved exception is Google-Extended: enV allows it for Gemini model training and non-Search grounding. Google Search AI features are controlled separately in Search Console. Other named model-training crawlers remain blocked. Microsoft Bing Search and grounding remain available, while the new Bing page-level AI-training preference is published in advance of Microsoft's announced enforcement date.

## Current provider policy

| Provider / token | Provider-stated purpose | enV setting |
|---|---|---|
| Googlebot | Google Search crawling | Allow public pages; block /api/. |
| Google-Extended | Gemini foundation-model training and non-Search grounding | **Allow** public pages; block /api/. This is the explicit Google AI-training exception. |
| Google Search generative AI control | Use/show content in AI Overviews, AI Mode and generative AI features in Discover | Account-level Search Console control; choose Include if the owner wants those Search AI features. Source code cannot set or verify it. |
| Bingbot | Bing Search | Allow public pages; page-level ai-training:disallow. Search remains crawlable; grounding is not opted out. |
| Yandex | Yandex Search indexing | Allow public pages; block /api/. |
| Baiduspider | Baidu desktop/mobile Search | Allow public pages; block /api/. |
| Baiduspider-image | Baidu image search | Allow public pages; block /api/. |
| YouBot | You.com search indexing | Allow public pages; block /api/. |
| Meta-ExternalAgent | Meta AI model training and direct product indexing | Disallow. This blocks Meta's named training/direct-indexing crawler. |
| Meta-ExternalFetcher | User-initiated individual page fetches | User-triggered; Meta says it may bypass robots.txt. Private data must remain protected by application authorization. |
| FacebookExternalHit | Facebook, Instagram and Messenger link-preview metadata | Allow public pages; block /api/. Meta notes it may bypass robots.txt for security/integrity checks. |
| OAI-SearchBot | ChatGPT Search discovery | Allow public pages. |
| ChatGPT-User | User-triggered page retrieval | Allow public pages; keep API routes protected by application authorization. |
| GPTBot | OpenAI model-training crawler | Disallow. |
| Claude-SearchBot | Claude search discovery | Allow public pages. |
| Claude-User | User-requested Claude retrieval | Allow public pages. |
| ClaudeBot | Anthropic model-development crawler | Disallow. |
| Applebot | Apple Search, Spotlight, Siri and Safari discovery | Allow public pages. |
| Applebot-Extended | Apple foundation-model training preference | Disallow. |
| Amzn-SearchBot | Amazon search experiences such as Alexa | Allow public pages. |
| Amzn-User | User-requested live retrieval | Allow public pages. |
| Amazonbot | Amazon crawler used to improve products and potentially train AI models | Disallow. |
| MistralAI-Index | Mistral search index | Allow public pages. |
| MistralAI-User | User-requested Vibe retrieval | Allow public pages. |
| MistralAI-Training | Mistral model-training crawl | Disallow. |
| PerplexityBot | Perplexity search indexing | Allow public pages. |
| Perplexity-User | User-requested retrieval | Allow public pages. |
| DuckDuckBot | DuckDuckGo search indexing | Allow public pages. |
| DuckAssistBot | Live crawling for cited DuckDuckGo AI-assisted answers; provider says it is not used for model training | Allow public pages. |
| ExaSearchBot | Exa search and retrieval index | Allow public pages. |
| ExaSearchBot-Images | Exa public-image discovery | Allow public pages. |
| CCBot | Common Crawl dataset collection | **Allow, retained from the existing policy.** This makes public pages eligible for Common Crawl's reusable archives; it is not a direct search-referral crawler. |
| Brave Search | Brave's independent search index | No dedicated Brave crawler token is published. The existing wildcard and Googlebot public-page rules leave eligible pages crawlable. |
| ExaUser | Live page fetch initiated by a user or Exa API application | User-triggered, not automatic indexing. Exa says robots.txt may not apply; requests are signed using Web Bot Authentication. |

The list reflects the major providers for which current official publisher guidance was reviewed; it is not a claim to enumerate every crawler on the internet. The wildcard group currently allows public pages for otherwise unlisted agents and blocks /api/. This favours broad discovery, but it also means an unlisted crawler inherits public-page access. A stricter default-deny policy would reduce that exposure but could block new or smaller search services.

## Google: Search AI is separate from Gemini's product token

Google's current documentation separates three controls:

- Googlebot access is used by Google Search, including the ability to consider pages for Search generative AI features.
- Google-Extended in robots.txt controls use of Google-crawled content for certain Gemini model training and non-Search grounding. It is not a Google Search crawler, ranking signal, or a control for AI Overviews and AI Mode.
- The Search generative AI setting in Search Console controls whether site links/content may be used or shown in AI Overviews, AI Mode and covered Google Discover generative AI features.

The enV robots file explicitly allows Google-Extended. This allows both model training and non-Search grounding; it is broader than simply allowing Gemini to cite enV. Search Console must separately be set to Include for Search AI features. Neither choice guarantees a page will be indexed or selected as a source.

Official references: [Google generative AI content controls](https://developers.google.com/search/docs/fundamentals/gen-ai-controls), [Google-Extended token](https://developers.google.com/crawling/docs/google-extended), [Search Console Search generative AI control](https://support.google.com/webmasters/answer/16908024).

## Microsoft Bing: staged AI preferences

Microsoft announced its new AI Training and AI Grounding preferences on **30 October 2026**. Its documentation says they begin to be honoured from **1 February 2027**, as Bing recrawls pages.

enV publishes this page-level preference:

    <meta name="Bingbot" content="ai-training:disallow">

The page-level training preference opts those pages out of Microsoft generative-model training while leaving Bing Search crawling available. AI Grounding is a separate preference and defaults to Allow when none is published. enV therefore does not emit ai-grounding:disallow or ai-grounding:disallowextended.

One private enV route, /userbehavior, still has legacy noarchive beside noindex,nofollow,nosnippet. The private route's noindex/privacy controls should remain. Microsoft says its temporary transition grounding process is for sites that used NoArchive or NoCache on 15 December 2026. Check Bing Webmaster Tools for the applicable site transition prompt and record any required temporary grounding choice by **1 March 2027**. The new Bingbot ai-training tag does not itself set grounding preference.

Official references: [Microsoft's announcement](https://blogs.bing.com/search/2026/10/your-content-your-choice-clearer-preferences-for-training-and-grounding), [Bing AI preferences FAQ](https://www.bing.com/webmasters/help/new-ai-preferences-2t1cc16d).

## Shared AI-training signal

The IETF's Machine-Readable Training Preference Signal is an **Internet-Draft**, not a final RFC or law. It defines the robots product token __usage_ai-training. Google has announced intended support in early 2027; Microsoft has announced support for its new AI preferences.

enV does not currently publish a site-wide __usage_ai-training Allow or Disallow group. A single shared choice would not faithfully represent the current provider-specific policy: Gemini training is explicitly allowed through Google-Extended, while GPTBot, ClaudeBot, Applebot-Extended, Amazonbot and MistralAI-Training are disallowed. Revisit the shared token after provider implementations and precedence rules are stable; do not publish a contradictory blanket signal.

Reference: [IETF Machine-Readable Training Preference Signal draft](https://datatracker.ietf.org/doc/draft-kelley-aipref-training-preference-signal/).

## Common Crawl and open dataset reuse

CCBot is intentionally allowed under the existing publisher setting. Common Crawl collects public web archives and makes its datasets available for downstream use. This is different from a search index that directly links users to enV. Keeping CCBot allowed can make public enV content available to researchers and downstream dataset users; enV cannot control every later use of those copies.

If the owner later decides that broad Common Crawl dataset collection should be excluded, the provider's published opt-out is:

    User-agent: CCBot
    Disallow: /

That would be a policy change, so this audit has not silently applied it.

References: [Common Crawl CCBot](https://www.commoncrawl.org/ccbot), [Common Crawl FAQ](https://www.commoncrawl.org/faq).

## Search, retrieval and other crawlers

- OpenAI documents OAI-SearchBot separately from GPTBot, so allowing ChatGPT Search does not require allowing the model-training crawler.
- Anthropic separates Claude-SearchBot and Claude-User from ClaudeBot.
- Apple separates Applebot search/discovery from Applebot-Extended foundation-model training.
- Amazon separates Amzn-SearchBot and Amzn-User from Amazonbot.
- Mistral separates MistralAI-Index and MistralAI-User from MistralAI-Training.
- PerplexityBot is for search discovery; Perplexity-User is for user-triggered fetching.
- DuckAssistBot fetches for real-time, cited answer results; DuckDuckGo says the content is not used to train its AI models.
- ExaSearchBot is for automatic search indexing; ExaUser fetches on demand for a user or API application and may not follow robots.txt.
- Brave Search does not publish a differentiated crawler user-agent. Brave says its search crawler does not use robots.txt as an indexing opt-out and relies on pages being crawlable to Googlebot; noindex remains the page-level removal control.
- YouBot is You.com's search crawler and respects robots.txt.
- Meta separates Meta-ExternalAgent (training and direct indexing), Meta-ExternalFetcher (user-initiated fetches that may bypass robots.txt), and FacebookExternalHit (social link previews). enV blocks the first and allows the link-preview crawler.
- Baidu and Yandex have dedicated public search crawlers; enV explicitly allows their public search traffic while blocking API paths.

Official references: [Meta Web Crawlers](https://developers.facebook.com/docs/sharing/webmasters/web-crawlers), [Baidu spider FAQ](https://help.baidu.com/question?class=0&id=3001&prod_id=99), [Yandex robots.txt](https://yandex.com/support/webmaster/en/controlling-robot/robots-txt), [OpenAI crawlers](https://developers.openai.com/api/docs/bots), [Anthropic crawlers](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler), [Applebot](https://support.apple.com/en-gb/119829), [Amazon crawlers](https://developer.amazon.com/docs/amazonbot/amazonbot), [Mistral crawlers](https://docs.mistral.ai/robots/), [Perplexity crawlers](https://docs.perplexity.ai/docs/resources/perplexity-crawlers), [DuckAssistBot](https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot), [Exa Search crawler](https://crawler.exa.ai/), [ExaUser](https://exauser.crawler.exa.ai/), [YouBot](https://you.com/docs/youbot), [Brave Search crawler](https://search.brave.com/help/brave-search-crawler).

## Content quality and discovery surfaces

- The XML sitemap lists canonical public tool pages, populated categories, published articles and only usage guides whose task-specific instructions are studio- or operation-specific.
- Lower-specificity guides remain accessible from enV and from their tool pages, but have noindex,follow and are not placed in the sitemap until their instructional content is upgraded.
- The internal guide inventory records all candidates and their index/noindex disposition. The quality gate is a rule-based content threshold, not proof that every guide has received human editorial review.
- llms.txt is a supplemental plain-text directory with representative tools and a pointer to the complete sitemap. It does not replace robots.txt, the sitemap, page metadata or provider dashboards; no inclusion or ranking is guaranteed by publishing it.
- Structured data must describe visible content accurately. Organization authorship/publisher identity and relevant share images improve machine interpretation but do not guarantee rich results, citations or rankings.
- Public pages should contain useful original information. Avoid mass-producing shallow pages or keyword variants solely to manipulate search results. Improve actual tool functionality and instructions before promoting a guide to indexable status.

## Legal and technical limitations

Robots.txt, page-level robots metadata and crawler-specific AI preferences are technical publisher signals. They are not authentication, a complete access-control system, a copyright licence, a contract with every downstream user, or proof of legal compliance. Crawler user-agent strings can be spoofed; validate provider IP ranges or cryptographic signatures before making WAF exceptions. A crawler may ignore preferences, and previously collected copies are not automatically deleted when a rule changes.

For EU text-and-data-mining, Article 4(3) of Directive (EU) 2019/790 makes the commercial/general TDM exception conditional on the rightsholder not having expressly reserved the relevant rights in an appropriate manner, such as machine-readable means for online content. The EU AI Act's Article 53 sets copyright-policy and training-content-summary duties for providers of general-purpose AI models; it is not a publisher certification that can be met simply by publishing robots.txt. Application depends on the rights, content, role and applicable jurisdiction.

Privacy and personal-data obligations are separate. Do not publish private account content, secrets, analytics dashboards or user-submitted materials without the required rights and lawful basis. enV keeps account routes noindex and blocks /api/ from crawling, but authorization and data-protection controls must be enforced by the application and relevant policies—not by robots.txt alone.

References: [Directive (EU) 2019/790, Article 4](https://eur-lex.europa.eu/eli/dir/2019/790/oj), [Regulation (EU) 2024/1689, Article 53](https://eur-lex.europa.eu/eli/reg/2024/1689/oj).

## Operational checklist

- Keep /api/ disallowed to crawlers and protected by normal application authorization.
- Keep Search Console and Bing Webmaster Tools as the sources of truth for ownership, account-level settings, indexing, crawl errors and any temporary transition action.
- Verify crawler identity before adding WAF allow rules. A user-agent string alone is not authentication.
- Re-review this matrix when providers change user-agent tokens, defaults, enforcement dates or technical verification requirements.
- Treat successful sitemap generation, URL submission or crawler access as discovery signals only—not proof of indexing, traffic, ranking, citation, legal compliance or AI inclusion.
