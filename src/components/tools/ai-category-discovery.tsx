import type { ReactNode } from "react";

export function AiCategoryDiscovery({
  description,
  blurb,
}: {
  description: string;
  blurb?: string;
}) {
  return (
    <details className="mt-8 rounded-xl border border-border bg-surface p-4">
      <summary className="cursor-pointer text-base font-semibold text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        About enV AI micro-tools
      </summary>
      <div className="mt-4 max-w-4xl space-y-3 text-sm leading-7 text-muted">
        <p>{description}</p>
        {blurb ? <p className="font-medium text-fg">{blurb}</p> : null}
      </div>
    </details>
  );
}
