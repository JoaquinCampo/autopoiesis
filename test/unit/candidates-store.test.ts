import { test, expect, beforeEach, afterEach } from "bun:test";
import {
  appendCandidate,
  readCandidates,
  compactCandidates,
  upsertCandidate,
} from "../../extensions/state.ts";
import { mkdtempSync, rmSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { Candidate } from "../../extensions/types.ts";

let dir: string;
let candidatesPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "candidates-test-"));
  candidatesPath = join(dir, "candidates.jsonl");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const c = (id: string, status: Candidate["status"] = "weak"): Candidate => ({
  id,
  kind: "tool",
  summary: `c-${id}`,
  evidence: [{ session_id: "s1", timestamp: "t1", snippet: "x", confidence: 0.6 }],
  cumulative_confidence: 0.6,
  status,
  evidence_hash: `h-${id}`,
});

test("readCandidates returns empty for missing file", () => {
  expect(readCandidates(candidatesPath)).toEqual([]);
});

test("appendCandidate writes JSONL line", () => {
  appendCandidate(candidatesPath, c("a"));
  appendCandidate(candidatesPath, c("b"));
  const all = readCandidates(candidatesPath);
  expect(all.map(x => x.id)).toEqual(["a", "b"]);
});

test("upsertCandidate replaces by id when present", () => {
  appendCandidate(candidatesPath, c("a"));
  const updated = { ...c("a"), summary: "updated" };
  upsertCandidate(candidatesPath, updated);
  const all = readCandidates(candidatesPath);
  expect(all).toHaveLength(1);
  expect(all[0]!.summary).toBe("updated");
});

test("compactCandidates removes graduated and rejected entries", () => {
  appendCandidate(candidatesPath, c("a", "weak"));
  appendCandidate(candidatesPath, c("b", "graduated"));
  appendCandidate(candidatesPath, c("c", "rejected"));
  appendCandidate(candidatesPath, c("d", "weak"));
  compactCandidates(candidatesPath);
  const all = readCandidates(candidatesPath);
  expect(all.map(x => x.id).sort()).toEqual(["a", "d"]);
});
