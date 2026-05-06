import { writeFileSync, renameSync, mkdirSync } from "fs";
import { dirname } from "path";

export function atomicWrite(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, content);
  renameSync(tmp, path);
}

import { existsSync, readFileSync, appendFileSync } from "fs";
import type { Candidate } from "./types.ts";

export function readCandidates(path: string): Candidate[] {
  if (!existsSync(path)) return [];
  const lines = readFileSync(path, "utf8").split("\n").filter(Boolean);
  const out: Candidate[] = [];
  for (const line of lines) {
    try { out.push(JSON.parse(line) as Candidate); } catch { /* skip corrupt lines */ }
  }
  return out;
}

export function appendCandidate(path: string, candidate: Candidate): void {
  const dir = path.replace(/\/[^/]+$/, "");
  mkdirSync(dir, { recursive: true });
  appendFileSync(path, JSON.stringify(candidate) + "\n");
}

export function upsertCandidate(path: string, candidate: Candidate): void {
  const all = readCandidates(path);
  const idx = all.findIndex(c => c.id === candidate.id);
  if (idx === -1) {
    all.push(candidate);
  } else {
    all[idx] = candidate;
  }
  atomicWrite(path, all.map(c => JSON.stringify(c)).join("\n") + (all.length ? "\n" : ""));
}

export function compactCandidates(path: string): void {
  const kept = readCandidates(path).filter(c => c.status === "weak");
  atomicWrite(path, kept.map(c => JSON.stringify(c)).join("\n") + (kept.length ? "\n" : ""));
}

import { rmSync as fsRm } from "fs";
import { readdirSync } from "fs";
import { join } from "path";
import type { Proposal, AdvisorVerdict } from "./types.ts";

const proposalsDir = (root: string) => join(root, "proposals");
const rejectedDir = (root: string, reason: string) => join(root, "rejected", reason);
const approvedDir = (root: string) => join(root, "approved");

export function writeDraft(root: string, proposal: Proposal): void {
  atomicWrite(
    join(proposalsDir(root), `${proposal.id}.draft.json`),
    JSON.stringify(proposal, null, 2),
  );
}

export function loadProposal(root: string, id: string): Proposal | null {
  const path = join(proposalsDir(root), `${id}.proposal.json`);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as Proposal;
}

export function promoteDraftToProposal(root: string, id: string, verdict: AdvisorVerdict): void {
  const draftPath = join(proposalsDir(root), `${id}.draft.json`);
  const proposalPath = join(proposalsDir(root), `${id}.proposal.json`);
  const draft = JSON.parse(readFileSync(draftPath, "utf8")) as Proposal;
  draft.advisor_verdict = verdict;
  atomicWrite(proposalPath, JSON.stringify(draft, null, 2));
  fsRm(draftPath);
}

export function archiveRejected(
  root: string,
  id: string,
  reason: "syntax" | "advisor" | "user" | "self-modification",
  detail: string,
): void {
  const draftPath = join(proposalsDir(root), `${id}.draft.json`);
  const proposalPath = join(proposalsDir(root), `${id}.proposal.json`);
  const sourcePath = existsSync(draftPath) ? draftPath : proposalPath;
  if (!existsSync(sourcePath)) return;
  const data = JSON.parse(readFileSync(sourcePath, "utf8"));
  data.rejected_reason = detail;
  atomicWrite(join(rejectedDir(root, reason), `${id}.json`), JSON.stringify(data, null, 2));
  fsRm(sourcePath);
}

export function archiveApproved(root: string, id: string): void {
  const proposalPath = join(proposalsDir(root), `${id}.proposal.json`);
  if (!existsSync(proposalPath)) return;
  const data = readFileSync(proposalPath, "utf8");
  atomicWrite(join(approvedDir(root), `${id}.json`), data);
  fsRm(proposalPath);
}

export function listPendingProposals(root: string): Proposal[] {
  const dir = proposalsDir(root);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(f => f.endsWith(".proposal.json"))
    .map(f => JSON.parse(readFileSync(join(dir, f), "utf8")) as Proposal);
}

import type { ApprovedManifest, ApprovedEntry, ProjectsIndex } from "./types.ts";

export function readManifest(root: string): ApprovedManifest {
  const path = join(root, "approved", "manifest.json");
  if (!existsSync(path)) return { tools: [], extensions: [] };
  return JSON.parse(readFileSync(path, "utf8")) as ApprovedManifest;
}

export function appendApproved(
  root: string,
  kind: "tool" | "extension",
  entry: ApprovedEntry,
): void {
  const m = readManifest(root);
  const list = kind === "tool" ? m.tools : m.extensions;
  if (list.find(e => e.id === entry.id)) return;
  list.push(entry);
  atomicWrite(join(root, "approved", "manifest.json"), JSON.stringify(m, null, 2));
}

export function readProjectsIndex(path: string): ProjectsIndex {
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, "utf8")) as ProjectsIndex;
}

export function upsertProjectIndex(
  path: string,
  projectPath: string,
  data: { last_seen_iso: string; approved_tool_names: string[] },
): void {
  const idx = readProjectsIndex(path);
  idx[projectPath] = data;
  atomicWrite(path, JSON.stringify(idx, null, 2));
}

export function promoteApproved(proposal: Proposal, targetDir: string, root: string): void {
  mkdirSync(targetDir, { recursive: true });
  const filename = `${proposal.name}.ts`;
  const targetPath = join(targetDir, filename);
  atomicWrite(targetPath, proposal.code);
  appendApproved(root, proposal.kind, {
    name: proposal.name,
    id: proposal.id,
    approved_at: new Date().toISOString(),
    source_candidate_id: proposal.candidate.id,
  });
  archiveApproved(root, proposal.id);
}
