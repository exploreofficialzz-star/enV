import { createContext, useContext } from "react";

export type ToolExecutionOutcome = "success" | "failure" | "cancelled";
export type ToolExecutionStartOptions = { onlyIfNotCompleted?: boolean };
export type ToolExecutionTelemetry = {
  /** Start a real user-requested operation. Returns false when the current output was already charged. */
  start: (entryPoint: string, options?: ToolExecutionStartOptions) => boolean;
  /** Mark the current output stale after the user changes its inputs or configuration. */
  invalidate: () => void;
  /** Complete the current operation; only a successful result may settle its reservation. */
  finish: (outcome: ToolExecutionOutcome, errorCode?: string) => void;
};

export const ToolExecutionTelemetryContext = createContext<ToolExecutionTelemetry | null>(null);

export function useToolExecutionTelemetry() {
  return useContext(ToolExecutionTelemetryContext);
}
