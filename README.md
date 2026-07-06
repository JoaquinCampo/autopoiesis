<div align="center">

# Autopoiesis

**A Pi extension that notices repeated agent workflows, drafts the tool you keep wishing existed, and lets you approve it before it becomes part of your setup.**

[![Status: pre-alpha](https://img.shields.io/badge/status-prealpha-orange)](#status)
[![Runtime: Bun](https://img.shields.io/badge/runtime-Bun-black)](https://bun.sh)
[![Pi extension](https://img.shields.io/badge/Pi-extension-7c3aed)](https://pi.dev)
[![TypeScript](https://img.shields.io/badge/language-TypeScript-3178c6)](https://www.typescriptlang.org)

</div>

## What it is

Autopoiesis is an experimental self-improvement loop for Pi. It watches session transcripts at safe lifecycle boundaries, looks for repeated patterns in how you work, and proposes small TypeScript tools or extensions that could make those patterns reusable.

The important part: it does not silently modify your agent. New capabilities are synthesized, checked, reviewed, and queued for human approval.

## Why it exists

Agents are powerful, but most workflow knowledge still lives as habit:

- the same grep, read, edit, test sequence you run every week
- the same safety check you remind the agent to do
- the same project-specific ceremony around reviews, tests, or handoffs

Autopoiesis turns those repeated patterns into explicit capabilities. Instead of manually authoring every Pi extension, you become the reviewer of proposed improvements.

## How it works

```text
Pi session events
      ↓
Observer
      ↓
Synthesizer
      ↓
Syntax check
      ↓
Advisor review
      ↓
Approval UI
      ↓
Promoted Pi tool or extension
```

### Components

- **Observer:** listens near compaction and shutdown, then captures the relevant transcript chunk.
- **Synthesizer:** runs in a child Pi process and identifies patterns worth codifying.
- **Syntax checker:** rejects generated TypeScript that cannot load cleanly.
- **Reviewer:** sends candidate code through an advisor red-team pass.
- **Approver:** exposes `/autopoiesis review` and lets the user approve, reject, defer, or quarantine proposals.
- **Auto-promotion:** can recognize when similar project-local tools should become global.

## Safety model

Autopoiesis is intentionally conservative:

- **Local first:** project state lives under `.pi/autopoiesis/`, global state under `~/.pi/agent/autopoiesis/`.
- **Human approval required:** generated code is queued for review instead of being installed silently.
- **Advisor gated:** proposals go through a stronger reviewer before they reach the approval UI.
- **Self-modification blocked:** proposals that touch Autopoiesis itself are rejected.
- **Runtime state ignored:** `.pi/`, logs, build output, and local artifacts are excluded from git.
- **Quiet by default:** if there is no strong recurring pattern, it does nothing.

This is not a sandbox. Treat approved generated extensions like any other local code you choose to run.

## Status

Pre-alpha. The project is usable for development and experimentation, but the public API and storage layout may change.

Current focus:

- reliable transcript capture
- robust candidate storage
- proposal review and approval flows
- smoke tests for the synthesizer loop
- safer public packaging for Pi users

## Install for local development

Clone the repo and install dependencies:

```bash
git clone https://github.com/JoaquinCampo/autopoiesis.git
cd autopoiesis
bun install
```

Pi loads user-scope extensions from `~/.pi/agent/extensions/`. Because the entrypoint imports co-located helper modules, use a wrapper file instead of a plain symlink:

```bash
mkdir -p ~/.pi/agent/extensions
cat > ~/.pi/agent/extensions/autopoiesis.ts <<EOF
import autopoiesis from "$(pwd)/extensions/autopoiesis.ts";
export default autopoiesis;
EOF
```

Open a fresh Pi session and the extension will be available. When proposals exist, use:

```text
/autopoiesis review
```

## Development commands

```bash
just test       # run unit tests
just typecheck  # run strict TypeScript checks
just smoke      # run the synthesizer against a fixture transcript
just pi         # launch Pi with this extension loaded
```

The smoke test reads `test/fixtures/sessions/simple-pattern.jsonl` and prints the synthesizer output. It is the fastest way to evaluate prompt changes.

## Project layout

```text
extensions/
  autopoiesis.ts       entrypoint
  observer.ts          lifecycle hooks and worker dispatch
  synthesizer.ts       prompt assembly and child Pi execution
  synth-worker.ts      detached synthesis worker
  reviewer.ts          advisor review pipeline
  syntax-check.ts      TypeScript validation for proposals
  approver.ts          widget and slash-command approval UI
  auto-promote.ts      project-to-global promotion logic
  state.ts             atomic storage helpers
  prompts/             synthesizer and reviewer prompts

test/
  unit/                focused storage, parsing, guard, and reviewer tests
  fixtures/            synthetic transcript examples
  smoke.ts             end-to-end synthesizer smoke runner

docs/superpowers/      original design notes and implementation plan
```

## Design notes

The full design lives in:

- `docs/superpowers/specs/2026-05-06-autopoiesis-design.md`
- `docs/superpowers/plans/2026-05-06-autopoiesis-implementation.md`

The short version: Autopoiesis targets only executable Pi capabilities, custom tools and extensions. It intentionally does not generate prompt rules, skills, memory facts, or documentation-only suggestions.

## Roadmap

- Harden proposal rendering and editing in the approval UI.
- Add better collision checks against installed tools and commands.
- Improve advisor feedback loops for proposals that need revision.
- Add example proposal fixtures for public demos.
- Package a cleaner one-command install path once the extension API settles.

## License

No license has been declared yet.
