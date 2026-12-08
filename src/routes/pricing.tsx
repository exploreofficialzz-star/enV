import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Bot, Calculator, Coins, FileCog, ShieldCheck, Sparkles, Wallet, Zap, BookOpen } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { seoPageHead, pageSchema } from "@/lib/seo-metadata";
export const Route = createFileRoute("/pricing")({
  head: () => seoPageHead({
    title: "enV Pricing | Wallet, Guest Access and Tool Usage",
    description: "Understand enV's live Web wallet funding, 100 enV tokens per USD dollar reference, approved per-tool usage charges and ad-supported guest access for eligible Web tools.",
    path: "/pricing",
    structuredData: pageSchema("enV pricing", "Live wallet funding, usage-based tool access and ad-supported guest access for eligible Web tools.", "/pricing")
  }),
  component: Pricing
});
const usageExamples = [
  { title: "Guest Web access", tokens: "No sign-up required", value: "Eligible tools unlock after ad consent and a successful Adsterra placement load" },
  { title: "Approved local tools", tokens: "Rate shown per tool", value: "The server reserves the approved amount and settles successful runs" },
  { title: "Cloud and media work", tokens: "Measured and approved", value: "Input size, duration, processing and provider cost determine eligibility" },
  { title: "AI and advanced workflows", tokens: "Cost-specific access", value: "Remote model or workflow costs are not guessed from local-tool rates" },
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
            enV is a cross-platform tools and software platform for professional workspaces, software development, design, business and commerce, creative and media production, productivity, communication and everyday work. Eligible Web tools can be used as a guest without signing up; account-based access and live Wallet funding are available for tools that use approved enV token rates.
          </p>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
            <Link to="/token-guide" className="inline-flex items-center gap-2 text-sm font-semibold text-accent underline underline-offset-4"><BookOpen size={16} aria-hidden="true" /> Explore token guide <ArrowRight size={15} aria-hidden="true" /></Link>
            <Link to="/wallet" className="inline-flex items-center gap-2 text-sm font-semibold text-accent underline underline-offset-4"><Wallet size={16} aria-hidden="true" /> Open Wallet <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </header>
        <section className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="How enV access works">
          <article className="rounded-2xl border border-border bg-surface p-4">
            <span className="mb-3 grid size-10 place-items-center rounded-xl bg-surface-2 text-fg"><ShieldCheck size={20} aria-hidden="true" /></span>
            <h2 className="font-semibold text-fg">Guest access on eligible Web tools</h2>
            <p className="mt-2 text-sm leading-6 text-muted">No enV account is required for this guest path. It is ad-supported and unlocks only after you choose advertising consent and an eligible Adsterra placement loads successfully.</p>
          </article>
          <article className="rounded-2xl border border-border bg-surface p-4">
            <span className="mb-3 grid size-10 place-items-center rounded-xl bg-surface-2 text-fg"><Calculator size={20} aria-hidden="true" /></span>
            <h2 className="font-semibold text-fg">Approved per-tool rates</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Signed-in users can use enV tokens for tools with an owner-approved tariff. The applicable rate is resolved by the server for the selected tool.</p>
          </article>
          <article className="rounded-2xl border border-border bg-surface p-4">
            <span className="mb-3 grid size-10 place-items-center rounded-xl bg-surface-2 text-fg"><FileCog size={20} aria-hidden="true" /></span>
            <h2 className="font-semibold text-fg">Cloud and media processing</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Remote work is priced only when the relevant usage dimensions and provider costs can be measured and approved. A local-tool rate is never reused as a guessed cloud charge.</p>
          </article>
          <article className="rounded-2xl border border-border bg-surface p-4">
            <span className="mb-3 grid size-10 place-items-center rounded-xl bg-surface-2 text-fg"><Bot size={20} aria-hidden="true" /></span>
            <h2 className="font-semibold text-fg">AI and advanced capabilities</h2>
            <p className="mt-2 text-sm leading-6 text-muted">AI, Studios, Labs, sandbox and other excluded tools follow their own access requirements. Premium access does not mean unlimited compute.</p>
          </article>
        </section>
        <section className="mt-8 rounded-2xl border border-border p-5 sm:p-6" aria-labelledby="token-reference-heading">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-muted">Fixed enV token accounting reference</p>
              <h2 id="token-reference-heading" className="mt-1 text-3xl font-semibold tracking-tight text-fg">100 enV tokens = USD $1.00</h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">One enV token has a USD $0.01 reference value. enV tokens are prepaid internal usage credits, not AI model tokens. The dollar amount is a non-cash accounting reference and is not withdrawable or transferable value.</p>
            </div>
            <div className="flex shrink-0 items-center gap-2 rounded-xl bg-surface-2 px-4 py-3 text-sm text-fg"><Coins size={20} aria-hidden="true" /> Wallet balances and activity</div>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {usageExamples.map((example) => (
              <div key={example.title} className="rounded-xl border border-border px-4 py-4">
                <p className="text-sm text-muted">Access model</p><p className="mt-1 font-semibold text-fg">{example.title}</p>
                <p className="mt-2 text-sm font-medium text-fg">{example.tokens}</p><p className="mt-1 text-xs leading-5 text-muted">{example.value}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs leading-5 text-muted">Purchased enV tokens do not expire. The reference value is an accounting rule; the customer-facing checkout amount is quoted in the supported local currency before payment.</p>
        </section>
        <section className="mt-8 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-border p-5">
            <div className="flex items-center gap-2"><Wallet size={20} aria-hidden="true" /><h2 className="font-semibold text-fg">Live Web Wallet funding</h2></div>
            <p className="mt-2 text-sm leading-6 text-muted">Wallet funding is enabled in production. Nigeria is routed through the configured Paystack merchant account. Eligible customers outside Nigeria may use Flutterwave V4 where the detected country, currency and payment method are supported. The Wallet checks availability for your location and shows the customer-facing options before checkout.</p>
            <Link to="/wallet" className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-accent underline-offset-4 hover:underline">Open Wallet <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
          <div className="rounded-2xl border border-border p-5">
            <div className="flex items-center gap-2"><Zap size={20} aria-hidden="true" /><h2 className="font-semibold text-fg">How token charges are settled</h2></div>
            <p className="mt-2 text-sm leading-6 text-muted">For a tool with an approved rate, the server reserves tokens before execution and settles the reservation after a successful result. Failed or cancelled runs release the reservation. Tools without an approved price are not charged using an invented estimate.</p>
          </div>
        </section>
        <section className="mt-8 rounded-2xl border border-border bg-surface-2 p-5" aria-labelledby="guest-access-heading">
          <div className="flex items-center gap-2"><Sparkles size={20} aria-hidden="true" /><h2 id="guest-access-heading" className="font-semibold text-fg">What ad-supported guest access means</h2></div>
          <p className="mt-2 text-sm leading-6 text-muted">Ads are limited to eligible active Web tool pages; they are not placed across every enV page. AI, Studios, Labs, sandbox, frontier/premium and other excluded capabilities do not use this guest-ad path and may require an account and token access. If an ad placement is blocked or fails to load, the guest tool does not unlock through advertising.</p>
          <p className="mt-2 text-sm leading-6 text-muted">This is a Web access model. Android and iOS keep their separate native account, token and offline-access rules; Web Adsterra settings do not turn on native advertising.</p>
        </section>
        <aside className="mt-8 rounded-2xl border border-border bg-surface-2 p-5">
          <h2 className="font-semibold text-fg">Before a metered operation</h2>
          <p className="mt-2 text-sm leading-6 text-muted">The applicable approved tool rate or measured-cost quote must be available before tokens are reserved. Generic operation examples and early estimates are not active prices. The server verifies the tariff and wallet balance; a client-supplied amount cannot set the charge.</p>
        </aside>
      </main>
    </AppShell>
  );
}
