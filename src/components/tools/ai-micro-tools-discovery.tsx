import { Link } from "@tanstack/react-router";
import { ToolCard } from "@/components/tools/tool-card";
import { getToolById, toolPath } from "@/lib/registry";
import type { ToolMeta } from "@/types/tool";
import {
  AI_MICRO_TOOL_CLUSTERS,
  AI_MICRO_TOOLS_HUB_DIRECT_ANSWER,
  aiMicroToolDiscoveryFor,
} from "@/lib/ai-micro-tools-discovery";

export function AiMicroToolsCategoryDiscovery({ tools }: { tools: ToolMeta[] }) {
  const byId = new Map(tools.map((tool) => [tool.id, tool]));
  return (
    <div className="mt-7 space-y-10">
      <section aria-labelledby="ai-micro-tools-direct-answer" className="rounded-2xl border border-border bg-surface p-5 sm:p-7">
        <h2 id="ai-micro-tools-direct-answer" className="text-xl font-semibold">Choose a writing task</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">{AI_MICRO_TOOLS_HUB_DIRECT_ANSWER}</p>
        <p className="mt-3 text-xs text-muted">{tools.length} registered tools, grouped by the kind of content or task they help prepare.</p>
      </section>
      {AI_MICRO_TOOL_CLUSTERS.map((cluster) => {
        const clusterTools = cluster.toolIds.map((id) => byId.get(id)).filter((tool): tool is ToolMeta => tool !== undefined);
        if (clusterTools.length === 0) return null;
        return (
          <section key={cluster.id} id={"ai-" + cluster.id} aria-labelledby={"ai-" + cluster.id + "-heading"}>
            <div className="mb-4">
              <h2 id={"ai-" + cluster.id + "-heading"} className="text-xl font-semibold">{cluster.title}</h2>
              <p className="mt-1 max-w-3xl text-sm leading-6 text-muted">{cluster.description}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {clusterTools.map((tool) => <ToolCard key={tool.id} tool={tool} />)}
            </div>
          </section>
        );
      })}
      <section aria-labelledby="ai-micro-tools-using-heading" className="rounded-2xl border border-border bg-surface p-5 sm:p-7">
        <h2 id="ai-micro-tools-using-heading" className="text-xl font-semibold">How to use an enV writing tool</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-muted">
          <li>Choose the tool that matches the output you need.</li>
          <li>Enter the topic, source text, audience and other details requested by that tool.</li>
          <li>Generate the draft, review the result and correct any details that are incomplete or inaccurate.</li>
          <li>Check relevant platform, brand, privacy and publishing requirements before using the content.</li>
        </ol>
      </section>
      <section aria-labelledby="ai-micro-tools-faq-heading">
        <h2 id="ai-micro-tools-faq-heading" className="mb-3 text-xl font-semibold">Questions about AI micro-tools</h2>
        <div className="space-y-3">
          <details className="rounded-xl border border-border bg-surface px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium">What can I create with these tools?</summary>
            <p className="mt-3 text-sm leading-6 text-muted">The category includes focused utilities for short copy, social posts, product text, emails, prompts, outlines, FAQs, meeting materials and text editing. Each tool page explains its specific task.</p>
          </details>
          <details className="rounded-xl border border-border bg-surface px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium">Does every tool use an AI model?</summary>
            <p className="mt-3 text-sm leading-6 text-muted">The category contains different kinds of writing utilities. Check the selected tool's interface and processing notice for the capabilities and requirements that apply to that task.</p>
          </details>
          <details className="rounded-xl border border-border bg-surface px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium">Can I publish the generated text without reviewing it?</summary>
            <p className="mt-3 text-sm leading-6 text-muted">Review every draft first. Confirm names, figures, product details, rights, claims, links and platform requirements before publishing or sending it.</p>
          </details>
          <details className="rounded-xl border border-border bg-surface px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium">How do I choose between similar writing tools?</summary>
            <p className="mt-3 text-sm leading-6 text-muted">Choose by the exact output: for example, a general headline, a YouTube title, a product title, a short caption or a full product description. Each page describes the intended task and input.</p>
          </details>
        </div>
      </section>
    </div>
  );
}

export function AiMicroToolDiscovery({ tool }: { tool: ToolMeta }) {
  const content = aiMicroToolDiscoveryFor(tool.id);
  if (!content) return null;
  const relatedTools = content.related.map((id) => getToolById(id))
    .filter((item): item is ToolMeta => item !== undefined)
    .filter((item) => item.id !== tool.id && item.status !== "planned");

  return (
    <section className="mt-8 space-y-8" aria-labelledby="ai-micro-tool-answer">
      <div>
        <h2 id="ai-micro-tool-answer" className="text-xl font-semibold">What the {tool.name} does</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">{content.directAnswer}</p>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <section aria-labelledby="ai-micro-tool-howto">
          <h3 id="ai-micro-tool-howto" className="text-lg font-semibold">How to use it</h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-muted">
            {content.howTo.map((step) => <li key={step}>{step}</li>)}
          </ol>
        </section>
        <section aria-labelledby="ai-micro-tool-uses">
          <h3 id="ai-micro-tool-uses" className="text-lg font-semibold">Common uses</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-muted">
            {content.useCases.map((useCase) => <li key={useCase}>{useCase}</li>)}
          </ul>
        </section>
      </div>
      <section aria-labelledby="ai-micro-tool-limits" className="rounded-xl border border-border bg-surface p-4">
        <h3 id="ai-micro-tool-limits" className="font-semibold">Review before using the result</h3>
        <p className="mt-2 text-sm leading-6 text-muted">{content.limitations}</p>
      </section>
      <section aria-labelledby="ai-micro-tool-faqs">
        <h3 id="ai-micro-tool-faqs" className="mb-3 text-lg font-semibold">Frequently asked questions</h3>
        <div className="space-y-3">
          {content.faqs.map((item) => (
            <details key={item.question} className="rounded-xl border border-border bg-surface px-4 py-3">
              <summary className="cursor-pointer text-sm font-medium">{item.question}</summary>
              <p className="mt-3 text-sm leading-6 text-muted">{item.answer}</p>
            </details>
          ))}
        </div>
      </section>
      {relatedTools.length > 0 ? (
        <section aria-labelledby="ai-micro-tool-related">
          <h3 id="ai-micro-tool-related" className="mb-3 text-lg font-semibold">Related writing tools</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {relatedTools.map((related) => (
              <Link key={related.id} to={toolPath(related)} className="rounded-xl border border-border bg-surface p-4 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                <span className="text-sm font-semibold text-fg">{related.name}</span>
                <span className="mt-1 block text-xs leading-5 text-muted">{aiMicroToolDiscoveryFor(related.id)?.cardDescription ?? related.description}</span>
              </Link>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted"><Link to="/tools/ai" className="font-medium text-accent underline underline-offset-4">Browse all AI micro-tools</Link></p>
        </section>
      ) : null}
    </section>
  );
}
