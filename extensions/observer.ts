import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { mkdirSync } from "fs";
import { atomicWrite } from "./state.ts";
import { PATHS } from "./config.ts";
import { ulid } from "./ids.ts";
import { writeAuditLog } from "./observability.ts";
import { entriesToTranscript } from "./transcript.ts";

const here = dirname(fileURLToPath(import.meta.url));
const WORKER_PATH = join(here, "synth-worker.ts");

export function registerObserver(pi: ExtensionAPI, installedPackages: string[]): void {
  const dispatch = (
    source: string,
    transcript: string,
    sessionId: string,
    cwd: string,
  ): void => {
    const root = PATHS.projectRoot(cwd);
    const runId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${ulid().slice(-6)}`;

    if (transcript.trim().length === 0) {
      writeAuditLog({ event: "skip_empty_transcript", source, session_id: sessionId, run_id: runId });
      return;
    }

    const bundleDir = join(root, "synth-runs", "_bundles");
    mkdirSync(bundleDir, { recursive: true });
    const bundlePath = join(bundleDir, `${runId}.input.json`);
    const bundle = {
      run_id: runId,
      source,
      session_id: sessionId,
      cwd,
      root,
      transcript,
      installed_packages: installedPackages,
    };
    atomicWrite(bundlePath, JSON.stringify(bundle));

    writeAuditLog({
      event: "trigger_dispatched",
      source,
      session_id: sessionId,
      run_id: runId,
      transcript_chars: transcript.length,
      worker: WORKER_PATH,
      bundle: bundlePath,
    });

    try {
      const child = spawn("bun", [WORKER_PATH, bundlePath], {
        detached: true,
        stdio: "ignore",
      });
      child.unref();
    } catch (e) {
      writeAuditLog({
        event: "worker_spawn_failed",
        run_id: runId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  };

  pi.on("session_before_compact", async (event: any, ctx: any) => {
    const transcript = entriesToTranscript(event?.branchEntries ?? []);
    const sessionId = ctx?.sessionManager?.getSessionId?.() ?? "unknown";
    dispatch("session_before_compact", transcript, sessionId, ctx.cwd);
  });

  pi.on("session_shutdown", async (_event: any, ctx: any) => {
    const entries = ctx?.sessionManager?.getEntries?.() ?? [];
    const transcript = entriesToTranscript(entries);
    const sessionId = ctx?.sessionManager?.getSessionId?.() ?? "unknown";
    dispatch("session_shutdown", transcript, sessionId, ctx.cwd);
  });
}
