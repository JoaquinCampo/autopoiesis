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
