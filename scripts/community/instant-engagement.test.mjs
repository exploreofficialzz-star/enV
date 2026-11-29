import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const community = readFileSync("src/components/tools/tool-community-panel.tsx", "utf8");
const server = readFileSync("src/lib/community/community.server.ts", "utf8");

function section(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, "Expected source section: " + start);
  return source.slice(from, to);
}

test("like and dislike counters update before the reaction request resolves", () => {
  const reaction = section(community, "async function reactTo(", "async function submitComment(");
  assert.ok(reaction.indexOf("setFeed(") < reaction.indexOf('await post("/api/community/reactions"'));
  assert.match(reaction, /setFeed\(previous\)/, "failed reactions must roll back to the previous state");
  assert.doesNotMatch(reaction, /await refresh\(/, "reaction counts reconcile from the mutation response without a full-feed wait");
});

test("comment count and content update optimistically before posting", () => {
  const comment = section(community, "async function submitComment(", "async function removeComment(");
  assert.ok(comment.indexOf("setFeed(") < comment.indexOf('await post("/api/community/comments"'));
  assert.match(comment, /counts: \{ \.\.\.previous\.counts, comments: previous\.counts\.comments \+ 1 \}/);
  assert.match(comment, /setFeed\(previous\)/, "failed comment submissions must roll back");
});

test("views update optimistically and reconcile server-side daily deduplication", () => {
  const view = section(community, 'await refresh(id, controller.signal);', "if (error instanceof DOMException && error.name === \"AbortError\") return;");
  assert.ok(view.indexOf("setFeed(") < view.indexOf('await post("/api/community/view"'));
  assert.match(view, /viewResult\.recorded !== true/);
});

test("removing a root comment also removes its replies from the server count", () => {
  const deletion = section(server, "export async function deleteOwnCommunityComment", "export async function reportCommunityComment");
  assert.match(deletion, /parent_id=\$1/);
  assert.match(deletion, /removedCount/);
});
