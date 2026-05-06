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

export type SynthError = {
  kind: "spawn_error" | "timeout" | "non_zero_exit" | "parse_error";
  exitCode?: number | null;
  stderr?: string;
  stdoutSnippet?: string;
  message?: string;
};

export type SynthesizerRun = {
  output: SynthesizerOutput | null;
  prompt: string;
  rawStdout: string;
  rawStderr: string;
  durationMs: number;
  error?: SynthError;
};

export async function runSynthesizer(input: SynthesizerInput): Promise<SynthesizerRun> {
  const body = buildPromptBody(input);
  return new Promise(resolve => {
    const start = Date.now();
    let out = "";
    let err = "";
    let timedOut = false;

    const finish = (output: SynthesizerOutput | null, error?: SynthError): void => {
      resolve({
        output,
        prompt: body,
        rawStdout: out,
        rawStderr: err,
        durationMs: Date.now() - start,
        error,
      });
    };

    let proc;
    try {
      proc = spawn("pi", [
        "-p", "--no-extensions",
        "--thinking", CONFIG.synthesizerThinking,
        "--no-tools",
        body,
      ], { stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      finish(null, { kind: "spawn_error", message: e instanceof Error ? e.message : String(e) });
      return;
    }

    proc.stdout!.setEncoding("utf8");
    proc.stdout!.on("data", chunk => { out += chunk; });
    proc.stderr!.setEncoding("utf8");
    proc.stderr!.on("data", chunk => { err += chunk; });

    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill("SIGTERM");
    }, CONFIG.synthesizerTimeoutMs);

    proc.on("close", code => {
      clearTimeout(timer);
      if (timedOut) {
        finish(null, { kind: "timeout", exitCode: code, stderr: err.slice(-2000), stdoutSnippet: out.slice(0, 500) });
        return;
      }
      if (code !== 0) {
        finish(null, { kind: "non_zero_exit", exitCode: code, stderr: err.slice(-2000), stdoutSnippet: out.slice(0, 500) });
        return;
      }
      const parsed = parseSynthesizerOutput(out);
      if (parsed === null) {
        finish(null, { kind: "parse_error", stdoutSnippet: out.slice(0, 1000) });
        return;
      }
      finish(parsed);
    });
    proc.on("error", e => {
      clearTimeout(timer);
      finish(null, { kind: "spawn_error", message: e.message });
    });
  });
}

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
