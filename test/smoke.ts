import { readFileSync } from "fs";
import { join } from "path";
import { runSynthesizer } from "../extensions/synthesizer.ts";

async function main(): Promise<void> {
  const fixturePath = join(import.meta.dir, "fixtures", "sessions", "simple-pattern.jsonl");
  const transcript = readFileSync(fixturePath, "utf8");

  console.log("Running synthesizer on simple-pattern fixture...");
  const run = await runSynthesizer({
    transcript,
    candidates: [],
    approved: { tools: [], extensions: [] },
    rejectedSummary: "(none)",
    installedPackages: ["pi-subagents", "pi-lens"],
  });

  if (!run.output) {
    console.error(`Synthesizer failed (${run.error?.kind ?? "unknown"}, ${run.durationMs}ms).`);
    if (run.error?.stderr) console.error("--- stderr ---\n" + run.error.stderr);
    if (run.error?.stdoutSnippet) console.error("--- stdout snippet ---\n" + run.error.stdoutSnippet);
    process.exit(1);
  }
  console.log(`OK (${run.durationMs}ms, prompt ${run.prompt.length} chars)`);
  console.log(JSON.stringify(run.output, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
