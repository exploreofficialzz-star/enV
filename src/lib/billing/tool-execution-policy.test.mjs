import assert from "node:assert/strict";
import test from "node:test";
import { classifyToolExecutionAction } from "./tool-execution-policy.mjs";

test("real operation buttons start an execution", () => {
  for (const label of [
    "Run tool", "Calculate", "Convert & download", "Generate cards", "Analyze audio",
    "Process & download", "Inspect PDF", "Scan code", "Extract audio", "Transcribe video",
    "Create note", "Execute query", "Build URL", "Render preview", "Export file",
    "Preview first",
  ]) {
    assert.equal(classifyToolExecutionAction(label), "execute", label);
  }
});

test("output actions are completion actions, not execution starts", () => {
  assert.equal(classifyToolExecutionAction("Copy"), "output");
  assert.equal(classifyToolExecutionAction("Download"), "output");
  assert.equal(classifyToolExecutionAction("Save"), "output");
  assert.equal(classifyToolExecutionAction("Save vCard"), "output");
  assert.equal(classifyToolExecutionAction("Exchange"), "execute");
  assert.equal(classifyToolExecutionAction("Save vCard"), "output");
});

test("input preparation, navigation and timer controls do not start paid usage", () => {
  for (const label of [
    "Select file", "Browse", "Choose a file", "Open", "Home", "Save", "Start", "Pause",
    "Resume", "Lap", "Skip", "Stop Exchange", "Stop regex run", "Cancel processing", "Enter URL",
    "Allow this field during Exchange", "View guide",
  ]) {
    assert.equal(classifyToolExecutionAction(label), "ignore", label);
  }
});

test("editing controls invalidate prior output without starting a new operation", () => {
  for (const label of ["Add element", "Remove", "Apply", "Change format", "Lock swatch", "Restore version", "Reset"]) {
    assert.equal(classifyToolExecutionAction(label), "edit", label);
  }
});
