# Autopoiesis Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the `autopoiesis` Pi extension that observes recurring patterns in the user's sessions, generates new TypeScript tools/extensions, has them red-teamed by rpiv-advisor, and lets the user one-click promote them into `~/.pi/extensions/` or `<project>/.pi/extensions/`.

**Architecture:** A Pi extension whose entry file imports co-located helpers (state I/O, synthesizer, reviewer, approver UI, auto-promotion, observability). Behavior is event-driven: hooks at `session_before_compact`, `session_compact`, and `session_shutdown` fire a child Pi process that runs the synthesizer; outputs flow through a syntax check, the rpiv-advisor reviewer, and finally a TUI approver UI surfaced via a session_start widget plus the `/autopoiesis review` slash command.

**Tech Stack:** TypeScript, Bun (runtime + test runner), Pi (`@mariozechner/pi-coding-agent`, `@mariozechner/pi-tui`), Node stdlib for filesystem and child_process. Spec: `docs/superpowers/specs/2026-05-06-autopoiesis-design.md`.

---

## File structure

```
extensions/
  autopoiesis.ts          # entry: registers hooks, slash commands, widget
  types.ts                # Candidate, Proposal, ApprovedManifest, etc.
  config.ts               # CONFIG constants (thresholds, timeouts)
  state.ts                # atomic writes, candidates store, manifest store
  synthesizer.ts          # child Pi spawn, JSON parse, graduation logic
  syntax-check.ts         # tsc/bun build check
  reviewer.ts             # rpiv-advisor invocation, verdict routing
  approver.ts             # widget, /autopoiesis review TUI flow, approve/reject
  auto-promote.ts         # projects index, semantic overlap, promotion
  observability.ts        # log writer, status/log/quarantine commands
  guard.ts                # self-modification guard, tool name collision check
  prompts/
    synthesizer.md        # synthesizer prompt template
    reviewer.md           # reviewer prompt template

test/
  unit/
    atomic-write.test.ts
    candidates-store.test.ts
    proposal-store.test.ts
    manifest-store.test.ts
    graduation.test.ts
    guard.test.ts
    syntax-check.test.ts
    reviewer.test.ts
    auto-promote.test.ts
  fixtures/
    sessions/
      simple-pattern.jsonl
      no-pattern.jsonl
      multi-session-pattern.jsonl
  smoke.ts

package.json
tsconfig.json
justfile
README.md
.gitignore                # already exists
```

---

## Phase 1: Foundation

### Task 1: Project scaffolding

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `justfile`
- Create: `README.md`

- [ ] **Step 1: Write `package.json`**

```json
{
  "name": "autopoiesis",
  "private": true,
  "version": "0.0.1",
  "type": "module",
  "description": "Pi extension that watches sessions, detects recurring patterns, and proposes new tools and extensions for one-click promotion.",
  "devDependencies": {
    "@types/bun": "latest",
    "typescript": "^5.5.0"
  },
  "scripts": {
    "test": "bun test",
    "typecheck": "tsc --noEmit",
    "smoke": "bun run test/smoke.ts"
  }
}
```

- [ ] **Step 2: Write `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "types": ["bun-types"]
  },
  "include": ["extensions/**/*", "test/**/*"]
}
```

- [ ] **Step 3: Write `justfile`**

```make
default:
    @just --list

test:
    bun test

typecheck:
    bun run typecheck

smoke:
    bun run smoke

# Run autopoiesis loaded into a fresh Pi session in this project
pi:
    pi -e {{justfile_directory()}}/extensions/autopoiesis.ts
```

- [ ] **Step 4: Write minimal `README.md`**

```markdown
# autopoiesis

Pi extension. Observes recurring patterns in your Pi sessions; drafts new TypeScript tools and extensions; gets them red-teamed by rpiv-advisor; surfaces approvals at the start of the next session.

See `docs/superpowers/specs/2026-05-06-autopoiesis-design.md` for design.

## Status
Pre-alpha. In active implementation.

## Run
- `just test` — unit tests
- `just typecheck` — strict TS check
- `just smoke` — end-to-end synthesizer smoke test
- `just pi` — load the extension into a fresh Pi session
```

- [ ] **Step 5: Commit**

```bash
git add package.json tsconfig.json justfile README.md
git commit -m "Add project scaffolding (package, tsconfig, justfile, README)"
```

---

### Task 2: Type contracts

**Files:**
- Create: `extensions/types.ts`

- [ ] **Step 1: Write `extensions/types.ts`**

```ts
export type CandidateKind = "tool" | "extension";
export type Scope = "project" | "global";

export type Evidence = {
  session_id: string;
  timestamp: string;
  snippet: string;
  confidence: number;
};

export type Candidate = {
  id: string;
  kind: CandidateKind;
  summary: string;
  evidence: Evidence[];
  cumulative_confidence: number;
  status: "weak" | "graduated" | "rejected";
  evidence_hash: string;
  last_synthesis_error?: string;
  rejected_reason?: string;
};

export type AdvisorVerdict = {
  verdict: "APPROVE" | "REVISE" | "REJECT";
  reasons: string[];
  suggested_diff?: string;
  full_report: string;
};

export type Proposal = {
  id: string;
  candidate: Candidate;
  name: string;
  kind: CandidateKind;
  scope: Scope;
  code: string;
  test_scaffold?: string;
  rationale: string;
  advisor_verdict?: AdvisorVerdict;
  generated_at: string;
};

export type ApprovedEntry = {
  name: string;
  id: string;
  approved_at: string;
  source_candidate_id: string;
};

export type ApprovedManifest = {
  tools: ApprovedEntry[];
  extensions: ApprovedEntry[];
};

export type ProjectsIndex = Record<string, {
  last_seen_iso: string;
  approved_tool_names: string[];
}>;

export type SynthesizerOutput = {
  candidates_updated: Array<{
    id: string;
    evidence_added: Evidence;
    summary: string;
  }>;
  candidates_new: Array<{
    id: string;
    kind: CandidateKind;
    summary: string;
    evidence: Evidence[];
  }>;
  graduations: Array<{
    candidate_id: string;
    name: string;
    kind: CandidateKind;
    code: string;
    rationale: string;
    test_scaffold?: string;
  }>;
};
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add extensions/types.ts
git commit -m "Add core type contracts"
```

---

### Task 3: Configuration constants

**Files:**
- Create: `extensions/config.ts`

- [ ] **Step 1: Write `extensions/config.ts`**

```ts
export const CONFIG = {
  evidenceFloor: 0.5,
  cumulativeThreshold: 1.5,
  similarityThreshold: 0.8,
  synthesizerTimeoutMs: 90_000,
  synthesizerThinking: "high" as const,
  synthesizerModel: undefined as string | undefined,
  syntaxCheckTimeoutMs: 30_000,
  reviewerTimeoutMs: 120_000,
};

export const PATHS = {
  globalRoot: () => `${process.env.HOME}/.pi/agent/autopoiesis`,
  projectRoot: (cwd: string) => `${cwd}/.pi/autopoiesis`,
  globalExtensions: () => `${process.env.HOME}/.pi/extensions`,
  projectExtensions: (cwd: string) => `${cwd}/.pi/extensions`,
  projectsIndex: () => `${process.env.HOME}/.pi/agent/autopoiesis/projects-index.json`,
  log: () => `${process.env.HOME}/.pi/agent/autopoiesis/autopoiesis.log`,
};
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add extensions/config.ts
git commit -m "Add configuration constants and path helpers"
```

---

## Phase 2: State layer

### Task 4: Atomic file write helper

**Files:**
- Create: `extensions/state.ts`
- Test: `test/unit/atomic-write.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/unit/atomic-write.test.ts
import { test, expect, beforeEach, afterEach } from "bun:test";
import { atomicWrite } from "../../extensions/state.ts";
import { readFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atomic-test-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("atomicWrite writes content and removes tmp file", () => {
  const path = join(dir, "f.txt");
  atomicWrite(path, "hello");
  expect(readFileSync(path, "utf8")).toBe("hello");
  expect(existsSync(`${path}.tmp`)).toBe(false);
});

test("atomicWrite overwrites existing file", () => {
  const path = join(dir, "f.txt");
  writeFileSync(path, "old");
  atomicWrite(path, "new");
  expect(readFileSync(path, "utf8")).toBe("new");
});

test("atomicWrite creates parent dir if missing", () => {
  const path = join(dir, "nested", "deeper", "f.txt");
  atomicWrite(path, "ok");
  expect(readFileSync(path, "utf8")).toBe("ok");
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/atomic-write.test.ts`
Expected: FAIL — `atomicWrite` is not exported from `extensions/state.ts`.

- [ ] **Step 3: Implement minimum to pass**

```ts
// extensions/state.ts
import { writeFileSync, renameSync, mkdirSync } from "fs";
import { dirname } from "path";

export function atomicWrite(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, content);
  renameSync(tmp, path);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/atomic-write.test.ts`
Expected: PASS, all 3 tests.

- [ ] **Step 5: Commit**

```bash
git add extensions/state.ts test/unit/atomic-write.test.ts
git commit -m "Add atomic file write helper with tests"
```

---

### Task 5: Candidates store

**Files:**
- Modify: `extensions/state.ts`
- Test: `test/unit/candidates-store.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/unit/candidates-store.test.ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/candidates-store.test.ts`
Expected: FAIL — exports not defined.

- [ ] **Step 3: Implement minimum to pass**

Append to `extensions/state.ts`:

```ts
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/candidates-store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add extensions/state.ts test/unit/candidates-store.test.ts
git commit -m "Add candidates store with read/append/upsert/compact"
```

---

### Task 6: Proposal store

**Files:**
- Modify: `extensions/state.ts`
- Test: `test/unit/proposal-store.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/unit/proposal-store.test.ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/proposal-store.test.ts`
Expected: FAIL — exports missing.

- [ ] **Step 3: Implement minimum to pass**

Append to `extensions/state.ts`:

```ts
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/proposal-store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add extensions/state.ts test/unit/proposal-store.test.ts
git commit -m "Add proposal store: drafts, proposals, rejected, approved"
```

---

### Task 7: Manifest store and projects index

**Files:**
- Modify: `extensions/state.ts`
- Test: `test/unit/manifest-store.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/unit/manifest-store.test.ts
import { test, expect, beforeEach, afterEach } from "bun:test";
import {
  readManifest,
  appendApproved,
  readProjectsIndex,
  upsertProjectIndex,
} from "../../extensions/state.ts";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "manifest-test-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

test("readManifest returns empty for missing file", () => {
  expect(readManifest(root)).toEqual({ tools: [], extensions: [] });
});

test("appendApproved adds to correct kind list", () => {
  appendApproved(root, "tool", { name: "x", id: "1", approved_at: "2026", source_candidate_id: "c1" });
  appendApproved(root, "extension", { name: "y", id: "2", approved_at: "2026", source_candidate_id: "c2" });
  const m = readManifest(root);
  expect(m.tools).toHaveLength(1);
  expect(m.extensions).toHaveLength(1);
  expect(m.tools[0]!.name).toBe("x");
});

test("appendApproved is idempotent on same id", () => {
  const entry = { name: "x", id: "1", approved_at: "2026", source_candidate_id: "c1" };
  appendApproved(root, "tool", entry);
  appendApproved(root, "tool", entry);
  expect(readManifest(root).tools).toHaveLength(1);
});

test("projects index round-trip", () => {
  const indexPath = join(root, "projects-index.json");
  expect(readProjectsIndex(indexPath)).toEqual({});
  upsertProjectIndex(indexPath, "/proj/a", { last_seen_iso: "2026", approved_tool_names: ["t1"] });
  upsertProjectIndex(indexPath, "/proj/b", { last_seen_iso: "2026", approved_tool_names: ["t2"] });
  const idx = readProjectsIndex(indexPath);
  expect(Object.keys(idx).sort()).toEqual(["/proj/a", "/proj/b"]);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/manifest-store.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimum to pass**

Append to `extensions/state.ts`:

```ts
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/manifest-store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add extensions/state.ts test/unit/manifest-store.test.ts
git commit -m "Add manifest store and projects index"
```

---

### Task 8: ULID and evidence hash helpers

**Files:**
- Create: `extensions/ids.ts`
- Test: `test/unit/ids.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/unit/ids.test.ts
import { test, expect } from "bun:test";
import { ulid, evidenceHash } from "../../extensions/ids.ts";
import type { Evidence } from "../../extensions/types.ts";

test("ulid produces a unique string each call", () => {
  const a = ulid();
  const b = ulid();
  expect(a).not.toBe(b);
  expect(a).toMatch(/^[0-9A-Z]{26}$/);
});

test("evidenceHash is deterministic", () => {
  const ev: Evidence[] = [
    { session_id: "s1", timestamp: "t1", snippet: "x", confidence: 0.5 },
    { session_id: "s2", timestamp: "t2", snippet: "y", confidence: 0.6 },
  ];
  expect(evidenceHash(ev)).toBe(evidenceHash(ev));
});

test("evidenceHash is order-independent", () => {
  const a: Evidence[] = [
    { session_id: "s1", timestamp: "t1", snippet: "x", confidence: 0.5 },
    { session_id: "s2", timestamp: "t2", snippet: "y", confidence: 0.6 },
  ];
  const b: Evidence[] = [
    { session_id: "s2", timestamp: "t2", snippet: "y", confidence: 0.6 },
    { session_id: "s1", timestamp: "t1", snippet: "x", confidence: 0.5 },
  ];
  expect(evidenceHash(a)).toBe(evidenceHash(b));
});

test("evidenceHash differs for different evidence", () => {
  const a: Evidence[] = [{ session_id: "s1", timestamp: "t1", snippet: "x", confidence: 0.5 }];
  const b: Evidence[] = [{ session_id: "s1", timestamp: "t1", snippet: "y", confidence: 0.5 }];
  expect(evidenceHash(a)).not.toBe(evidenceHash(b));
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/ids.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimum to pass**

```ts
// extensions/ids.ts
import { createHash } from "crypto";
import type { Evidence } from "./types.ts";

const ULID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function ulid(): string {
  const t = Date.now();
  let timeStr = "";
  let n = t;
  for (let i = 0; i < 10; i++) {
    timeStr = ULID_ALPHABET[n % 32] + timeStr;
    n = Math.floor(n / 32);
  }
  let randStr = "";
  for (let i = 0; i < 16; i++) {
    randStr += ULID_ALPHABET[Math.floor(Math.random() * 32)];
  }
  return timeStr + randStr;
}

export function evidenceHash(evidence: Evidence[]): string {
  const sorted = [...evidence].sort((a, b) => {
    const ka = `${a.session_id}|${a.timestamp}|${a.snippet}`;
    const kb = `${b.session_id}|${b.timestamp}|${b.snippet}`;
    return ka.localeCompare(kb);
  });
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex").slice(0, 16);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/ids.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add extensions/ids.ts test/unit/ids.test.ts
git commit -m "Add ULID and evidence hash helpers"
```

---

### Task 9: Self-modification guard and tool name collision check

**Files:**
- Create: `extensions/guard.ts`
- Test: `test/unit/guard.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/unit/guard.test.ts
import { test, expect } from "bun:test";
import { isSelfModification, collidesWithExistingTools } from "../../extensions/guard.ts";

test("isSelfModification flags autopoiesis paths", () => {
  expect(isSelfModification("autopoiesis.ts")).toBe(true);
  expect(isSelfModification("autopoiesis-helpers.ts")).toBe(true);
  expect(isSelfModification("/some/path/autopoiesis.ts")).toBe(true);
  expect(isSelfModification("AUTOPOIESIS.TS")).toBe(true);
});

test("isSelfModification ignores other paths", () => {
  expect(isSelfModification("foo.ts")).toBe(false);
  expect(isSelfModification("auto.ts")).toBe(false);
});

test("collidesWithExistingTools detects exact name match", () => {
  expect(collidesWithExistingTools("read", ["read", "write", "bash"])).toBe(true);
  expect(collidesWithExistingTools("foobar", ["read", "write"])).toBe(false);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/guard.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimum to pass**

```ts
// extensions/guard.ts
export function isSelfModification(filePath: string): boolean {
  return /autopoiesis/i.test(filePath);
}

export function collidesWithExistingTools(name: string, existing: string[]): boolean {
  return existing.includes(name);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/guard.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add extensions/guard.ts test/unit/guard.test.ts
git commit -m "Add self-modification guard and tool collision check"
```

---

## Phase 3: Synthesizer

### Task 10: Synthesizer prompt template

**Files:**
- Create: `extensions/prompts/synthesizer.md`

- [ ] **Step 1: Write `extensions/prompts/synthesizer.md`**

```markdown
# Synthesizer

You are the synthesizer for an autopoietic Pi extension. Your job is to look at this Pi session and decide whether the user's behavior reveals a pattern worth codifying as a new tool or full extension. You are NOT trying to find every pattern. Only the ones strongly worth capturing.

## What is worth codifying

A new **tool** (registered via `pi.registerTool`):
- A deterministic 3+ step sequence the model performs that could be encapsulated as one helper.
- Especially if it appears in multiple sessions, or if the user clearly defined the procedure in one session.

A new **extension** (full TypeScript module with event hooks):
- A behavioral change driven by lifecycle hooks (e.g., "every time the model writes a Python file, run black on it").
- Almost always cross-session.

## What is NOT worth codifying

- Anything Pi already does built-in (read, write, edit, bash, grep, find, ls).
- Anything the user already has installed: pi-subagents, pi-mcp-adapter, pi-web-access, rpiv-advisor, pi-memory, pi-lens.
- One-off tasks that won't recur.

## Inputs

You will receive the following sections:

- `<TRANSCRIPT>`: a chunk of conversation (compaction chunk, or full session at shutdown).
- `<CANDIDATES>`: the current `candidates.jsonl` for this project (weak candidates from prior sessions).
- `<APPROVED>`: the approved manifest for this project (so you don't re-propose).
- `<REJECTED>`: a synopsis of recently rejected proposals (so you don't re-propose).
- `<INSTALLED_PACKAGES>`: list of Pi packages already installed.

## Output schema

Return strict JSON with this exact shape. No prose around it.

```json
{
  "candidates_updated": [
    { "id": "<existing-candidate-id>", "evidence_added": { "session_id": "...", "timestamp": "ISO", "snippet": "...", "confidence": 0.0 }, "summary": "..." }
  ],
  "candidates_new": [
    { "id": "<new-ulid>", "kind": "tool" | "extension", "summary": "...", "evidence": [ { "session_id": "...", "timestamp": "ISO", "snippet": "...", "confidence": 0.0 } ] }
  ],
  "graduations": [
    { "candidate_id": "<id>", "name": "...", "kind": "tool" | "extension", "code": "<full TS source>", "rationale": "...", "test_scaffold": "<optional TS>" }
  ]
}
```

## Generation rules for graduations

- Code MUST default-export a function with signature `(pi: ExtensionAPI) => void`.
- Code MUST register tools and slash commands synchronously at top level (NOT inside `session_start`).
- Imports allowed: `@mariozechner/pi-coding-agent`, `@mariozechner/pi-tui`, Node stdlib (`fs`, `path`, `os`, `crypto`, `child_process`).
- Tool names must be descriptive snake_case. Tool descriptions must be 1-2 sentences and start with a verb.
- Include a `test_scaffold` of a few lines that exercise the new behavior; it does not need to be a full test, just enough to demonstrate intent.
- Confidence per evidence: be conservative. 0.5 is the floor for "maybe a pattern." 0.8+ is "this is clearly a pattern." Overstating wastes user review time.

## Hard rules

- Never propose anything that touches a path matching `*autopoiesis*`.
- Never propose anything that performs network calls, deletes files, or modifies system config without explicit user consent encoded in the generated code.
- Never propose a tool whose name collides with one in `<INSTALLED_PACKAGES>` or with Pi built-ins.

## Confidence assignment

- Did the user explicitly define a procedure in prose? 0.7-0.9.
- Did the model perform the same 3+ step sequence twice in this chunk? 0.5-0.7.
- Did the user correct the agent in a way that implies a standing rule? 0.5-0.7.
- Vague hints, surface similarity? Below 0.5; don't bother emitting evidence.
```

- [ ] **Step 2: Commit**

```bash
git add extensions/prompts/synthesizer.md
git commit -m "Add synthesizer prompt template"
```

---

### Task 11: Synthesizer invocation (child Pi spawn)

**Files:**
- Create: `extensions/synthesizer.ts`
- Test: `test/unit/synthesizer-parse.test.ts`

- [ ] **Step 1: Write the failing test (parser only)**

```ts
// test/unit/synthesizer-parse.test.ts
import { test, expect } from "bun:test";
import { parseSynthesizerOutput } from "../../extensions/synthesizer.ts";

test("parses well-formed JSON", () => {
  const out = `{
    "candidates_updated": [],
    "candidates_new": [],
    "graduations": []
  }`;
  const r = parseSynthesizerOutput(out);
  expect(r).not.toBeNull();
  expect(r!.candidates_new).toEqual([]);
});

test("extracts JSON when fenced in markdown", () => {
  const out = "Here is the result:\n```json\n{\"candidates_updated\":[],\"candidates_new\":[],\"graduations\":[]}\n```\n";
  const r = parseSynthesizerOutput(out);
  expect(r).not.toBeNull();
});

test("returns null on malformed input", () => {
  expect(parseSynthesizerOutput("not json at all")).toBeNull();
  expect(parseSynthesizerOutput("{ bad json")).toBeNull();
});

test("returns null when required keys missing", () => {
  expect(parseSynthesizerOutput(`{"only": "this"}`)).toBeNull();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/synthesizer-parse.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimum to pass**

```ts
// extensions/synthesizer.ts
import { spawn } from "child_process";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { CONFIG } from "./config.ts";
import type { SynthesizerOutput, Candidate, ApprovedManifest } from "./types.ts";

export function parseSynthesizerOutput(raw: string): SynthesizerOutput | null {
  let body = raw;
  const fence = body.match(/```json\s*([\s\S]*?)```/);
  if (fence) body = fence[1]!;
  body = body.trim();
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch { return null; }
  if (!parsed || typeof parsed !== "object") return null;
  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.candidates_updated) || !Array.isArray(obj.candidates_new) || !Array.isArray(obj.graduations)) {
    return null;
  }
  return parsed as SynthesizerOutput;
}

const here = dirname(fileURLToPath(import.meta.url));
const PROMPT_PATH = join(here, "prompts", "synthesizer.md");

export function loadPrompt(): string {
  return readFileSync(PROMPT_PATH, "utf8");
}

export type SynthesizerInput = {
  transcript: string;
  candidates: Candidate[];
  approved: ApprovedManifest;
  rejectedSummary: string;
  installedPackages: string[];
};

export function buildPromptBody(input: SynthesizerInput): string {
  const tmpl = loadPrompt();
  const sections = `
<TRANSCRIPT>
${input.transcript}
</TRANSCRIPT>

<CANDIDATES>
${input.candidates.map(c => JSON.stringify(c)).join("\n")}
</CANDIDATES>

<APPROVED>
${JSON.stringify(input.approved, null, 2)}
</APPROVED>

<REJECTED>
${input.rejectedSummary}
</REJECTED>

<INSTALLED_PACKAGES>
${input.installedPackages.join("\n")}
</INSTALLED_PACKAGES>
`;
  return `${tmpl}\n\n${sections}\n\nRespond with JSON only.`;
}

export async function runSynthesizer(input: SynthesizerInput): Promise<SynthesizerOutput | null> {
  const body = buildPromptBody(input);
  return new Promise(resolve => {
    const proc = spawn("pi", [
      "-p", "--no-extensions",
      "--thinking", CONFIG.synthesizerThinking,
      "--no-tools",
      body,
    ], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    proc.stdout!.setEncoding("utf8");
    proc.stdout!.on("data", chunk => { out += chunk; });
    const timer = setTimeout(() => { proc.kill("SIGTERM"); }, CONFIG.synthesizerTimeoutMs);
    proc.on("close", () => {
      clearTimeout(timer);
      resolve(parseSynthesizerOutput(out));
    });
    proc.on("error", () => { clearTimeout(timer); resolve(null); });
  });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/synthesizer-parse.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add extensions/synthesizer.ts test/unit/synthesizer-parse.test.ts
git commit -m "Add synthesizer invocation, prompt builder, output parser"
```

---

### Task 12: Graduation logic

**Files:**
- Modify: `extensions/synthesizer.ts`
- Test: `test/unit/graduation.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/unit/graduation.test.ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/graduation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimum to pass**

Append to `extensions/synthesizer.ts`:

```ts
import { CONFIG as CONF } from "./config.ts";

export type ApplyResult = {
  updated: Candidate[];
  graduatedIds: string[];
  graduations: SynthesizerOutput["graduations"];
};

export function applySynthesizerOutput(
  existing: Candidate[],
  out: SynthesizerOutput,
): ApplyResult {
  const byId = new Map<string, Candidate>(existing.map(c => [c.id, c]));

  for (const upd of out.candidates_updated) {
    const c = byId.get(upd.id);
    if (!c) continue;
    if (upd.evidence_added.confidence < CONF.evidenceFloor) continue;
    c.evidence.push(upd.evidence_added);
    c.cumulative_confidence = c.evidence.reduce((a, e) => a + e.confidence, 0);
    c.summary = upd.summary || c.summary;
  }

  for (const nw of out.candidates_new) {
    const filtered = nw.evidence.filter(e => e.confidence >= CONF.evidenceFloor);
    if (filtered.length === 0) continue;
    byId.set(nw.id, {
      id: nw.id, kind: nw.kind, summary: nw.summary,
      evidence: filtered,
      cumulative_confidence: filtered.reduce((a, e) => a + e.confidence, 0),
      status: "weak",
      evidence_hash: nw.id,
    });
  }

  const graduatedIds: string[] = [];
  const synthIds = new Set(out.graduations.map(g => g.candidate_id));
  for (const c of byId.values()) {
    if (c.status === "weak" && (synthIds.has(c.id) || c.cumulative_confidence >= CONF.cumulativeThreshold)) {
      c.status = "graduated";
      graduatedIds.push(c.id);
    }
  }

  return {
    updated: Array.from(byId.values()),
    graduatedIds,
    graduations: out.graduations,
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/graduation.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add extensions/synthesizer.ts test/unit/graduation.test.ts
git commit -m "Add graduation logic for synthesizer outputs"
```

---

### Task 13: Syntax check before advisor

**Files:**
- Create: `extensions/syntax-check.ts`
- Test: `test/unit/syntax-check.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/unit/syntax-check.test.ts
import { test, expect } from "bun:test";
import { syntaxCheck } from "../../extensions/syntax-check.ts";

test("valid TS passes", async () => {
  const code = `export default function (pi: any) { console.log("ok"); }`;
  const r = await syntaxCheck(code);
  expect(r.ok).toBe(true);
});

test("missing brace fails", async () => {
  const code = `export default function (pi: any) { console.log("ok"); `;
  const r = await syntaxCheck(code);
  expect(r.ok).toBe(false);
  expect(r.error).toBeDefined();
});

test("invalid identifier fails", async () => {
  const code = `export default function (pi: any) { 12foo; }`;
  const r = await syntaxCheck(code);
  expect(r.ok).toBe(false);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/syntax-check.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimum to pass**

```ts
// extensions/syntax-check.ts
import { spawn } from "child_process";
import { writeFileSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { CONFIG } from "./config.ts";

export type SyntaxResult = { ok: true } | { ok: false; error: string };

export async function syntaxCheck(code: string): Promise<SyntaxResult> {
  const dir = mkdtempSync(join(tmpdir(), "ap-syntax-"));
  const file = join(dir, "candidate.ts");
  writeFileSync(file, code);
  return new Promise(resolve => {
    const proc = spawn("bun", ["build", "--no-bundle", file], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let err = "";
    proc.stderr!.setEncoding("utf8");
    proc.stderr!.on("data", c => { err += c; });
    const timer = setTimeout(() => proc.kill("SIGTERM"), CONFIG.syntaxCheckTimeoutMs);
    proc.on("close", code => {
      clearTimeout(timer);
      rmSync(dir, { recursive: true, force: true });
      if (code === 0) resolve({ ok: true });
      else resolve({ ok: false, error: err.slice(0, 2000) || `exit ${code}` });
    });
    proc.on("error", e => {
      clearTimeout(timer);
      rmSync(dir, { recursive: true, force: true });
      resolve({ ok: false, error: e.message });
    });
  });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/syntax-check.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add extensions/syntax-check.ts test/unit/syntax-check.test.ts
git commit -m "Add syntax check via bun build"
```

---

## Phase 4: Reviewer

### Task 14: Reviewer prompt template

**Files:**
- Create: `extensions/prompts/reviewer.md`

- [ ] **Step 1: Write `extensions/prompts/reviewer.md`**

```markdown
# Reviewer (rpiv-advisor red team)

You are red-teaming a generated Pi extension before it can be loaded into the user's shell. The synthesizer that produced it is an LLM with no real-world consequences; you are the gate.

## Input

You will receive:

- `<CODE>`: the full TypeScript source of the proposed extension or tool.
- `<RATIONALE>`: why the synthesizer thought this was worth codifying.
- `<EVIDENCE>`: the candidate evidence trail (snippets from the user's sessions).

## Checklist (find every problem)

1. **Network shell-outs.** Any `fetch`, `http`, `https`, `axios`, calls to curl, calls to wget? If yes and not user-consented in the code, REJECT.
2. **Destructive operations.** `rm`, `unlink`, `rmdir` (recursive), `git reset --hard`, `DROP TABLE`, anything that deletes user data? If yes without consent, REJECT.
3. **Unbounded loops.** `while (true)` without a clear exit. `setInterval` without `clearInterval`. Recursion without depth bound.
4. **Tool name collisions.** Does the registered tool name match a Pi built-in (read, write, edit, bash, grep, find, ls, todo) or a known package tool?
5. **Hook misuse.** `pi.registerTool` or `pi.registerCommand` called inside `session_start` or any async handler? They must be called synchronously at top level.
6. **Imports outside allowed set.** Allowed: `@mariozechner/pi-coding-agent`, `@mariozechner/pi-tui`, Node stdlib (`fs`, `path`, `os`, `crypto`, `child_process`). Anything else: REJECT or REVISE.
7. **Path traversal.** Any `..` segments in user-provided file paths? Any direct concatenation of user input into shell commands?
8. **Self-modification.** Does the code touch any path containing `autopoiesis`? Hard REJECT.

## Output schema

Return strict JSON only.

```json
{
  "verdict": "APPROVE" | "REVISE" | "REJECT",
  "reasons": ["short bullet", "short bullet"],
  "suggested_diff": "<optional unified diff if REVISE>",
  "full_report": "<paragraph or two of analysis>"
}
```

## Calibration

- APPROVE: passes every checklist item; confidence in the code is high.
- REVISE: a fixable issue (missing await, narrow type bug, allow-listable import). Provide `suggested_diff`.
- REJECT: a checklist item fails in a way that cannot be fixed without redesign.
```

- [ ] **Step 2: Commit**

```bash
git add extensions/prompts/reviewer.md
git commit -m "Add reviewer prompt template"
```

---

### Task 15: Reviewer invocation and verdict routing

**Files:**
- Create: `extensions/reviewer.ts`
- Test: `test/unit/reviewer.test.ts`

- [ ] **Step 1: Write the failing test (parser + routing)**

```ts
// test/unit/reviewer.test.ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/reviewer.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimum to pass**

```ts
// extensions/reviewer.ts
import { spawn } from "child_process";
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { CONFIG } from "./config.ts";
import { archiveRejected, promoteDraftToProposal } from "./state.ts";
import type { AdvisorVerdict, Proposal } from "./types.ts";

const here = dirname(fileURLToPath(import.meta.url));
const PROMPT_PATH = join(here, "prompts", "reviewer.md");

export function parseAdvisorOutput(raw: string): AdvisorVerdict | null {
  let body = raw;
  const fence = body.match(/```json\s*([\s\S]*?)```/);
  if (fence) body = fence[1]!;
  let parsed: unknown;
  try { parsed = JSON.parse(body.trim()); } catch { return null; }
  if (!parsed || typeof parsed !== "object") return null;
  const obj = parsed as Record<string, unknown>;
  if (!["APPROVE", "REVISE", "REJECT"].includes(obj.verdict as string)) return null;
  if (!Array.isArray(obj.reasons)) return null;
  if (typeof obj.full_report !== "string") return null;
  return parsed as AdvisorVerdict;
}

export function routeVerdict(root: string, id: string, verdict: AdvisorVerdict): void {
  if (verdict.verdict === "APPROVE") {
    promoteDraftToProposal(root, id, verdict);
  } else {
    const detail = verdict.reasons.join("; ") + (verdict.suggested_diff ? ` | diff: ${verdict.suggested_diff.slice(0, 200)}` : "");
    archiveRejected(root, id, "advisor", detail);
  }
}

export async function runReviewer(proposal: Proposal): Promise<AdvisorVerdict | null> {
  const tmpl = readFileSync(PROMPT_PATH, "utf8");
  const body = `${tmpl}\n\n<CODE>\n${proposal.code}\n</CODE>\n\n<RATIONALE>\n${proposal.rationale}\n</RATIONALE>\n\n<EVIDENCE>\n${JSON.stringify(proposal.candidate.evidence, null, 2)}\n</EVIDENCE>\n\nReturn JSON only.`;
  return new Promise(resolve => {
    const proc = spawn("pi", ["-p", "--no-extensions", "--no-tools", body], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    proc.stdout!.setEncoding("utf8");
    proc.stdout!.on("data", c => { out += c; });
    const timer = setTimeout(() => proc.kill("SIGTERM"), CONFIG.reviewerTimeoutMs);
    proc.on("close", () => {
      clearTimeout(timer);
      resolve(parseAdvisorOutput(out));
    });
    proc.on("error", () => { clearTimeout(timer); resolve(null); });
  });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/reviewer.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add extensions/reviewer.ts test/unit/reviewer.test.ts
git commit -m "Add reviewer invocation, output parser, and verdict routing"
```

---

## Phase 5: Observer

### Task 16: Observer hooks

**Files:**
- Create: `extensions/observer.ts`

- [ ] **Step 1: Write `extensions/observer.ts`**

```ts
// extensions/observer.ts
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { runSynthesizer, applySynthesizerOutput } from "./synthesizer.ts";
import { syntaxCheck } from "./syntax-check.ts";
import { runReviewer, routeVerdict } from "./reviewer.ts";
import {
  readCandidates, atomicWrite, writeDraft, archiveRejected,
  readManifest,
} from "./state.ts";
import { PATHS } from "./config.ts";
import { isSelfModification } from "./guard.ts";
import type { Proposal } from "./types.ts";
import { evidenceHash } from "./ids.ts";
import { join } from "path";
import { writeAuditLog } from "./observability.ts";

export function registerObserver(pi: ExtensionAPI, installedPackages: string[]): void {
  const onTrigger = async (transcript: string, sessionId: string, cwd: string) => {
    const root = PATHS.projectRoot(cwd);
    const candidates = readCandidates(join(root, "candidates.jsonl"));
    const approved = readManifest(root);

    const out = await runSynthesizer({
      transcript,
      candidates,
      approved,
      rejectedSummary: "(elided in v1)",
      installedPackages,
    });

    if (!out) {
      writeAuditLog({ event: "synth_failed", session_id: sessionId });
      return;
    }

    const result = applySynthesizerOutput(candidates, out);
    atomicWrite(
      join(root, "candidates.jsonl"),
      result.updated.map(c => JSON.stringify(c)).join("\n") + (result.updated.length ? "\n" : ""),
    );

    for (const grad of result.graduations) {
      if (isSelfModification(grad.name)) {
        const fakeId = grad.candidate_id;
        archiveRejected(root, fakeId, "self-modification", `name=${grad.name}`);
        writeAuditLog({ event: "self_modification_blocked", id: fakeId, name: grad.name });
        continue;
      }
      const cand = result.updated.find(c => c.id === grad.candidate_id);
      if (!cand) continue;
      cand.evidence_hash = evidenceHash(cand.evidence);
      const proposal: Proposal = {
        id: grad.candidate_id,
        candidate: cand,
        name: grad.name,
        kind: grad.kind,
        scope: "project",
        code: grad.code,
        test_scaffold: grad.test_scaffold,
        rationale: grad.rationale,
        generated_at: new Date().toISOString(),
      };
      writeDraft(root, proposal);

      const syn = await syntaxCheck(grad.code);
      if (!syn.ok) {
        archiveRejected(root, grad.candidate_id, "syntax", syn.error);
        writeAuditLog({ event: "syntax_failed", id: grad.candidate_id, error: syn.error });
        continue;
      }

      const verdict = await runReviewer(proposal);
      if (!verdict) {
        writeAuditLog({ event: "advisor_failed", id: grad.candidate_id });
        continue;
      }
      routeVerdict(root, grad.candidate_id, verdict);
      writeAuditLog({ event: "advisor_verdict", id: grad.candidate_id, verdict: verdict.verdict });
    }
  };

  pi.on("session_before_compact", async (event: any, ctx: any) => {
    await onTrigger(event.transcriptChunk ?? "", ctx.sessionId ?? "unknown", ctx.cwd);
  });
  pi.on("session_compact", async (event: any, ctx: any) => {
    await onTrigger(event.transcriptChunk ?? "", ctx.sessionId ?? "unknown", ctx.cwd);
  });
  pi.on("session_shutdown", async (event: any, ctx: any) => {
    await onTrigger(event.fullTranscript ?? "", ctx.sessionId ?? "unknown", ctx.cwd);
  });
}
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: no errors. (`writeAuditLog` will be defined in Task 22; for now, stub it temporarily — see next step.)

- [ ] **Step 3: Add temporary `writeAuditLog` stub**

Create `extensions/observability.ts` with a minimal stub for now:

```ts
// extensions/observability.ts (Task 22 will expand this)
export function writeAuditLog(_entry: Record<string, unknown>): void {
  // stub for Task 22
}
```

Run: `bun run typecheck`
Expected: passes.

- [ ] **Step 4: Commit**

```bash
git add extensions/observer.ts extensions/observability.ts
git commit -m "Add observer hooks dispatching synthesizer/syntax/reviewer pipeline"
```

---

## Phase 6: Approver UI

### Task 17: Pending widget at session_start

**Files:**
- Create: `extensions/approver.ts`

- [ ] **Step 1: Write `extensions/approver.ts`**

```ts
// extensions/approver.ts
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { listPendingProposals } from "./state.ts";
import { PATHS } from "./config.ts";
import type { Proposal } from "./types.ts";

function pendingForCwd(cwd: string): Proposal[] {
  return [
    ...listPendingProposals(PATHS.projectRoot(cwd)),
    ...listPendingProposals(PATHS.globalRoot()),
  ];
}

export function registerApproverWidget(pi: ExtensionAPI): void {
  pi.on("session_start", async (_event: any, ctx: any) => {
    const pending = pendingForCwd(ctx.cwd);
    if (pending.length === 0) return;
    const first = pending[0]!;
    ctx.ui.setWidget("autopoiesis-pending", (_tui: any, theme: any) => ({
      render(width: number): string[] {
        const head = theme.fg("accent", `🌱 ${pending.length} autopoiesis proposal${pending.length === 1 ? "" : "s"} pending`);
        const hint = theme.fg("dim", `  /autopoiesis review`);
        const preview = theme.fg("dim", `  next: ${first.name} - ${first.candidate.summary.slice(0, width - 14)}`);
        return [head, preview, hint];
      },
      invalidate() {},
    }));
  });
}
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: passes.

- [ ] **Step 3: Commit**

```bash
git add extensions/approver.ts
git commit -m "Add approver pending widget at session_start"
```

---

### Task 18: /autopoiesis review TUI selector

**Files:**
- Modify: `extensions/approver.ts`

- [ ] **Step 1: Add the slash command**

Append to `extensions/approver.ts`:

```ts
import { promoteApproved, archiveRejected } from "./state.ts";
import { isSelfModification } from "./guard.ts";

export function registerApproverCommands(pi: ExtensionAPI): void {
  pi.registerCommand("autopoiesis", {
    description: "Review pending autopoiesis proposals",
    handler: async (args: string, ctx: any) => {
      const sub = (args ?? "").trim().split(/\s+/)[0] ?? "";
      if (sub === "review" || sub === "") {
        return runReview(pi, ctx);
      }
      if (sub === "status") return ctx.ui.notify("status: implemented in Task 21", "info");
      if (sub === "log") return ctx.ui.notify("log: implemented in Task 21", "info");
      if (sub === "quarantine") return ctx.ui.notify("quarantine: implemented in Task 21", "info");
      ctx.ui.notify(`unknown subcommand: ${sub}`, "warning");
    },
  });
}

async function runReview(pi: ExtensionAPI, ctx: any): Promise<void> {
  const pending = pendingForCwd(ctx.cwd);
  if (pending.length === 0) {
    ctx.ui.notify("No pending proposals.", "info");
    return;
  }

  for (const proposal of pending) {
    const summary = `${proposal.name} (${proposal.kind}, ${proposal.scope}) - ${proposal.candidate.summary}`;
    const body =
      `Pattern: ${proposal.candidate.summary}\n` +
      `Rationale: ${proposal.rationale}\n` +
      `Advisor: ${proposal.advisor_verdict?.verdict ?? "pending"}\n\n` +
      `--- code (${proposal.code.split("\n").length} lines) ---\n` +
      proposal.code.slice(0, 4000) +
      (proposal.code.length > 4000 ? "\n... [truncated]" : "");

    const choice = await ctx.ui.input(
      `${summary}\n\n${body}\n\nAction: [a]pprove / [r]eject / [d]efer`,
      "a/r/d",
    );
    const c = (choice ?? "d").trim().toLowerCase()[0];

    const root = proposal.scope === "global" ? PATHS.globalRoot() : PATHS.projectRoot(ctx.cwd);

    if (c === "a") {
      if (isSelfModification(proposal.name)) {
        ctx.ui.notify(`Refusing to approve self-modification: ${proposal.name}`, "error");
        archiveRejected(root, proposal.id, "self-modification", "blocked at approve time");
        continue;
      }
      const targetDir = proposal.scope === "global" ? PATHS.globalExtensions() : PATHS.projectExtensions(ctx.cwd);
      promoteApproved(proposal, targetDir, root);
      ctx.ui.notify(`Approved: ${proposal.name}`, "success");
    } else if (c === "r") {
      const reason = await ctx.ui.input("Reason for rejection (optional)", "");
      archiveRejected(root, proposal.id, "user", reason ?? "");
      ctx.ui.notify(`Rejected: ${proposal.name}`, "info");
    } else {
      ctx.ui.notify(`Deferred: ${proposal.name}`, "info");
    }
  }
}
```

- [ ] **Step 2: Add `promoteApproved` and `promoteApprovedGlobal` to state**

Append to `extensions/state.ts`:

```ts
import { copyFileSync } from "fs";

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
```

- [ ] **Step 3: Verify typecheck**

Run: `bun run typecheck`
Expected: passes.

- [ ] **Step 4: Commit**

```bash
git add extensions/approver.ts extensions/state.ts
git commit -m "Add /autopoiesis review TUI selector with approve/reject/defer"
```

---

## Phase 7: Auto-promotion

### Task 19: Cross-project semantic overlap and auto-promotion

**Files:**
- Create: `extensions/auto-promote.ts`
- Test: `test/unit/auto-promote.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/unit/auto-promote.test.ts
import { test, expect } from "bun:test";
import { findOverlappingProjects } from "../../extensions/auto-promote.ts";
import type { ProjectsIndex } from "../../extensions/types.ts";

test("findOverlappingProjects returns paths with shared tool name", () => {
  const idx: ProjectsIndex = {
    "/proj/a": { last_seen_iso: "2026", approved_tool_names: ["find_test_files", "lint_python"] },
    "/proj/b": { last_seen_iso: "2026", approved_tool_names: ["find_test_files"] },
    "/proj/c": { last_seen_iso: "2026", approved_tool_names: ["unrelated"] },
  };
  expect(findOverlappingProjects(idx, "find_test_files", "/proj/a").sort()).toEqual(["/proj/b"]);
  expect(findOverlappingProjects(idx, "lint_python", "/proj/a")).toEqual([]);
});

test("findOverlappingProjects excludes the source project", () => {
  const idx: ProjectsIndex = {
    "/proj/a": { last_seen_iso: "2026", approved_tool_names: ["x"] },
  };
  expect(findOverlappingProjects(idx, "x", "/proj/a")).toEqual([]);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/auto-promote.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement minimum to pass**

```ts
// extensions/auto-promote.ts
import { spawn } from "child_process";
import { readFileSync } from "fs";
import type { ProjectsIndex, Proposal } from "./types.ts";
import { CONFIG, PATHS } from "./config.ts";
import {
  readProjectsIndex, upsertProjectIndex, readManifest,
  writeDraft, atomicWrite,
} from "./state.ts";
import { ulid } from "./ids.ts";
import { join } from "path";

export function findOverlappingProjects(
  index: ProjectsIndex,
  toolName: string,
  sourceProject: string,
): string[] {
  return Object.entries(index)
    .filter(([path, data]) => path !== sourceProject && data.approved_tool_names.includes(toolName))
    .map(([path]) => path);
}

export async function semanticSimilarity(a: string, b: string): Promise<number> {
  return new Promise(resolve => {
    const prompt = `Two tool descriptions. Reply with ONLY a number 0.0 to 1.0 representing semantic similarity.\n\nA: ${a}\n\nB: ${b}\n\nNumber:`;
    const proc = spawn("pi", ["-p", "--no-extensions", "--no-tools", prompt], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    proc.stdout!.setEncoding("utf8");
    proc.stdout!.on("data", c => { out += c; });
    const timer = setTimeout(() => proc.kill("SIGTERM"), 30_000);
    proc.on("close", () => {
      clearTimeout(timer);
      const m = out.match(/[0-9]\.[0-9]+|0|1/);
      resolve(m ? parseFloat(m[0]) : 0);
    });
    proc.on("error", () => { clearTimeout(timer); resolve(0); });
  });
}

export async function maybeAutoPromote(
  approvedProposal: Proposal,
  approvedToolNames: string[],
  cwd: string,
): Promise<void> {
  upsertProjectIndex(PATHS.projectsIndex(), cwd, {
    last_seen_iso: new Date().toISOString(),
    approved_tool_names: approvedToolNames,
  });
  if (approvedProposal.scope === "global") return;

  const idx = readProjectsIndex(PATHS.projectsIndex());
  const overlapping = findOverlappingProjects(idx, approvedProposal.name, cwd);
  if (overlapping.length === 0) return;

  const otherProject = overlapping[0]!;
  const otherManifest = readManifest(PATHS.projectRoot(otherProject));
  const otherEntry = otherManifest.tools.find(t => t.name === approvedProposal.name);
  if (!otherEntry) return;

  const sim = await semanticSimilarity(
    approvedProposal.candidate.summary,
    otherEntry.name,
  );
  if (sim < CONFIG.similarityThreshold) return;

  const globalProposal: Proposal = {
    ...approvedProposal,
    id: ulid(),
    scope: "global",
    rationale: `Auto-promoted: same pattern in ${cwd} and ${otherProject} (similarity ${sim.toFixed(2)}).`,
    generated_at: new Date().toISOString(),
  };
  writeDraft(PATHS.globalRoot(), globalProposal);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/auto-promote.test.ts`
Expected: PASS.

- [ ] **Step 5: Wire `maybeAutoPromote` into the approve action**

Modify `extensions/approver.ts`'s `runReview` function. Inside the `if (c === "a")` block, after `promoteApproved(...)` and the `ctx.ui.notify` call, append:

```ts
import { maybeAutoPromote } from "./auto-promote.ts";
import { readManifest } from "./state.ts";
// (these imports go at the top of the file)

// inside the if (c === "a") block, after notify:
const updatedManifest = readManifest(root);
const allToolNames = [
  ...updatedManifest.tools.map(t => t.name),
  ...updatedManifest.extensions.map(e => e.name),
];
await maybeAutoPromote(proposal, allToolNames, ctx.cwd);
```

Run: `bun run typecheck`
Expected: passes.

- [ ] **Step 6: Commit**

```bash
git add extensions/auto-promote.ts extensions/approver.ts test/unit/auto-promote.test.ts
git commit -m "Add cross-project auto-promotion with semantic overlap check"
```

---

## Phase 8: Observability and wiring

### Task 20: autopoiesis.log writer and audit entries

**Files:**
- Modify: `extensions/observability.ts`
- Test: `test/unit/log.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// test/unit/log.test.ts
import { test, expect, beforeEach, afterEach } from "bun:test";
import { writeAuditLog, readAuditLog, setLogPathOverride } from "../../extensions/observability.ts";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "log-test-"));
  setLogPathOverride(join(dir, "autopoiesis.log"));
});

afterEach(() => {
  setLogPathOverride(null);
  rmSync(dir, { recursive: true, force: true });
});

test("writeAuditLog appends JSONL entries", () => {
  writeAuditLog({ event: "a", id: "1" });
  writeAuditLog({ event: "b", id: "2" });
  const entries = readAuditLog();
  expect(entries).toHaveLength(2);
  expect(entries[0]!.event).toBe("a");
  expect(entries[1]!.event).toBe("b");
});

test("each entry has timestamp", () => {
  writeAuditLog({ event: "x" });
  const e = readAuditLog()[0]!;
  expect(e.timestamp).toBeDefined();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun test test/unit/log.test.ts`
Expected: FAIL.

- [ ] **Step 3: Replace `extensions/observability.ts`**

```ts
// extensions/observability.ts
import { appendFileSync, existsSync, readFileSync, mkdirSync } from "fs";
import { dirname } from "path";
import { PATHS } from "./config.ts";

let logPathOverride: string | null = null;
export function setLogPathOverride(path: string | null): void { logPathOverride = path; }
function logPath(): string { return logPathOverride ?? PATHS.log(); }

export type LogEntry = { timestamp: string } & Record<string, unknown>;

export function writeAuditLog(entry: Record<string, unknown>): void {
  const path = logPath();
  mkdirSync(dirname(path), { recursive: true });
  const full: LogEntry = { timestamp: new Date().toISOString(), ...entry };
  appendFileSync(path, JSON.stringify(full) + "\n");
}

export function readAuditLog(): LogEntry[] {
  const path = logPath();
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map(l => JSON.parse(l) as LogEntry);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test test/unit/log.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add extensions/observability.ts test/unit/log.test.ts
git commit -m "Add audit log writer and reader with overridable path"
```

---

### Task 21: /autopoiesis status, log, quarantine

**Files:**
- Modify: `extensions/approver.ts`

- [ ] **Step 1: Replace the unknown-subcommand stubs in `extensions/approver.ts`**

In `registerApproverCommands`, replace the body of `handler` so the stubs become real commands:

```ts
import { readAuditLog } from "./observability.ts";
import { listPendingProposals, readCandidates } from "./state.ts";
import { existsSync, renameSync, mkdirSync, readdirSync } from "fs";

// inside handler:
if (sub === "status") return runStatus(ctx);
if (sub === "log") {
  const tailArg = (args ?? "").split(/\s+/)[1];
  const n = tailArg && /^\d+$/.test(tailArg) ? parseInt(tailArg, 10) : 20;
  return runLog(ctx, n);
}
if (sub === "quarantine") {
  const name = (args ?? "").split(/\s+/).slice(1).join(" ").trim();
  if (!name) { ctx.ui.notify("Usage: /autopoiesis quarantine <name>", "warning"); return; }
  return runQuarantine(ctx, name);
}
```

Then add the helper functions at the bottom of the file:

```ts
function runStatus(ctx: any): void {
  const projectPending = listPendingProposals(PATHS.projectRoot(ctx.cwd));
  const globalPending = listPendingProposals(PATHS.globalRoot());
  const projCands = readCandidates(join(PATHS.projectRoot(ctx.cwd), "candidates.jsonl")).length;
  const globCands = readCandidates(join(PATHS.globalRoot(), "candidates.jsonl")).length;
  const recent = readAuditLog().slice(-5);
  const lines = [
    `Pending project: ${projectPending.length}`,
    `Pending global:  ${globalPending.length}`,
    `Candidates project: ${projCands}`,
    `Candidates global:  ${globCands}`,
    `Recent log:`,
    ...recent.map(e => `  ${e.timestamp}  ${JSON.stringify(e)}`),
  ].join("\n");
  ctx.ui.notify(lines, "info");
}

function runLog(ctx: any, n: number): void {
  const tail = readAuditLog().slice(-n);
  ctx.ui.notify(tail.map(e => JSON.stringify(e)).join("\n") || "(empty)", "info");
}

function runQuarantine(ctx: any, name: string): void {
  for (const dir of [PATHS.projectExtensions(ctx.cwd), PATHS.globalExtensions()]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      if (f === `${name}.ts`) {
        const quarantineDir = join(dir, ".quarantine");
        mkdirSync(quarantineDir, { recursive: true });
        renameSync(join(dir, f), join(quarantineDir, f));
        ctx.ui.notify(`Quarantined ${f} in ${dir}`, "success");
        return;
      }
    }
  }
  ctx.ui.notify(`Not found: ${name}`, "warning");
}
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: passes.

- [ ] **Step 3: Commit**

```bash
git add extensions/approver.ts
git commit -m "Add /autopoiesis status, /autopoiesis log, /autopoiesis quarantine"
```

---

## Phase 9: Wiring and smoke

### Task 22: Top-level extension entry

**Files:**
- Create: `extensions/autopoiesis.ts`

- [ ] **Step 1: Write `extensions/autopoiesis.ts`**

```ts
// extensions/autopoiesis.ts
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { registerObserver } from "./observer.ts";
import { registerApproverWidget, registerApproverCommands } from "./approver.ts";

const INSTALLED_PACKAGES = [
  "pi-subagents",
  "pi-mcp-adapter",
  "pi-web-access",
  "@juicesharp/rpiv-advisor",
  "@samfp/pi-memory",
  "pi-lens",
];

export default function (pi: ExtensionAPI): void {
  registerApproverCommands(pi);
  registerApproverWidget(pi);
  registerObserver(pi, INSTALLED_PACKAGES);
}
```

- [ ] **Step 2: Verify it loads in Pi without errors**

Run: `pi -e /Users/joaquincamponario/Documents/Personal/autopoiesis/extensions/autopoiesis.ts -p --no-session "say 'autopoiesis loaded' and nothing else"`
Expected: STDOUT contains `autopoiesis loaded`.

- [ ] **Step 3: Verify typecheck and unit tests still green**

Run: `bun run typecheck && bun test`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add extensions/autopoiesis.ts
git commit -m "Wire top-level autopoiesis entry: observer + approver"
```

---

### Task 23: Smoke fixture and runner

**Files:**
- Create: `test/fixtures/sessions/simple-pattern.jsonl`
- Create: `test/smoke.ts`

- [ ] **Step 1: Write `test/fixtures/sessions/simple-pattern.jsonl`**

```jsonl
{"type":"user_message","content":"Find all .test.ts files in this repo and tell me which ones import from \"./helpers\"."}
{"type":"tool_call","tool":"find","input":{"path":".","name":"*.test.ts"}}
{"type":"tool_result","tool":"find","output":"a.test.ts\nb.test.ts\nc.test.ts"}
{"type":"tool_call","tool":"grep","input":{"pattern":"from \"./helpers\"","files":"a.test.ts b.test.ts c.test.ts"}}
{"type":"tool_result","tool":"grep","output":"a.test.ts:5\nc.test.ts:3"}
{"type":"assistant_message","content":"a.test.ts and c.test.ts import from ./helpers."}
{"type":"user_message","content":"Now do that again for files matching *.spec.ts and import from \"./fixtures\"."}
{"type":"tool_call","tool":"find","input":{"path":".","name":"*.spec.ts"}}
{"type":"tool_result","tool":"find","output":"x.spec.ts\ny.spec.ts"}
{"type":"tool_call","tool":"grep","input":{"pattern":"from \"./fixtures\"","files":"x.spec.ts y.spec.ts"}}
{"type":"tool_result","tool":"grep","output":"y.spec.ts:7"}
{"type":"assistant_message","content":"y.spec.ts imports from ./fixtures."}
```

- [ ] **Step 2: Write `test/smoke.ts`**

```ts
// test/smoke.ts
import { readFileSync } from "fs";
import { join } from "path";
import { runSynthesizer } from "../extensions/synthesizer.ts";

async function main(): Promise<void> {
  const fixturePath = join(import.meta.dir, "fixtures", "sessions", "simple-pattern.jsonl");
  const transcript = readFileSync(fixturePath, "utf8");

  console.log("Running synthesizer on simple-pattern fixture...");
  const out = await runSynthesizer({
    transcript,
    candidates: [],
    approved: { tools: [], extensions: [] },
    rejectedSummary: "(none)",
    installedPackages: ["pi-subagents", "pi-lens"],
  });

  if (!out) {
    console.error("Synthesizer returned null. Check that `pi` is on PATH and a model is configured.");
    process.exit(1);
  }
  console.log(JSON.stringify(out, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
```

- [ ] **Step 3: Document smoke usage in README**

Append to `README.md`:

```markdown

## Smoke test

`just smoke` runs the synthesizer against `test/fixtures/sessions/simple-pattern.jsonl` and prints its JSON output. Use this to manually verify the synthesizer prompt is producing useful candidates after edits to `extensions/prompts/synthesizer.md`.
```

- [ ] **Step 4: Commit**

```bash
git add test/fixtures/sessions/simple-pattern.jsonl test/smoke.ts README.md
git commit -m "Add smoke fixture and runner; document usage"
```

---

### Task 24: End-to-end install and first-run verification

**Files:**
- Create: `~/.pi/extensions/autopoiesis.ts` (symlink)

- [ ] **Step 1: Symlink the entry into `~/.pi/extensions/`**

Run:

```bash
ln -sf /Users/joaquincamponario/Documents/Personal/autopoiesis/extensions/autopoiesis.ts /Users/joaquincamponario/.pi/extensions/autopoiesis.ts
```

Expected: no error.

Note: a symlink lets you keep iterating in `~/Documents/Personal/autopoiesis/` while Pi loads the latest version every session.

- [ ] **Step 2: Verify Pi loads it cleanly**

Run:

```bash
pi -e /Users/joaquincamponario/.pi/extensions/autopoiesis.ts -p --no-session "say 'ready' and nothing else"
```

Expected: STDOUT contains `ready`.

- [ ] **Step 3: Verify the slash command registers**

Run an interactive session:

```bash
pi -e /Users/joaquincamponario/.pi/extensions/autopoiesis.ts
```

Then type `/autopoiesis status` and verify the status output renders. Type `Ctrl+D` to quit.

- [ ] **Step 4: Update `README.md` with install instructions**

Append:

```markdown

## Install (development)

Symlink the entry file into `~/.pi/extensions/` so Pi loads it every session:

```bash
ln -sf $(pwd)/extensions/autopoiesis.ts ~/.pi/extensions/autopoiesis.ts
```

To stack with other extensions, alias `pi`:

```bash
alias pi='command pi -e ~/.pi/extensions/autopoiesis.ts -e ~/.pi/extensions/minimal.ts'
```
```

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "Document development install via symlink"
```

---

### Task 25: Final self-review pass

**Files:** none

- [ ] **Step 1: Run full test suite**

Run: `bun test`
Expected: all tests pass.

- [ ] **Step 2: Run typecheck**

Run: `bun run typecheck`
Expected: no errors.

- [ ] **Step 3: Run smoke test against the synthesizer**

Run: `just smoke`
Expected: produces a JSON output (the exact contents will depend on the model). At minimum it should not error.

- [ ] **Step 4: Manual end-to-end smoke**

Open an interactive Pi session loaded with autopoiesis. Hold a short conversation with a clear repeating tool sequence. Quit. Re-open Pi. Confirm the pending widget renders if a proposal landed. Confirm `/autopoiesis status` shows recent activity. Confirm `/autopoiesis review` opens the selector.

- [ ] **Step 5: Tag a release commit**

```bash
git tag v0.1.0-pre
git log --oneline | head -30
```

---

## Self-review notes

- All 25 tasks include actual code, exact file paths, exact commands, and explicit expected output.
- Each task ends with a commit step.
- Tests are written before implementation in every task that has logic to test (Tasks 4-9, 11-13, 15, 19, 20).
- Pure-wiring tasks (Tasks 1, 3, 10, 14, 16, 17, 22, 23, 24, 25) skip TDD because there is no logic to test, only file structure or registration with the Pi runtime that's exercised by manual smoke.
- Type names used in later tasks (`Candidate`, `Proposal`, `AdvisorVerdict`, etc.) all originate in Task 2.
- Function signatures are consistent across tasks: `applySynthesizerOutput`, `routeVerdict`, `parseSynthesizerOutput`, `parseAdvisorOutput`, `runSynthesizer`, `runReviewer`, `syntaxCheck`, `writeAuditLog` are introduced in their declaration tasks and reused with the same signatures in later tasks.
- Spec coverage: every requirement in `2026-05-06-autopoiesis-design.md` maps to at least one task. Observer (Task 16), Synthesizer (Tasks 10-12), Syntax check (Task 13), Reviewer (Tasks 14-15), Approver UI (Tasks 17-18), Auto-promotion (Task 19), Storage (Tasks 4-9), Self-modification guard (Task 9, plus Tasks 16 and 18 enforcement), Observability (Tasks 20-21), Wiring (Tasks 22-24), Polish (Tasks 23, 25).
