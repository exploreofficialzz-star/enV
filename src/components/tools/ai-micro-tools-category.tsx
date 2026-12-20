import { useMemo, useState } from "react";
import { AI_MICRO_TOOL_CLUSTERS, AI_MICRO_TOOL_CORE_IDS, AI_MICRO_TOOL_SEO_CONTENT } from "@/lib/ai/micro-tools-seo";
import { ToolAppIcon } from "@/components/tools/tool-app-icon";
import type { ToolMeta } from "@/types/tool";
import { toolPath } from "@/lib/registry";

export function AiMicroToolsCategory({ tools }: { tools: readonly ToolMeta[] }) {
  const [query, setQuery] = useState("");
  const toolById = useMemo(() => new Map(tools.map((tool) => [tool.id, tool])), [tools]);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matches = (tool: ToolMeta) => {
    if (!normalizedQuery) return true;
    const copy = AI_MICRO_TOOL_SEO_CONTENT[tool.id as keyof typeof AI_MICRO_TOOL_SEO_CONTENT];
    return [tool.name, copy?.seoDescription ?? tool.description, ...tool.keywords, ...tool.tags, copy?.cluster ?? ""]
      .join(" ").toLocaleLowerCase().includes(normalizedQuery);
  };
  const coreTools = AI_MICRO_TOOL_CORE_IDS.map((id) => toolById.get(id)).filter((tool): tool is ToolMeta => Boolean(tool) && matches(tool!));
  const clusterTools = AI_MICRO_TOOL_CLUSTERS.map((cluster) => ({
    ...cluster,
    tools: cluster.tools.map((id) => toolById.get(id)).filter((tool): tool is ToolMeta => Boolean(tool) && matches(tool!)),
  }));

  return (
    <div className="mt-7 space-y-9">
      <section aria-labelledby="ai-micro-tools-introduction" className="max-w-4xl">
        <h2 id="ai-micro-tools-introduction" className="text-xl font-semibold">Short-form drafting and refinement tools</h2>
        <p className="mt-3 text-sm leading-7 text-muted">
          enV's AI micro-tools group 28 focused utilities for preparing short-form content and work materials — from image text alternatives and prompts to product copy, captions, meeting notes and general rewrites. The collection includes template-based drafting and selected optional AI-assisted actions; a category label does not imply a single execution method. Open a tool to review its inputs, limitations, processing disclosure and access requirements before running an action.
        </p>
      </section>

      <section aria-labelledby="ai-micro-tools-search" className="max-w-2xl">
        <label htmlFor="ai-micro-tools-search" className="block text-sm font-semibold">Find an AI micro-tool</label>
        <input
          id="ai-micro-tools-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by task, tool or topic"
          className="mt-2 min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
          autoComplete="off"
        />
        <p className="mt-2 text-xs text-muted" aria-live="polite">
          {normalizedQuery ? `${tools.filter(matches).length} matching tools` : `${tools.length} tools across 7 task groups`}
        </p>
      </section>

      <section aria-labelledby="ai-micro-tools-core">
        <div className="mb-3">
          <h2 id="ai-micro-tools-core" className="text-xl font-semibold">Core workflows</h2>
          <p className="mt-1 text-sm text-muted">Eight priority tools for common content, prompt and career-writing tasks.</p>
        </div>
        {coreTools.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {coreTools.map((tool) => (
              <a key={tool.id} href={toolPath(tool)} className="group flex min-h-36 flex-col rounded-xl border border-border bg-surface p-4 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                <ToolAppIcon tool={tool} className="size-9" />
                <span className="mt-3 text-sm font-semibold text-fg group-hover:text-accent">{tool.name}</span>
                <span className="mt-1 line-clamp-3 text-xs leading-5 text-muted">{AI_MICRO_TOOL_SEO_CONTENT[tool.id as keyof typeof AI_MICRO_TOOL_SEO_CONTENT]?.seoDescription ?? tool.description}</span>
                <span className="mt-auto flex justify-end pt-3 text-xs font-semibold text-accent">Open tool <span aria-hidden="true">→</span></span>
              </a>
            ))}
          </div>
        ) : <p className="text-sm text-muted">No core workflow matches this search.</p>}
      </section>

      <section aria-labelledby="ai-micro-tools-directory">
        <div className="mb-4">
          <h2 id="ai-micro-tools-directory" className="text-xl font-semibold">All 28 tools by task</h2>
          <p className="mt-1 text-sm text-muted">Choose a task group to find the tool whose inputs and output match your work.</p>
        </div>
        <div className="space-y-8">
          {clusterTools.map((cluster) => (
            <section key={cluster.id} aria-labelledby={`ai-cluster-${cluster.id}`}>
              <div className="mb-3">
                <h3 id={`ai-cluster-${cluster.id}`} className="text-lg font-semibold">{cluster.title}</h3>
                <p className="mt-1 max-w-3xl text-sm text-muted">{cluster.description}</p>
              </div>
              {cluster.tools.length ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {cluster.tools.map((tool) => (
                    <a key={tool.id} href={toolPath(tool)} className="group flex min-h-28 flex-col rounded-xl bg-surface p-4 shadow-[var(--shadow-border)] transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                      <span className="flex items-center gap-2">
                        <ToolAppIcon tool={tool} className="size-8" />
                        <span className="text-sm font-semibold text-fg group-hover:text-accent">{tool.name}</span>
                      </span>
                      <span className="mt-2 line-clamp-2 text-xs leading-5 text-muted">{AI_MICRO_TOOL_SEO_CONTENT[tool.id as keyof typeof AI_MICRO_TOOL_SEO_CONTENT]?.seoDescription ?? tool.description}</span>
                      <span className="mt-auto flex justify-end pt-2 text-xs font-semibold text-accent">Open tool <span aria-hidden="true">→</span></span>
                    </a>
                  ))}
                </div>
              ) : <p className="text-sm text-muted">No tools in this group match the current search.</p>}
            </section>
          ))}
        </div>
        {normalizedQuery && tools.filter(matches).length === 0 ? (
          <p className="mt-5 rounded-lg border border-border p-4 text-sm text-muted">No matching tools. Try another task or keyword.</p>
        ) : null}
      </section>

      <section aria-labelledby="ai-micro-tools-workflows" className="rounded-xl border border-border bg-surface p-5">
        <h2 id="ai-micro-tools-workflows" className="text-lg font-semibold">Suggested workflows</h2>
        <ul className="mt-3 grid gap-3 text-sm leading-6 text-muted sm:grid-cols-2">
          <li><a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/content-brief-generator">Content Brief Generator</a> → <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/blog-outline-generator">Blog Outline Generator</a> → <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/meta-description-generator">Meta Description Generator</a> for a planned article.</li>
          <li><a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/prompt-generator">Prompt Generator</a> and <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/prompt-improver">Prompt Improver</a> to prepare and refine instructions for a separate model.</li>
          <li><a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/ai-meeting-agenda-generator">AI Meeting Agenda Generator</a> → <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/meeting-action-items">Meeting Action Item Formatter</a> to structure a meeting and its follow-up.</li>
          <li><a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/rewrite-helper">Rewrite Helper</a>, <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/expand-helper">Expand Text Helper</a> and <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/shorten-helper">Shorten Text Helper</a> for different editing tasks.</li>
        </ul>
      </section>

      <section aria-labelledby="ai-micro-tools-faq">
        <h2 id="ai-micro-tools-faq" className="text-xl font-semibold">AI micro-tools: common questions</h2>
        <div className="mt-3 divide-y divide-border border-y border-border">
          <details className="py-3">
            <summary className="cursor-pointer text-sm font-semibold">Does every tool send content to an AI model?</summary>
            <p className="mt-2 text-sm leading-6 text-muted">No single processing method applies to the whole category. It includes template-based drafting, deterministic text operations and selected optional AI-assisted actions. Check the notice beside the specific action before submitting text or files.</p>
          </details>
          <details className="py-3">
            <summary className="cursor-pointer text-sm font-semibold">What access requirements apply?</summary>
            <p className="mt-2 text-sm leading-6 text-muted">Access requirements can differ by tool and by action. Follow the enV access prompt shown on the tool page; the category listing does not replace that action-specific information.</p>
          </details>
          <details className="py-3">
            <summary className="cursor-pointer text-sm font-semibold">What is a practical workflow for planning a blog post?</summary>
            <p className="mt-2 text-sm leading-6 text-muted">Start with a <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/content-brief-generator">content brief</a>, turn the approved brief into a <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/blog-outline-generator">blog outline</a>, then draft a <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ai/meta-description-generator">meta description</a> from the finished page summary. Verify research and factual claims separately.</p>
          </details>
          <details className="py-3">
            <summary className="cursor-pointer text-sm font-semibold">Which enV service is this directory about?</summary>
            <p className="mt-2 text-sm leading-6 text-muted">This directory is enV at <a className="font-semibold text-accent underline underline-offset-4" href="https://envtools.store">envtools.store</a>, operated by chAs Technologies LLC. Confirm the domain when bookmarking or citing the service; similarly named websites and products are separate entities.</p>
          </details>
        </div>
      </section>

      <section aria-labelledby="ai-micro-tools-related">
        <h2 id="ai-micro-tools-related" className="text-lg font-semibold">Explore related enV tools</h2>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <a className="font-semibold text-accent underline underline-offset-4" href="/tools/marketing">Marketing tools</a>
          <a className="font-semibold text-accent underline underline-offset-4" href="/tools/social">Social media tools</a>
          <a className="font-semibold text-accent underline underline-offset-4" href="/tools/ecommerce">E-commerce tools</a>
          <a className="font-semibold text-accent underline underline-offset-4" href="/tools/career">Career tools</a>
        </div>
      </section>
    </div>
  );
}
