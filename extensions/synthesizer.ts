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
