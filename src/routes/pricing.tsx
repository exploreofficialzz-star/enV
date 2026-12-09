import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Bot, Calculator, Coins, FileCog, ShieldCheck, Sparkles, Wallet, Zap, BookOpen } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { seoPageHead, pageSchema } from "@/lib/seo-metadata";

export const Route = createFileRoute("/pricing")({
  head: () => seoPageHead({
    title: "enV Pricing | Wallet, Guest Access and Tool Usage",
    description: "Understand enV's live Web Wallet funding, 100 enV tokens per USD dollar reference, approved per-tool usage charges and ad-supported guest access for eligible Web tools.",
    path: "/pricing",
    structuredData: pageSchema("enV pricing", "Live Wallet funding, approved tool usage and ad-supported guest access for eligible Web tools.", "/pricing")
  }),
  component: Pricing
});

const usageExamples = [
  { title: "Eligible Web guest access", tokens: "No account required", value: "Ad-supported after consent and placement load" },
  { title: "Approved local tools", tokens: "Tool-specific rate", value: "Shown before a token-funded operation" },
  { title: "Cloud and media", tokens: "Measured cost only", value: "No guessed charges from local-tool rates" },
  { title: "AI and advanced workflows", tokens: "Approved cost required", value: "Remote provider usage is measured separately" },
];

function Pricing() {
  return (
    <AppShell>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <header className="max-w-3xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-border bg-surface-2 px-3 py-1 text-xs font-medium text-muted">
            <ShieldCheck size={14} aria-hidden="true" /> Guest access is ad-supported on eligible Web tools
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Clear access and usage pricing across enV</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-muted">
            enV brings professional workspaces, software development, design, business and commerce, creative and media production, documents, data workflows and everyday tools together across Web, Android and iOS. No enV account is required for this guest path on eligible active Web tools: access is ad-supported after explicit advertising consent and a successful eligible placement load. Other tools follow their own account and approved token-access requirements.
          </p>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
            <Link to="/token-guide" className="inline-flex items-center gap-2 text-sm font-semibold text-accent underline underline-offset-4"><BookOpen size={16} aria-hidden="true" /> Explore token guide <ArrowRight size={15} aria-hidden="true" /></Link>
            <Link to="/wallet" className="inline-flex items-center gap-2 text-sm font-semibold text-accent underline underline-offset-4"><Wallet size={16} aria-hidden="true" /> Open Wallet <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </header>

        <section className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Pricing model">
          <article className="rounded-2xl border border-border bg-surface p-4">
            <span className="mb-3 grid size-10 place-items-center rounded-xl bg-surface-2 text-fg"><Calculator size={20} aria-hidden="true" /></span>
            <h2 className="font-semibold text-fg">Local utilities</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Tool access follows the requirements shown for each operation. Eligible active Web tools support ad-funded guest access; other tools use their own access and token requirements.</p>
          </article>
          <article className="rounded-2xl border border-border bg-surface p-4">
            <span className="mb-3 grid size-10 place-items-center rounded-xl bg-surface-2 text-fg"><FileCog size={20} aria-hidden="true" /></span>
            <h2 className="font-semibold text-fg">Cloud processing</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Usage factors include pages, file size, duration, processing resources, and provider fees.</p>
          </article>
          <article className="rounded-2xl border border-border bg-surface p-4">
            <span className="mb-3 grid size-10 place-items-center rounded-xl bg-surface-2 text-fg"><Bot size={20} aria-hidden="true" /></span>
            <h2 className="font-semibold text-fg">AI Agent</h2>
            <p className="mt-2 text-sm leading-6 text-muted">A per-run budget should account for model usage, underlying tool calls, and bounded retries.</p>
          </article>
          <article className="rounded-2xl border border-border bg-surface p-4">
            <span className="mb-3 grid size-10 place-items-center rounded-xl bg-surface-2 text-fg"><Sparkles size={20} aria-hidden="true" /></span>
            <h2 className="font-semibold text-fg">Premium capabilities</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Access rules are explained before selection. Any metered execution is reflected in usage records.</p>
          </article>
        </section>

        <section className="mt-8 rounded-2xl border border-border p-5 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-muted">Fixed enV token accounting reference</p>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-3xl font-semibold tracking-tight text-fg">100 enV tokens = USD $1.00</span>
                <span className="text-sm text-muted">USD $0.01 reference per enV token; not cash, withdrawable or transferable</span>
              </div>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Wallet accounting uses integer milli-tokens, allowing fractional-token amounts without floating-point rounding errors.</p>
            </div>
            <div className="flex shrink-0 items-center gap-2 rounded-xl bg-surface-2 px-4 py-3 text-sm text-fg">
              <Coins size={20} aria-hidden="true" /> Balances and activity in Wallet
            </div>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {usageExamples.map((example) => (
              <div key={example.title} className="rounded-xl border border-border px-4 py-4">
                <p className="text-sm text-muted">Usage model</p>
                <p className="mt-1 font-semibold text-fg">{example.title}</p>
                <p className="mt-2 text-sm font-medium text-fg">{example.tokens}</p>
                <p className="mt-1 text-xs leading-5 text-muted">{example.value}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs leading-5 text-muted">Usage can vary by tool, input size, duration, output, retries, and provider fees. Review the applicable tool information before starting a metered operation.</p>
        </section>

        <section className="mt-8 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-border p-5">
            <div className="flex items-center gap-2"><Zap size={20} aria-hidden="true" /><h2 className="font-semibold text-fg">Pricing by the work performed</h2></div>
            <p className="mt-2 text-sm leading-6 text-muted">For an approved per-tool tariff, the server reserves the required tokens before execution and settles the reservation only after a successful result. Failed or cancelled runs release the reservation.</p>
          </div>
          <div className="rounded-2xl border border-border p-5">
            <div className="flex items-center gap-2"><Wallet size={20} aria-hidden="true" /><h2 className="font-semibold text-fg">One wallet view</h2></div>
            <p className="mt-2 text-sm leading-6 text-muted">Web Wallet funding is enabled in production. Payment methods and final checkout currency depend on the customer's country, supported currency and available merchant rails. The Wallet confirms the available options before payment.</p>
            <Link to="/wallet" className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-accent underline-offset-4 hover:underline">Open Wallet <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </section>

        <aside className="mt-8 rounded-2xl border border-border bg-surface-2 p-5">
          <h2 className="font-semibold text-fg">Before a metered operation</h2>
          <p className="mt-2 text-sm leading-6 text-muted">The server resolves the approved price for each token-funded tool and makes it available before reservation. Generic catalogue estimates are not automatically active tariffs. Cloud and AI work requires its own measured, approved cost; an unpriced remote operation is not charged using an invented local-tool estimate.</p>
        </aside>
      </main>
    </AppShell>
  );
}
