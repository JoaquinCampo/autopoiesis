#!/usr/bin/env bun
// Detached worker. Spawned by observer.ts at session lifecycle events and
// allowed to outlive Pi's runtime. Reads an input bundle file describing the
// trigger context, then runs the full synth -> syntax-check -> advisor pipeline.

import { readFileSync, rmSync } from "fs";
import { join } from "path";
import { atomicWrite, readCandidates, readManifest, writeDraft, archiveRejected } from "./state.ts";
import { runSynthesizer, applySynthesizerOutput } from "./synthesizer.ts";
import { syntaxCheck } from "./syntax-check.ts";
import { runReviewer, routeVerdict } from "./reviewer.ts";
import { isSelfModification } from "./guard.ts";
import { evidenceHash } from "./ids.ts";
import { writeAuditLog } from "./observability.ts";
import type { Proposal } from "./types.ts";

type Bundle = {
  run_id: string;
  source: string;
  session_id: string;
  cwd: string;
  root: string;
  transcript: string;
  installed_packages: string[];
};

function persistRun(dir: string, runId: string, data: Record<string, unknown>): string {
  const path = join(dir, `${runId}.json`);
  atomicWrite(path, JSON.stringify(data, null, 2));
  return path;
}

async function main(): Promise<void> {
  const bundlePath = process.argv[2];
  if (!bundlePath) {
    writeAuditLog({ event: "worker_arg_missing" });
    process.exit(2);
  }
  let bundle: Bundle;
  try {
    bundle = JSON.parse(readFileSync(bundlePath, "utf8")) as Bundle;
  } catch (e) {
    writeAuditLog({ event: "worker_bundle_unreadable", path: bundlePath, error: String(e) });
    process.exit(2);
  }

  const { run_id: runId, source, session_id: sessionId, cwd, root, transcript, installed_packages } = bundle;
  writeAuditLog({ event: "worker_started", run_id: runId, source, session_id: sessionId, transcript_chars: transcript.length });

  const candidates = readCandidates(join(root, "candidates.jsonl"));
  const approved = readManifest(root);

  const run = await runSynthesizer({
    transcript,
    candidates,
    approved,
    rejectedSummary: "(elided in v1)",
    installedPackages: installed_packages,
  });

  const synthDir = join(root, "synth-runs");
  const synthRecord = {
    run_id: runId,
    source,
    session_id: sessionId,
    cwd,
    transcript_chars: transcript.length,
    transcript_preview: transcript.slice(0, 4000),
    prompt_chars: run.prompt.length,
    duration_ms: run.durationMs,
    raw_stdout: run.rawStdout,
    raw_stderr: run.rawStderr.slice(-4000),
    output: run.output,
    error: run.error,
  };
  const synthPath = persistRun(synthDir, runId, synthRecord);

  if (!run.output) {
    writeAuditLog({
      event: "synth_failed",
      run_id: runId,
      source,
      session_id: sessionId,
      kind: run.error?.kind,
      exit_code: run.error?.exitCode,
      duration_ms: run.durationMs,
      synth_run_file: synthPath,
    });
    cleanup(bundlePath);
    return;
  }

  writeAuditLog({
    event: "synth_ok",
    run_id: runId,
    source,
    duration_ms: run.durationMs,
    candidates_new: run.output.candidates_new.length,
    candidates_updated: run.output.candidates_updated.length,
    graduations: run.output.graduations.length,
    synth_run_file: synthPath,
  });

  const result = applySynthesizerOutput(candidates, run.output);
  atomicWrite(
    join(root, "candidates.jsonl"),
    result.updated.map(c => JSON.stringify(c)).join("\n") + (result.updated.length ? "\n" : ""),
  );

  const advisorDir = join(root, "advisor-runs");
  for (const grad of result.graduations) {
    if (isSelfModification(grad.name)) {
      archiveRejected(root, grad.candidate_id, "self-modification", `name=${grad.name}`);
      writeAuditLog({ event: "self_modification_blocked", run_id: runId, id: grad.candidate_id, name: grad.name });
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
      writeAuditLog({ event: "syntax_failed", run_id: runId, id: grad.candidate_id, error: syn.error });
      continue;
    }

    const advRun = await runReviewer(proposal);
    const advPath = persistRun(advisorDir, `${runId}-${grad.candidate_id}`, {
      run_id: runId,
      proposal_id: grad.candidate_id,
      prompt_chars: advRun.prompt.length,
      duration_ms: advRun.durationMs,
      raw_stdout: advRun.rawStdout,
      raw_stderr: advRun.rawStderr.slice(-4000),
      verdict: advRun.verdict,
      error: advRun.error,
    });

    if (!advRun.verdict) {
      writeAuditLog({
        event: "advisor_failed",
        run_id: runId,
        id: grad.candidate_id,
        kind: advRun.error?.kind,
        exit_code: advRun.error?.exitCode,
        duration_ms: advRun.durationMs,
        advisor_run_file: advPath,
      });
      continue;
    }
    routeVerdict(root, grad.candidate_id, advRun.verdict);
    writeAuditLog({
      event: "advisor_verdict",
      run_id: runId,
      id: grad.candidate_id,
      verdict: advRun.verdict.verdict,
      duration_ms: advRun.durationMs,
      advisor_run_file: advPath,
    });
  }

  writeAuditLog({ event: "worker_finished", run_id: runId });
  cleanup(bundlePath);
}

function cleanup(bundlePath: string): void {
  try { rmSync(bundlePath, { force: true }); } catch { /* ignore */ }
}

main().catch(err => {
  writeAuditLog({ event: "worker_crashed", error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined });
  process.exit(1);
});
