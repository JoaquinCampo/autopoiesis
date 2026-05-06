import { test, expect, beforeEach, afterEach } from "bun:test";
import { parseAdvisorOutput, routeVerdict } from "../../extensions/reviewer.ts";
import {
  writeDraft,
  loadProposal,
} from "../../extensions/state.ts";
import { mkdtempSync, rmSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { Proposal } from "../../extensions/types.ts";

let root: string;

beforeEach(() => { root = mkdtempSync(join(tmpdir(), "reviewer-test-")); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

const proposal = (id: string): Proposal => ({
  id,
  candidate: { id, kind: "tool", summary: "s", evidence: [], cumulative_confidence: 1.5, status: "graduated", evidence_hash: "h" },
  name: `t_${id}`, kind: "tool", scope: "project",
  code: "export default () => {};", rationale: "r", generated_at: "2026",
});

test("parses APPROVE verdict", () => {
  const r = parseAdvisorOutput(`{"verdict":"APPROVE","reasons":["ok"],"full_report":"clean"}`);
  expect(r?.verdict).toBe("APPROVE");
});

test("parses REVISE with suggested_diff", () => {
  const r = parseAdvisorOutput(`{"verdict":"REVISE","reasons":["missing await"],"suggested_diff":"...","full_report":"x"}`);
  expect(r?.verdict).toBe("REVISE");
  expect(r?.suggested_diff).toBeDefined();
});

test("returns null on malformed", () => {
  expect(parseAdvisorOutput("not json")).toBeNull();
  expect(parseAdvisorOutput(`{"verdict":"BOGUS","reasons":[],"full_report":""}`)).toBeNull();
});

test("APPROVE promotes draft to proposal", () => {
  writeDraft(root, proposal("a"));
  routeVerdict(root, "a", { verdict: "APPROVE", reasons: ["ok"], full_report: "x" });
  expect(loadProposal(root, "a")?.advisor_verdict?.verdict).toBe("APPROVE");
});

test("REJECT archives to rejected/advisor", () => {
  writeDraft(root, proposal("a"));
  routeVerdict(root, "a", { verdict: "REJECT", reasons: ["unsafe"], full_report: "x" });
  expect(existsSync(join(root, "rejected", "advisor", "a.json"))).toBe(true);
});

test("REVISE archives to rejected/advisor with diff captured", () => {
  writeDraft(root, proposal("a"));
  routeVerdict(root, "a", { verdict: "REVISE", reasons: ["fix"], suggested_diff: "diff", full_report: "x" });
  expect(existsSync(join(root, "rejected", "advisor", "a.json"))).toBe(true);
});
