import type { ToolMeta } from "@/types/tool";
import { ToolCard } from "@/components/tools/tool-card";
import { toolPath } from "@/lib/registry";
import {
  AI_MICRO_TOOLS_CATEGORY,
  aiMicroToolClusters,
  aiMicroToolContent,
  aiMicroToolFaqs,
  aiMicroToolRelatedTools,
  aiMicroToolTier,
} from "@/lib/ai-micro-tools-discovery";

function FaqList({ items }: { items: { question: string; answer: string }[] }) {
  return (
    <div className="space-y-4">
      {items.map((item) => (
        <article key={item.question} className="border-b border-border pb-4 last:border-0">
          <h3 className="font-semibold text-fg">{item.question}</h3>
          <p className="mt-2 text-sm leading-7 text-muted">{item.answer}</p>
        </article>
      ))}
    </div>
  );
}

export function AiMicroToolsCategoryDiscovery({ tools }: { tools: ToolMeta[] }) {
  const clusters = aiMicroToolClusters(tools);
  const tierCounts = {
    A: tools.filter((tool) => aiMicroToolTier(tool.id) === "A").length,
    B: tools.filter((tool) => aiMicroToolTier(tool.id) === "B").length,
    C: tools.filter((tool) => aiMicroToolTier(tool.id) === "C").length,
  };

  return (
    <div className="mt-7 space-y-10">
      <section aria-labelledby="ai-micro-tools-direct-answer" className="rounded-2xl border border-border bg-surface p-5 sm:p-7">
        <h2 id="ai-micro-tools-direct-answer" className="text-xl font-semibold">Find a writing tool for the task</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">{AI_MICRO_TOOLS_CATEGORY.directAnswer}</p>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">{AI_MICRO_TOOLS_CATEGORY.intro}</p>
        <p className="mt-4 text-xs text-muted">
          {tools.length} registered tools · {tierCounts.A} priority-one pages · {tierCounts.B} priority-two pages · {tierCounts.C} supporting pages
        </p>
      </section>

      <nav aria-label="AI micro-tool task clusters" className="flex flex-wrap gap-2">
        {clusters.map((cluster) => (
          <a
            key={cluster.id}
            href={"#ai-cluster-" + cluster.id}
            className="inline-flex min-h-10 items-center rounded-full border border-border px-3 py-2 text-xs font-semibold text-fg underline-offset-4 hover:bg-surface-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {cluster.label} ({cluster.tools.length})
          </a>
        ))}
      </nav>

      {clusters.map((cluster) => (
        <section key={cluster.id} id={"ai-cluster-" + cluster.id} aria-labelledby={"ai-cluster-heading-" + cluster.id}>
          <div className="mb-4">
            <h2 id={"ai-cluster-heading-" + cluster.id} className="text-2xl font-semibold">{cluster.label}</h2>
            <p className="mt-1 max-w-4xl text-sm leading-6 text-muted">{cluster.description}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {cluster.tools.map((tool) => {
              const copy = aiMicroToolContent(tool.id);
              return (
                <article key={tool.id} id={"ai-tool-" + tool.id} className="min-w-0">
                  <ToolCard tool={tool} />
                  {copy ? (
                    <p className="px-1 pt-2 text-xs leading-5 text-muted">
                      Primary search: {copy.primaryKeyword}
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>
      ))}

      <section aria-labelledby="ai-micro-tools-faq">
        <div className="mb-4">
          <h2 id="ai-micro-tools-faq" className="text-2xl font-semibold">AI micro-tools questions</h2>
          <p className="mt-1 text-sm leading-6 text-muted">General guidance for choosing and reviewing these writing utilities.</p>
        </div>
        <FaqList items={AI_MICRO_TOOLS_CATEGORY.faqs} />
      </section>

      <p className="text-xs leading-6 text-muted">
        Each tool page describes its own inputs, expected output and limitations. Processing and access requirements can differ between operations; follow the notice shown on the selected page.
      </p>
    </div>
  );
}

export function AiMicroToolDiscovery({ tool, tools }: { tool: ToolMeta; tools: ToolMeta[] }) {
  const copy = aiMicroToolContent(tool.id);
  if (!copy) return null;
  const related = aiMicroToolRelatedTools(tool, tools);
  const faqs = aiMicroToolFaqs(tool.id);

  return (
    <section className="mt-8 space-y-7 border-t border-border pt-7" aria-labelledby={"ai-discovery-" + tool.id}>
      <section>
        <h2 id={"ai-discovery-" + tool.id} className="text-xl font-semibold">What does {tool.name} do?</h2>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">{copy.directAnswer}</p>
      </section>

      <section aria-labelledby={"ai-steps-" + tool.id}>
        <h3 id={"ai-steps-" + tool.id} className="text-lg font-semibold">How to use this tool</h3>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-7 text-muted">
          <li>Read the purpose and input labels shown in the tool above.</li>
          <li>Provide {copy.inputs.charAt(0).toLowerCase() + copy.inputs.slice(1)}</li>
          <li>Generate the draft and compare the complete result with the information you supplied.</li>
          <li>Verify facts, names, numbers, links and destination requirements before reusing the result.</li>
        </ol>
        <p className="mt-3 text-sm leading-7 text-muted">{copy.example}</p>
      </section>

      <section aria-labelledby={"ai-limits-" + tool.id} className="rounded-xl border border-border bg-surface p-4 sm:p-5">
        <h3 id={"ai-limits-" + tool.id} className="font-semibold">Inputs and important limitations</h3>
        <p className="mt-2 text-sm leading-7 text-muted"><strong>Inputs:</strong> {copy.inputs}</p>
        <p className="mt-2 text-sm leading-7 text-muted"><strong>Review:</strong> {copy.limitation}</p>
      </section>

      <section aria-labelledby={"ai-faq-" + tool.id}>
        <h3 id={"ai-faq-" + tool.id} className="mb-4 text-lg font-semibold">Frequently asked questions</h3>
        <FaqList items={faqs} />
      </section>

      {related.length > 0 ? (
        <section aria-labelledby={"ai-related-" + tool.id}>
          <h3 id={"ai-related-" + tool.id} className="mb-3 text-lg font-semibold">Related writing tools</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((relatedTool) => (
              <div key={relatedTool.id}>
                <ToolCard tool={relatedTool} />
                <a href={toolPath(relatedTool)} className="sr-only">Open {relatedTool.name}</a>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </section>
  );
}
