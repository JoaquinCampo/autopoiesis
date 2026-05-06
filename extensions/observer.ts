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
