import { test, expect } from "bun:test";
import { entriesToTranscript } from "../../extensions/transcript.ts";

const msg = (role: string, content: unknown) => ({
  type: "message",
  id: "x",
  timestamp: "t",
  message: { role, content },
});

test("renders user text", () => {
  const t = entriesToTranscript([msg("user", [{ type: "text", text: "hello" }])]);
  expect(t).toBe("[user] hello");
});

test("strips encrypted thinking blobs", () => {
  const t = entriesToTranscript([
    msg("assistant", [
      { type: "thinking", thinking: "", thinkingSignature: "x".repeat(2000) },
      { type: "text", text: "answer" },
    ]),
  ]);
  expect(t).toContain("[assistant] answer");
  expect(t).toContain("(thinking x1)");
  expect(t).not.toContain("thinkingSignature");
  expect(t.length).toBeLessThan(120);
});

test("renders tool calls compactly", () => {
  const t = entriesToTranscript([
    msg("assistant", [{ type: "toolCall", name: "bash", arguments: { command: "ls" } }]),
  ]);
  expect(t).toContain("→ tool bash");
  expect(t).toContain("ls");
});

test("collapses bashExecution role", () => {
  const t = entriesToTranscript([
    {
      type: "message",
      id: "x",
      timestamp: "t",
      message: { role: "bashExecution", command: "git status", output: "On branch main" },
    },
  ]);
  expect(t).toContain("[bash] $ git status");
  expect(t).toContain("On branch main");
});

test("includes compaction-summary entries", () => {
  const t = entriesToTranscript([
    { type: "compaction", id: "x", timestamp: "t", summary: "earlier we did X" },
  ]);
  expect(t).toContain("[compaction-summary] earlier we did X");
});

test("truncates beyond maxChars", () => {
  const big = "y".repeat(2000);
  const t = entriesToTranscript([msg("assistant", [{ type: "text", text: big }])], 200);
  expect(t.length).toBeLessThan(400);
  expect(t).toContain("truncated");
});
