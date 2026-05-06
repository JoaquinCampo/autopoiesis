import { readFileSync } from "fs";
import { join } from "path";
import { runSynthesizer } from "../extensions/synthesizer.ts";

async function main(): Promise<void> {
  const fixturePath = join(import.meta.dir, "fixtures", "sessions", "simple-pattern.jsonl");
  const transcript = readFileSync(fixturePath, "utf8");

  console.log("Running synthesizer on simple-pattern fixture...");
  const out = await runSynthesizer({
    transcript,
    candidates: [],
    approved: { tools: [], extensions: [] },
    rejectedSummary: "(none)",
    installedPackages: ["pi-subagents", "pi-lens"],
  });

  if (!out) {
    console.error("Synthesizer returned null. Check that `pi` is on PATH and a model is configured.");
    process.exit(1);
  }
  console.log(JSON.stringify(out, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
