import { spawn } from "child_process";
import type { ProjectsIndex, Proposal } from "./types.ts";
import { CONFIG, PATHS } from "./config.ts";
import {
  readProjectsIndex, upsertProjectIndex, readManifest,
  writeDraft,
} from "./state.ts";
import { ulid } from "./ids.ts";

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
