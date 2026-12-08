import { useContext, useEffect } from "react";
import { ToolExecutionTelemetryContext } from "@/components/tools/tool-execution-context";
import { CopyButton } from "@/components/tools/copy-button";
import { downloadText } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";

export function ResultPanel({
  items,
  extraText,
  filename = "env-result.txt",
  autoComplete = true,
}: {
  items: { label: string; value: string; hint?: string; primary?: boolean }[];
  extraText?: string;
  filename?: string;
  autoComplete?: boolean;
}) {
  const telemetry = useContext(ToolExecutionTelemetryContext);
  const blob = extraText ?? items.map((i) => `${i.label}: ${i.value}`).join("\n");
  const downloadResult = () => {
    const shouldTrack = telemetry?.start("download_result", { onlyIfNotCompleted: true }) ?? false;
    try {
      downloadText(blob, filename);
      if (shouldTrack) telemetry?.finish("success");
    } catch {
      if (shouldTrack) telemetry?.finish("failure", "DOWNLOAD_FAILED");
    }
  };
  useEffect(() => {
    if (autoComplete && (items.length > 0 || extraText)) telemetry?.finish("success");
  }, [items, extraText, telemetry, autoComplete]);
  if (items.length === 0 && !extraText) return null;
  return (
    <div className="mt-6 w-full min-w-0 space-y-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <CopyButton text={blob} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={downloadResult}
        >
          <Download className="size-4" />
          Download
        </Button>
      </div>
      <dl className="w-full min-w-0 overflow-hidden divide-y divide-border rounded-lg bg-surface-2">
        {items.map((item) => (
          <div
            key={item.label}
            className="grid min-w-0 grid-cols-1 gap-1 px-3 py-3 sm:px-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,2fr)] lg:items-start lg:gap-4"
          >
            <dt className="min-w-0 text-sm text-muted" style={{ overflowWrap: "anywhere" }}>
              {item.label}
            </dt>
            <dd className="w-full min-w-0 max-w-full text-left lg:text-right">
              <span
                className={item.primary
                  ? "block w-full min-w-0 max-w-full text-lg font-semibold tabular-nums"
                  : "block w-full min-w-0 max-w-full text-sm font-medium tabular-nums"}
                style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}
              >
                {item.value}
              </span>
              {item.hint ? (
                <span className="mt-0.5 block w-full min-w-0 text-xs text-subtle" style={{ overflowWrap: "anywhere" }}>
                  {item.hint}
                </span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
      {extraText ? (
        <pre className="max-h-80 overflow-auto rounded-lg bg-ink px-4 py-3 font-mono text-xs leading-5 text-bg whitespace-pre-wrap [overflow-wrap:anywhere]">
          {extraText}
        </pre>
      ) : null}
    </div>
  );
}

export function CodeResult({
  code,
  filename,
}: {
  code: string;
  filename?: string;
}) {
  const telemetry = useContext(ToolExecutionTelemetryContext);
  const downloadCode = () => {
    const shouldTrack = telemetry?.start("download_result", { onlyIfNotCompleted: true }) ?? false;
    try {
      downloadText(code, filename ?? "env-output.txt");
      if (shouldTrack) telemetry?.finish("success");
    } catch {
      if (shouldTrack) telemetry?.finish("failure", "DOWNLOAD_FAILED");
    }
  };
  useEffect(() => {
    if (code) telemetry?.finish("success");
  }, [code, telemetry]);
  if (!code) return null;
  return (
    <div className="mt-6 space-y-3">
      <div className="flex flex-wrap gap-2">
        <CopyButton text={code} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={downloadCode}
        >
          <Download className="size-4" />
          Download
        </Button>
      </div>
      <pre
        tabIndex={0}
        aria-label="Formatted output"
        className="max-h-[28rem] overflow-auto rounded-lg bg-ink px-4 py-3 font-mono text-[14.4px] leading-6 text-bg whitespace-pre-wrap [overflow-wrap:anywhere]"
      >
        {code}
      </pre>
    </div>
  );
}
