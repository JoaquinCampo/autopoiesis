import { test, expect, beforeEach, afterEach } from "bun:test";
import {
  writeDraft,
  promoteDraftToProposal,
  archiveRejected,
  listPendingProposals,
  loadProposal,
  archiveApproved,
} from "../../extensions/state.ts";
import { mkdtempSync, rmSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { Proposal } from "../../extensions/types.ts";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "proposal-test-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const p = (id: string): Proposal => ({
  id,
  candidate: {
    id, kind: "tool", summary: "s", evidence: [],
    cumulative_confidence: 1.5, status: "graduated", evidence_hash: "h",
  },
  name: `tool_${id}`, kind: "tool", scope: "project",
  code: "export default () => {};", rationale: "r",
  generated_at: "2026-01-01",
});

test("writeDraft creates draft file", () => {
  writeDraft(root, p("a"));
  expect(existsSync(join(root, "proposals", "a.draft.json"))).toBe(true);
});

test("promoteDraftToProposal moves draft to proposal", () => {
  writeDraft(root, p("a"));
  const verdict = { verdict: "APPROVE" as const, reasons: [], full_report: "ok" };
  promoteDraftToProposal(root, "a", verdict);
  expect(existsSync(join(root, "proposals", "a.draft.json"))).toBe(false);
  expect(existsSync(join(root, "proposals", "a.proposal.json"))).toBe(true);
  const loaded = loadProposal(root, "a");
  expect(loaded?.advisor_verdict?.verdict).toBe("APPROVE");
});

test("listPendingProposals returns only .proposal.json files", () => {
  writeDraft(root, p("a"));
  writeDraft(root, p("b"));
  promoteDraftToProposal(root, "a", { verdict: "APPROVE", reasons: [], full_report: "ok" });
  const pending = listPendingProposals(root);
  expect(pending.map(x => x.id)).toEqual(["a"]);
});

test("archiveRejected moves draft to rejected/<reason>/", () => {
  writeDraft(root, p("a"));
  archiveRejected(root, "a", "syntax", "did not compile");
  expect(existsSync(join(root, "rejected", "syntax", "a.json"))).toBe(true);
  expect(existsSync(join(root, "proposals", "a.draft.json"))).toBe(false);
});

test("archiveApproved moves proposal to approved/<id>.json", () => {
  writeDraft(root, p("a"));
  promoteDraftToProposal(root, "a", { verdict: "APPROVE", reasons: [], full_report: "ok" });
  archiveApproved(root, "a");
  expect(existsSync(join(root, "approved", "a.json"))).toBe(true);
  expect(existsSync(join(root, "proposals", "a.proposal.json"))).toBe(false);
});
