const EXECUTION_ACTION = /\b(?:run|calculate|convert|generate|analy[sz]e|process|format|validate|inspect|scan|encode|decode|resize|compress|extract|transcribe|create|execute|search|lookup|compare|merge|split|build|render|submit|export|archive|make|capture|record|take photo|remove background|create icon|cutout|chroma key|organize|rename|find|estimate|draft|plan|check|test|rotate|preview)\b/i;
const OUTPUT_ACTION = /\b(?:copy|download|save)\b/i;
const EDIT_ACTION = /\b(?:clear|add|remove|swap|change|edit|apply|lock|unlock|pin|restore|reset)\b/i;

/**
 * Classifies a tool-interface action without treating file selection, input editing,
 * timer controls, or page navigation as a completed tool operation.
 * Copy/download actions are handled by their output components after success.
 */
export function classifyToolExecutionAction(label) {
  const value = typeof label === "string" ? label.trim() : "";
  if (!value) return "ignore";
  if (/^(?:stop|cancel|pause|resume|skip)\b/i.test(value)) return "ignore";
  if (/^exchange$/i.test(value)) return "execute";
  if (EXECUTION_ACTION.test(value)) return "execute";
  if (OUTPUT_ACTION.test(value)) return "output";
  if (EDIT_ACTION.test(value)) return "edit";
  return "ignore";
}
