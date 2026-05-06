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
