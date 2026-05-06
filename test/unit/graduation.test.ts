import { test, expect } from "bun:test";
import { applySynthesizerOutput } from "../../extensions/synthesizer.ts";
import type { Candidate, SynthesizerOutput } from "../../extensions/types.ts";

const cand = (id: string, evidence: number[] = [], status: Candidate["status"] = "weak"): Candidate => ({
  id, kind: "tool", summary: id,
  evidence: evidence.map((c, i) => ({
    session_id: `s${i}`, timestamp: `t${i}`, snippet: "x", confidence: c,
  })),
  cumulative_confidence: evidence.reduce((a, b) => a + b, 0),
  status, evidence_hash: id,
});

test("new evidence below floor is dropped", () => {
  const existing: Candidate[] = [];
  const out: SynthesizerOutput = {
    candidates_updated: [],
    candidates_new: [{
      id: "n1", kind: "tool", summary: "x",
      evidence: [{ session_id: "s", timestamp: "t", snippet: "x", confidence: 0.3 }],
    }],
    graduations: [],
  };
  const result = applySynthesizerOutput(existing, out);
  expect(result.updated.find(c => c.id === "n1")).toBeUndefined();
});

test("evidence at or above floor is kept", () => {
  const existing: Candidate[] = [];
  const out: SynthesizerOutput = {
    candidates_updated: [],
    candidates_new: [{
      id: "n1", kind: "tool", summary: "x",
      evidence: [{ session_id: "s", timestamp: "t", snippet: "x", confidence: 0.6 }],
    }],
    graduations: [],
  };
  const result = applySynthesizerOutput(existing, out);
  expect(result.updated.find(c => c.id === "n1")).toBeDefined();
});

test("cumulative confidence past threshold marks status graduated", () => {
  const existing: Candidate[] = [cand("c1", [0.6])];
  const out: SynthesizerOutput = {
    candidates_updated: [{
      id: "c1",
      evidence_added: { session_id: "s2", timestamp: "t2", snippet: "x", confidence: 1.0 },
      summary: "x",
    }],
    candidates_new: [],
    graduations: [],
  };
  const result = applySynthesizerOutput(existing, out);
  const updated = result.updated.find(c => c.id === "c1")!;
  expect(updated.cumulative_confidence).toBeGreaterThanOrEqual(1.5);
  expect(updated.status).toBe("graduated");
  expect(result.graduatedIds).toContain("c1");
});

test("synthesizer-supplied graduations are honored", () => {
  const existing: Candidate[] = [cand("c1", [0.8, 0.8])];
  const out: SynthesizerOutput = {
    candidates_updated: [],
    candidates_new: [],
    graduations: [{
      candidate_id: "c1", name: "tool_x", kind: "tool",
      code: "export default () => {};", rationale: "r",
    }],
  };
  const result = applySynthesizerOutput(existing, out);
  expect(result.graduatedIds).toContain("c1");
  expect(result.graduations).toHaveLength(1);
});
