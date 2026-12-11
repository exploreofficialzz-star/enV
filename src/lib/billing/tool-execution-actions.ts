/**
 * Classifies user-visible tool controls that start a real tool operation.
 * This is intentionally separate from ordinary navigation, editing and settings.
 */
const EXECUTION_ACTION_LABEL = /\b(?:run|calculate|compute|solve|convert|generate|analy[sz]e|process|format|validate|verify|inspect|scan|check|test|encode|decode|encrypt|decrypt|hash|resize|compress|extract|transcribe|translate|summari[sz]e|create|execute|search|lookup|compare|merge|split|apply|build|render|submit|start|output|result|estimate|draft|plan|organize|rename|find|make|capture|record|simulate|optimi[sz]e|clean|repair|detect|recogni[sz]e|classify|predict|transform|parse|compile|audit|plot|graph|take photo|remove background|create icon|cutout|chroma key)\b/i;

const NON_OPERATION_CONTROL_LABEL = /^(?:(?:see|show|view|load|read)\s+(?:more|all|details|history|options|menu)|copy\s+(?:output|result|text|code|link))\b/i;

/** Returns true only when a control label indicates an execution/output action. */
export function isToolExecutionActionLabel(label: string): boolean {
  const normalized = label.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!normalized || NON_OPERATION_CONTROL_LABEL.test(normalized)) return false;
  return EXECUTION_ACTION_LABEL.test(normalized);
}
