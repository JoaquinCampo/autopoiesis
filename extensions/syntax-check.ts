import { spawn } from "child_process";
import { writeFileSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { CONFIG } from "./config.ts";

export type SyntaxResult = { ok: true } | { ok: false; error: string };

export async function syntaxCheck(code: string): Promise<SyntaxResult> {
  const dir = mkdtempSync(join(tmpdir(), "ap-syntax-"));
  const file = join(dir, "candidate.ts");
  writeFileSync(file, code);
  return new Promise(resolve => {
    const proc = spawn("bun", ["build", "--no-bundle", file], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let err = "";
    proc.stderr!.setEncoding("utf8");
    proc.stderr!.on("data", c => { err += c; });
    const timer = setTimeout(() => proc.kill("SIGTERM"), CONFIG.syntaxCheckTimeoutMs);
    proc.on("close", code => {
      clearTimeout(timer);
      rmSync(dir, { recursive: true, force: true });
      if (code === 0) resolve({ ok: true });
      else resolve({ ok: false, error: err.slice(0, 2000) || `exit ${code}` });
    });
    proc.on("error", e => {
      clearTimeout(timer);
      rmSync(dir, { recursive: true, force: true });
      resolve({ ok: false, error: e.message });
    });
  });
}
