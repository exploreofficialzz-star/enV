import type { ToolMeta } from "@/types/tool";
import { AI_MICRO_TOOL_SEO_CONTENT, getAiMicroToolIndexPolicy, getAiMicroToolSeoContent } from "@/lib/ai/micro-tools-seo";

export function AiMicroToolSeoContent({ tool }: { tool: ToolMeta }) {
  const content = getAiMicroToolSeoContent(tool.id);
  if (!content) return null;
  const policy = getAiMicroToolIndexPolicy(tool.id);
  if (content.tier === "C") {
    const destinations = policy.companionToolIds.map((id) => ({ id, content: AI_MICRO_TOOL_SEO_CONTENT[id] }));
    return (
      <section className="mx-auto mt-12 max-w-5xl border-t border-border pt-8" aria-labelledby="ai-micro-tool-companion">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">AI micro-tools · Companion workflow</p>
        <h2 id="ai-micro-tool-companion" className="mt-2 text-xl font-semibold">{tool.name}: supporting use</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">{content.intro}</p>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">This tool remains available from the AI micro-tools directory as a focused companion or format-specific route. The linked workflow is the primary destination for the broader task.</p>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {destinations.map(({ id, content: related }) => (
            <a key={id} className="font-semibold text-accent underline underline-offset-4" href={"/tools/ai/" + id}>{related.seoTitle.split(" | enV")[0].split(":")[0]}</a>
          ))}
          <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai">All AI micro-tools</a>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto mt-12 max-w-5xl space-y-9 border-t border-border pt-8" aria-labelledby="ai-micro-tool-overview">
      <section aria-labelledby="ai-micro-tool-overview">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">AI micro-tools · {content.tier === "A" ? "Core workflow" : content.tier === "B" ? "Supporting workflow" : "Additional workflow"}</p>
        <h2 id="ai-micro-tool-overview" className="mt-2 text-2xl font-semibold tracking-tight">{tool.name}: purpose, audience and scope</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">{content.intro}</p>
        <div className="mt-5 rounded-xl border border-border bg-surface p-4">
          <h3 className="text-sm font-semibold">What does {tool.name} do?</h3>
          <p className="mt-2 text-sm leading-6 text-fg">{content.directAnswer}</p>
        </div>
      </section>

      <section aria-labelledby="ai-micro-tool-how-to">
        <h2 id="ai-micro-tool-how-to" className="text-xl font-semibold">How to use {tool.name}</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-muted">
          {content.howTo.map((step) => <li key={step}>{step}</li>)}
        </ol>
      </section>

      <section aria-labelledby="ai-micro-tool-capabilities">
        <h2 id="ai-micro-tool-capabilities" className="text-xl font-semibold">What this workflow supports</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
          {content.capabilities.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </section>

      {content.useCases?.length ? (
        <section aria-labelledby="ai-micro-tool-use-cases">
          <h2 id="ai-micro-tool-use-cases" className="text-xl font-semibold">Practical use cases</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
            {content.useCases.map((useCase) => <li key={useCase}>{useCase}</li>)}
          </ul>
          {content.useCaseNote ? <p className="mt-3 max-w-4xl text-sm leading-6 text-muted">{content.useCaseNote}</p> : null}
        </section>
      ) : null}

      {content.examples?.length ? (
        <section aria-labelledby="ai-micro-tool-examples">
          <h2 id="ai-micro-tool-examples" className="text-xl font-semibold">Worked examples</h2>
          <div className="mt-3 space-y-4">
            {content.examples.map((example, index) => (
              <div key={example.label} className="rounded-xl border border-border bg-surface p-4">
                <h3 className="text-sm font-semibold">{example.label || "Example " + (index + 1)}</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Example input</h4>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-fg">{example.input}</p>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Illustrative draft</h4>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-fg">{example.output}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : content.example ? (
        <section aria-labelledby="ai-micro-tool-example">
          <h2 id="ai-micro-tool-example" className="text-xl font-semibold">{content.example.label}</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-surface p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Example input</h3>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-fg">{content.example.input}</p>
            </div>
            <div className="rounded-xl border border-border bg-surface p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Illustrative draft</h3>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-fg">{content.example.output}</p>
            </div>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="ai-micro-tool-limitations">
        <h2 id="ai-micro-tool-limitations" className="text-xl font-semibold">Limitations and review</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
          {content.limitations.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </section>

      <section aria-labelledby="ai-micro-tool-processing">
        <h2 id="ai-micro-tool-processing" className="text-xl font-semibold">Processing and access information</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">{content.processing}</p>
        <p className="mt-2 max-w-4xl text-sm leading-7 text-muted">AI-generated or template-based drafts should be checked against the source material and intended use. Follow the enV access prompt for the exact tool action you select.</p>
      </section>

      <section aria-labelledby="ai-micro-tool-faqs">
        <h2 id="ai-micro-tool-faqs" className="text-xl font-semibold">Frequently asked questions</h2>
        <div className="mt-3 divide-y divide-border border-y border-border">
          {content.faqs.map((faq) => (
            <details key={faq.question} className="py-3">
              <summary className="cursor-pointer text-sm font-semibold">{faq.question}</summary>
              <p className="mt-2 text-sm leading-6 text-muted">{faq.answer}</p>
            </details>
          ))}
        </div>
      </section>

      {content.sources?.length ? (
        <section aria-labelledby="ai-micro-tool-sources">
          <h2 id="ai-micro-tool-sources" className="text-lg font-semibold">Further guidance</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {content.sources.map((source) => <li key={source.url}><a className="font-semibold text-accent underline underline-offset-4" href={source.url} target="_blank" rel="noreferrer">{source.label}</a></li>)}
          </ul>
        </section>
      ) : null}

      {content.relatedCategoryLinks?.length ? (
        <section aria-labelledby="ai-micro-tool-related-categories">
          <h2 id="ai-micro-tool-related-categories" className="text-lg font-semibold">Related enV categories</h2>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {content.relatedCategoryLinks.map((category) => (
              <a key={category.href} className="font-semibold text-accent underline underline-offset-4" href={category.href}>{category.label}</a>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="ai-micro-tool-related">
        <h2 id="ai-micro-tool-related" className="text-lg font-semibold">Related AI micro-tools</h2>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {content.related.map((id) => {
            const related = AI_MICRO_TOOL_SEO_CONTENT[id];
            return <a key={id} className="font-semibold text-accent underline underline-offset-4" href={"/tools/ai/" + id}>{related.seoTitle.split(" | enV")[0].split(":")[0]}</a>;
          })}
          <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai">All AI micro-tools</a>
        </div>
      </section>
    </section>
  );
}
