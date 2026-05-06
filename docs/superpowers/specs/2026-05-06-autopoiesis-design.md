# Autopoiesis: Design

**Date:** 2026-05-06
**Status:** Approved (brainstorm complete, ready for implementation planning)

## Overview

`autopoiesis` is a Pi (pi.dev) extension that watches the user's Pi sessions, detects recurring behavioral patterns, and proposes new TypeScript extensions and custom tools that codify those patterns. With the user's approval, the proposed code is loaded into Pi at the start of the next session, growing the agent's capabilities over time.

The system is "rungs 5 & 6 only" on the autopoiesis ladder: it generates either custom tools (registered via `pi.registerTool`) or full extensions (event-hooked TypeScript modules). It does not generate slash commands, skills, prompt rules, or memory facts. Each output is executable code, not documentation or configuration.

## Motivation

Today, every Pi user manually authors their own extensions. Patterns the user repeats across sessions (a particular tool sequence, a recurring correction, a workflow they've defined in prose) remain implicit and have to be reapplied every time. `autopoiesis` closes this loop: the agent observes its own behavior, identifies what is worth codifying, drafts the code, gets a stronger model to red-team it, and presents it for approval. The user's role shifts from "author of every extension" to "reviewer of proposed extensions."

This is unique to Pi. The combination of capabilities required (lifecycle hooks at session boundaries, custom tool registration, child Pi process orchestration, persistent UI widgets, system-prompt mutation, synthetic message injection) does not exist together in any other agent harness today.

## Goals

1. Detect recurring patterns in the user's Pi sessions that could be codified as a custom tool or full extension.
2. Generate the corresponding TypeScript code via an LLM, in a form Pi can load directly.
3. Red-team every proposal with a stronger model (rpiv-advisor) before showing it to the user.
4. Surface approved proposals at the start of the next session for one-click promotion into `~/.pi/extensions/` or `<project>/.pi/extensions/`.
5. Auto-promote project-scoped tools to global scope when the same pattern emerges across multiple projects.
6. Stay quiet by default: no behavior at all when there is nothing worth proposing.

## Non-goals

- Generating slash commands, skills, prompt rules, or memory facts (those are rungs 2-4 of the ladder; intentionally skipped).
- Sandboxing first runs of approved code. The safety pipeline is approval + advisor red-team only; sandboxed execution is a v2 question.
- Automatic regression detection on approved extensions.
- Multi-user or shared autopoiesis (strictly per-user, per-machine).
- Self-modification of the autopoiesis extension itself (hard-blocked).

## Architecture

`autopoiesis` is a single TypeScript file at `~/.pi/extensions/autopoiesis.ts` (with co-located helpers if it grows). Conceptually it has four roles, each bound to a different lifecycle event so they remain loosely coupled.

```
+-------------------------------------------------------------------+
|                         autopoiesis.ts                            |
+-------------------------------------------------------------------+
|                                                                   |
|   +----------+     +--------------+     +----------+              |
|   | Observer | --> | Synthesizer  | --> | Reviewer |              |
|   +----------+     +--------------+     +----------+              |
|        |                  |                   |                   |
|   listens for       reads session       red-teams via             |
|   compact /         JSONL + state,      rpiv-advisor;             |
|   shutdown          emits candidates    drafts -> proposals       |
|                     & proposals                                   |
|                                                                   |
|                              |                                    |
|                              v                                    |
|                        +----------+                               |
|                        | Approver | <-- /autopoiesis review       |
|                        |   UI     |     widget at session_start   |
|                        +----------+                               |
+-------------------------------------------------------------------+
                              |
                              v
              promoted to ~/.pi/extensions/<name>.ts
              or <project>/.pi/extensions/<name>.ts
```

### Components

**Observer** (~30 LOC). Pure event listeners on `session_before_compact`, `session_compact`, and `session_shutdown`. Gathers the relevant transcript chunk (the chunk Pi is about to compact, or the full session at shutdown) and dispatches the synthesizer. No logic of its own.

**Synthesizer** (~150 LOC plus prompt template). Spawns a child Pi process (`pi -p --no-extensions --thinking high --tools none`) with a structured prompt. Inputs: transcript chunk, current `candidates.jsonl`, approved manifest, rejected manifest. Outputs: JSON describing candidate updates (new + reinforced), graduation decisions, and the generated TypeScript code for each graduated proposal.

**Reviewer** (~80 LOC). For each just-graduated proposal, calls rpiv-advisor with the generated code, the synthesizer's rationale, and a red-team checklist. Verdict (APPROVE / REVISE / REJECT) is attached to the proposal file. REVISE returns the proposal to the candidates queue with feedback. REJECT archives without bothering the user. If no advisor model is configured, drafts stack in `proposals/` until one is selected; nothing bypasses advisor review.

**Approver UI** (~120 LOC). At `session_start`, scans pending proposals and registers a widget showing the count plus a one-line preview. Registers `/autopoiesis review` to open a TUI selector built on `ctx.ui.input` and `ctx.ui.confirm`. Each proposal is shown as: pattern summary, evidence trail, advisor verdict and reasoning, generated code (paginated), with actions `[a]pprove`, `[r]eject`, `[d]efer`, `[e]dit then approve`, `[v]iew advisor full report`.

### Why one file

All four roles share state (the pending proposal queue, project paths, configuration constants). Splitting into modules costs more than it saves at this size. If the file grows past about 600 LOC the prompt templates factor out first.

## Data flow and lifecycle

1. **Steady state.** User runs Pi sessions normally; autopoiesis is silent.

2. **Trigger.** On `session_before_compact`, `session_compact`, or `session_shutdown`, the observer collects the transcript chunk plus existing project state (`<cwd>/.pi/autopoiesis/candidates.jsonl`, `<cwd>/.pi/autopoiesis/approved/manifest.json`) and dispatches the synthesizer.

3. **Synthesis.** Synthesizer runs as a child Pi (`pi -p --no-extensions --thinking high --tools none`) with the structured prompt. Output JSON contains:
   - `candidates_updated`: existing candidates with new evidence appended.
   - `candidates_new`: newly observed weak candidates.
   - `graduations`: candidates whose cumulative LLM-judged confidence now meets the threshold; each carries the generated TypeScript code.
   The synthesizer atomically rewrites `candidates.jsonl`. Each graduation is written as `<id>.draft.json` in `proposals/`.

4. **Pre-review syntax check.** Each draft's TypeScript is validated cheaply (via `bun build --check` or `tsc --noEmit` against a synthetic tsconfig). Failures are archived to `rejected/syntax/`, the candidate's `last_synthesis_error` is populated, and the advisor is not called.

5. **Reviewer.** Each draft that passed syntax goes to rpiv-advisor with the generated code, the synthesizer's rationale, and the candidate's evidence. Advisor returns `{verdict, reasons[], suggested_diff?, full_report}`.
   - APPROVE: draft promoted to `<id>.proposal.json`.
   - REVISE: draft returned to candidates queue; the next synthesizer run incorporates advisor feedback.
   - REJECT: archived to `rejected/advisor/<id>.json` with reasons.

6. **Next session_start.** Approver UI scans `proposals/` directories (project + global) and, if non-empty, registers the pending widget. The slash command `/autopoiesis review` opens the TUI selector.

7. **On approve.** The generated `<id>.ts` is copied from `proposals/` to the target directory (`<cwd>/.pi/extensions/` for project scope, `~/.pi/extensions/` for global). The approved manifest is updated with full provenance. The proposal file is moved to `approved/<id>.json`. The auto-promotion check fires.

8. **On reject.** Proposal is archived to `rejected/user/<id>.json` with the optional reason. The synthesizer reads `rejected/` on its next run and treats matching patterns as known-rejected.

9. **Auto-promotion** (event-driven, fires after each user approve). The system reads `approved/manifest.json` across all projects in `~/.pi/agent/autopoiesis/projects-index.json`. If the just-approved tool semantically overlaps with another project's approved tool (advisor-judged similarity at least 0.8), a global proposal unifying them is generated and routed through the same pipeline.

### Idempotency and crash safety

- All writes are atomic (write to `.tmp`, rename).
- `candidates.jsonl` is append-only during a run, with final compaction at session_shutdown.
- A synthesizer crash mid-run leaves no proposals on disk; the draft file is the unit of commit.
- Each candidate carries an `evidence_hash`. Re-running the synthesizer on identical evidence is a no-op.

## Storage and contracts

### Filesystem layout

Per-project state under `<project>/.pi/autopoiesis/`:

```
candidates.jsonl              # weak candidates, append-only, compacted at shutdown
proposals/
  <id>.draft.json             # post-synthesizer, pre-syntax-check
  <id>.proposal.json          # post-advisor APPROVE, awaiting user
approved/
  manifest.json               # {tools: [...], extensions: [...]}
  <id>.json                   # full provenance for each approved item
rejected/
  syntax/<id>.json            # didn't compile
  advisor/<id>.json           # advisor REJECTed
  user/<id>.json              # user rejected
  self-modification/<id>.json # blocked by self-modification guard
```

Global state under `~/.pi/agent/autopoiesis/`:

- Same structure as project state, scoped to `~/.pi/extensions/` outputs.
- Plus `projects-index.json`: `{project_path: {last_seen_iso, approved_tool_names: [...]}}`. Populated whenever any session sees a project; used by auto-promotion.
- Plus `autopoiesis.log` (JSONL): structured log of every synthesizer call, advisor call, graduation, approval, rejection, and error.

### Type contracts

```ts
type Candidate = {
  id: string;                    // ulid
  kind: "tool" | "extension";
  summary: string;               // human-readable pattern description
  evidence: Array<{
    session_id: string;
    timestamp: string;
    snippet: string;             // 200-char excerpt with the pattern
    confidence: number;          // 0..1, LLM-judged at observation time
  }>;
  cumulative_confidence: number; // sum of evidence[].confidence
  status: "weak" | "graduated" | "rejected";
  evidence_hash: string;         // for idempotency
  last_synthesis_error?: string; // populated if syntax check failed
  rejected_reason?: string;      // populated if user rejected; synthesizer reads this
};

type Proposal = {
  id: string;                    // matches candidate.id
  candidate: Candidate;
  name: string;                  // proposed extension/tool name
  kind: "tool" | "extension";
  scope: "project" | "global";
  code: string;                  // generated TS
  test_scaffold?: string;        // optional smoke test the synthesizer produced
  rationale: string;             // why this is worth a tool/extension
  advisor_verdict?: {
    verdict: "APPROVE" | "REVISE" | "REJECT";
    reasons: string[];
    suggested_diff?: string;
    full_report: string;
  };
  generated_at: string;
};

type ApprovedManifest = {
  tools: Array<{ name: string; id: string; approved_at: string; source_candidate_id: string }>;
  extensions: Array<{ name: string; id: string; approved_at: string; source_candidate_id: string }>;
};
```

### Synthesizer prompt structure

The prompt is the most important artifact in the system. It is a single template with these sections, bound at runtime:

1. **Role.** "You are a synthesizer for an autopoietic Pi extension. Your job is to look at this Pi session and decide whether the user's behavior reveals a pattern worth codifying as a new tool or full extension. You are NOT trying to find every pattern, only the ones strongly worth capturing."
2. **What is worth codifying.**
   - A tool: a deterministic 3+ step sequence the model performs that could be encapsulated, especially if it appears in multiple sessions or if the user clearly defined it as a procedure in one session.
   - An extension: a behavioral change driven by event hooks (e.g., "every time the model writes a Python file, run black on it"). Almost always cross-session.
   - NOT worth codifying: anything covered by Pi built-ins or the user's installed packages (pi-subagents, pi-mcp-adapter, pi-web-access, rpiv-advisor, pi-memory, pi-lens), anything one-off.
3. **Inputs.** Transcript chunk, current candidates list, approved manifest, rejected manifest.
4. **Output schema.** Strict JSON matching the shape from step 3 of the data flow. Required fields explicit, no free-form text.
5. **Generation rules** when emitting graduations:
   - Code must import only `@mariozechner/pi-coding-agent` and `@mariozechner/pi-tui` types and Node stdlib.
   - Code must default-export a function `(pi: ExtensionAPI) => void`.
   - Tools and commands must be registered synchronously at top level.
   - Tool names must be descriptive; tool descriptions must be 1-2 sentences the model will see.
   - Include a brief `test_scaffold` exercising the new tool or hook.
6. **Hard rules.**
   - Never propose modifications to autopoiesis itself (path-prefix check, also enforced server-side).
   - Never propose anything that performs network calls, deletes files, or modifies system config without explicit user consent in the generated code.
   - Confidence per evidence must be conservative.

### Reviewer prompt structure

Briefer. rpiv-advisor receives the generated TypeScript, the synthesizer's rationale, the candidate's evidence, and a red-team checklist:

- Network shell-outs?
- Unbounded loops?
- Destructive operations?
- Tool name collisions with existing tools?
- Hooks that misbehave (e.g., registering inside session_start instead of synchronously)?
- Imports outside the allowed set?
- Path traversal in any file paths?

Output: `{verdict: "APPROVE" | "REVISE" | "REJECT", reasons: string[], suggested_diff?: string, full_report: string}`.

## Configuration

A single config object at the top of `autopoiesis.ts` exposes tunables so we can iterate without hunting through code:

```ts
const CONFIG = {
  // Graduation
  evidenceFloor: 0.5,            // per-occurrence minimum confidence to count
  cumulativeThreshold: 1.5,      // sum across occurrences to graduate

  // Auto-promotion
  similarityThreshold: 0.8,      // advisor-judged semantic overlap to auto-promote

  // Synthesizer
  synthesizerTimeoutMs: 90_000,
  synthesizerThinking: "high",
  synthesizerModel: undefined,   // inherit from current session if undefined

};
```

## Error handling

| Failure | Behavior |
|---------|----------|
| Synthesizer child Pi crashes or times out | Skip this trigger; log to `autopoiesis.log`. Try again next trigger. No retry storm. |
| Synthesizer returns malformed JSON | Same as above; fail soft. |
| Generated code fails syntax check | Archive to `rejected/syntax/`, write `last_synthesis_error` back to candidate, do NOT call advisor. |
| User has no rpiv-advisor model configured | Drafts stack in `proposals/<id>.draft.json`. Widget changes copy to `1 proposal awaiting reviewer (run /advisor to configure)`. No drafts ever bypass review. |
| `candidates.jsonl` corrupted | Move to `candidates.jsonl.broken-<timestamp>`, start fresh, log loudly. |
| Disk full / write error during atomic rename | Caught at boundary; no partial state written. |
| Two simultaneous Pi sessions both trigger synthesizer | File-lock sentinel `<dir>/.synth.lock`; second instance defers. |
| Tool name collision with built-in or installed extension | Advisor checks; Approver UI rechecks at promotion time and blocks with a rename prompt. |
| Approved extension errors at Pi startup | `/autopoiesis quarantine <name>` moves a misbehaving file out of the load path without deleting it. |
| Self-modification attempt | Hard pre-advisor check: any generated path matching `*/autopoiesis*` is rejected immediately, recorded as `rejected/self-modification/`. The synthesizer prompt also forbids this. |

## Observability

- **Single log file:** `~/.pi/agent/autopoiesis/autopoiesis.log`. JSONL entries for every synthesizer call, advisor call, graduation, approval, rejection, and error. Includes timing.
- **`/autopoiesis status` slash command:** prints a one-screen summary (pending proposals project + global, candidates count, recent activity, advisor health). About 30 LOC.
- **`/autopoiesis log [--tail N]`:** tails the log in plain text. About 10 LOC.
- **`/autopoiesis quarantine <name>`:** moves an approved file out of the load path. About 20 LOC.

## Testing strategy

The system is mostly LLM-dependent, so the strategy splits.

**Deterministic unit tests** (Bun's built-in test runner):

- Candidate graduation math: given mocked evidence with known confidences, the threshold logic graduates at the right point.
- Advisor verdict routing: APPROVE -> proposal promoted; REVISE -> returned to candidates; REJECT -> rejected.
- Manifest updates and idempotency: the same evidence twice never produces a duplicate proposal.
- Self-modification guard: a simulated proposal touching `autopoiesis.ts` is rejected before the advisor is called.
- TUI flow with mocked `ctx.ui.confirm` and `ctx.ui.input`.
- File operations: atomic writes survive a simulated mid-write crash.

**Manual smoke procedure** (no automation in v1):

- A `test/fixtures/` directory with synthetic session JSONL files crafted to contain known patterns.
- A `bun run smoke` script that points the synthesizer at a fixture and prints the output JSON. Run before each release-ish commit.

**Integration tests deferred to v2.** Spinning up a real child Pi and a real advisor model is expensive and flaky.

## Out of scope for v1

- Sandboxed first-run of generated code.
- Automatic regression detection on approved extensions.
- Multi-user or shared autopoiesis.
- Rollback after approval beyond `/autopoiesis quarantine`.
- Cross-tool dependency reasoning (proposed tools must be self-contained).
- Automatic threshold tuning.

## Open questions, tracked but not blocking

- The right values for `evidenceFloor`, `cumulativeThreshold`, and `similarityThreshold` will only become clear after running the system. They live in `CONFIG` so they can be tuned without code archaeology.
- The synthesizer's prompt template will need iteration as we observe its real outputs. The first version targets safety and conservatism over recall.
- Whether the UI selector should support batch approve / batch reject for multiple proposals at once. Defer to first real usage.

## Implementation roadmap (high level)

The implementation plan is the next document. At a glance, the milestones are:

1. **Skeleton.** Project scaffolding, `autopoiesis.ts` with empty hooks, the four-role structure stubbed out, the type contracts in place. Nothing functional, but loadable via `pi -e ~/.pi/extensions/autopoiesis.ts`.
2. **Observer + state.** Trigger hooks fire and write to `candidates.jsonl`. No synthesizer yet; just persist what was observed.
3. **Synthesizer.** Child Pi spawn with the prompt template; round-trip JSON; write graduations as drafts.
4. **Syntax check + reviewer.** Wire in syntax validation and rpiv-advisor calls.
5. **Approver UI.** Widget + `/autopoiesis review` slash command + the TUI selector.
6. **Auto-promotion.** Cross-project semantic overlap check.
7. **Observability.** `/autopoiesis status`, `/autopoiesis log`, `/autopoiesis quarantine`.
8. **Polish.** Tests, fixtures, README.
