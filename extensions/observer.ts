import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { runSynthesizer, applySynthesizerOutput, type SynthesizerRun } from "./synthesizer.ts";
import { syntaxCheck } from "./syntax-check.ts";
import { runReviewer, routeVerdict, type AdvisorRun } from "./reviewer.ts";
import {
  readCandidates, atomicWrite, writeDraft, archiveRejected,
  readManifest,
} from "./state.ts";
import { PATHS } from "./config.ts";
import { isSelfModification } from "./guard.ts";
import type { Proposal } from "./types.ts";
import { evidenceHash, ulid } from "./ids.ts";
import { join } from "path";
import { writeAuditLog } from "./observability.ts";
import { entriesToTranscript } from "./transcript.ts";

function persistSynthRun(root: string, runId: string, data: Record<string, unknown>): string {
  const path = join(root, "synth-runs", `${runId}.json`);
  atomicWrite(path, JSON.stringify(data, null, 2));
  return path;
}

function persistAdvisorRun(root: string, runId: string, data: Record<string, unknown>): string {
  const path = join(root, "advisor-runs", `${runId}.json`);
  atomicWrite(path, JSON.stringify(data, null, 2));
  return path;
}

export function registerObserver(pi: ExtensionAPI, installedPackages: string[]): void {
  const onTrigger = async (
    source: string,
    transcript: string,
    sessionId: string,
    cwd: string,
  ): Promise<void> => {
    const root = PATHS.projectRoot(cwd);
    const candidates = readCandidates(join(root, "candidates.jsonl"));
    const approved = readManifest(root);
    const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${ulid().slice(-6)}`;

    writeAuditLog({ event: "trigger_fired", source, session_id: sessionId, transcript_chars: transcript.length, run_id: runId });

    if (transcript.trim().length === 0) {
      writeAuditLog({ event: "skip_empty_transcript", source, run_id: runId });
      return;
    }

    const run: SynthesizerRun = await runSynthesizer({
      transcript,
      candidates,
      approved,
      rejectedSummary: "(elided in v1)",
      installedPackages,
    });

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
    const synthPath = persistSynthRun(root, runId, synthRecord);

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

      const advRun: AdvisorRun = await runReviewer(proposal);
      const advRecord = {
        run_id: runId,
        proposal_id: grad.candidate_id,
        prompt_chars: advRun.prompt.length,
        duration_ms: advRun.durationMs,
        raw_stdout: advRun.rawStdout,
        raw_stderr: advRun.rawStderr.slice(-4000),
        verdict: advRun.verdict,
        error: advRun.error,
      };
      const advPath = persistAdvisorRun(root, `${runId}-${grad.candidate_id}`, advRecord);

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
  };

  pi.on("session_before_compact", async (event: any, ctx: any) => {
    const transcript = entriesToTranscript(event?.branchEntries ?? []);
    const sessionId = ctx?.sessionManager?.getSessionId?.() ?? "unknown";
    await onTrigger("session_before_compact", transcript, sessionId, ctx.cwd);
  });

  pi.on("session_shutdown", async (_event: any, ctx: any) => {
    const entries = ctx?.sessionManager?.getEntries?.() ?? [];
    const transcript = entriesToTranscript(entries);
    const sessionId = ctx?.sessionManager?.getSessionId?.() ?? "unknown";
    await onTrigger("session_shutdown", transcript, sessionId, ctx.cwd);
  });
}
