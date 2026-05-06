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

export type AdvisorError = {
  kind: "spawn_error" | "timeout" | "non_zero_exit" | "parse_error";
  exitCode?: number | null;
  stderr?: string;
  stdoutSnippet?: string;
  message?: string;
};

export type AdvisorRun = {
  verdict: AdvisorVerdict | null;
  prompt: string;
  rawStdout: string;
  rawStderr: string;
  durationMs: number;
  error?: AdvisorError;
};

export async function runReviewer(proposal: Proposal): Promise<AdvisorRun> {
  const tmpl = readFileSync(PROMPT_PATH, "utf8");
  const body = `${tmpl}\n\n<CODE>\n${proposal.code}\n</CODE>\n\n<RATIONALE>\n${proposal.rationale}\n</RATIONALE>\n\n<EVIDENCE>\n${JSON.stringify(proposal.candidate.evidence, null, 2)}\n</EVIDENCE>\n\nReturn JSON only.`;
  return new Promise(resolve => {
    const start = Date.now();
    let out = "";
    let err = "";
    let timedOut = false;

    const finish = (verdict: AdvisorVerdict | null, error?: AdvisorError): void => {
      resolve({ verdict, prompt: body, rawStdout: out, rawStderr: err, durationMs: Date.now() - start, error });
    };

    let proc;
    try {
      proc = spawn("pi", ["-p", "--no-extensions", "--no-tools", body], {
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (e) {
      finish(null, { kind: "spawn_error", message: e instanceof Error ? e.message : String(e) });
      return;
    }

    proc.stdout!.setEncoding("utf8");
    proc.stdout!.on("data", c => { out += c; });
    proc.stderr!.setEncoding("utf8");
    proc.stderr!.on("data", c => { err += c; });

    const timer = setTimeout(() => { timedOut = true; proc.kill("SIGTERM"); }, CONFIG.reviewerTimeoutMs);
    proc.on("close", code => {
      clearTimeout(timer);
      if (timedOut) { finish(null, { kind: "timeout", exitCode: code, stderr: err.slice(-2000), stdoutSnippet: out.slice(0, 500) }); return; }
      if (code !== 0) { finish(null, { kind: "non_zero_exit", exitCode: code, stderr: err.slice(-2000), stdoutSnippet: out.slice(0, 500) }); return; }
      const parsed = parseAdvisorOutput(out);
      if (parsed === null) { finish(null, { kind: "parse_error", stdoutSnippet: out.slice(0, 1000) }); return; }
      finish(parsed);
    });
    proc.on("error", e => { clearTimeout(timer); finish(null, { kind: "spawn_error", message: e.message }); });
  });
}
