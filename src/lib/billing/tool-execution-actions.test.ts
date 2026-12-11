import assert from "node:assert/strict";
import test from "node:test";
import { isToolExecutionActionLabel } from "./tool-execution-actions.ts";

test("recognizes common tool execution actions across tool families", () => {
  for (const label of [
    "Run", "Calculate", "Solve circuit", "Convert file", "Generate image",
    "Analyze audio", "Process files", "Format JSON", "Validate input",
    "Check contrast", "Test connection", "Encode", "Decrypt", "Hash file",
    "Resize image", "Compress archive", "Extract audio", "Transcribe",
    "Translate text", "Build scene", "Render output", "Submit job",
    "Simulate motion", "Optimize image", "Detect objects", "Take photo",
    "Remove background", "Create icon", "Cutout", "Chroma key",
  ]) {
    assert.equal(isToolExecutionActionLabel(label), true, label);
  }
});

test("does not treat navigation, downloads, preferences or routine controls as billable operations", () => {
  for (const label of [
    "See more related tools", "Show more", "View details", "More options",
    "Export evidence", "Download backup", "Open Wallet", "Open settings",
    "Save", "Save project", "Reset", "Clear input", "Copy output", "Paste",
    "Close", "Back", "Next", "Edit settings", "Remove favorite",
  ]) {
    assert.equal(isToolExecutionActionLabel(label), false, label);
  }
});
