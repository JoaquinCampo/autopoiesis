import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { listPendingProposals, promoteApproved, archiveRejected, readManifest, readCandidates } from "./state.ts";
import { PATHS } from "./config.ts";
import { isSelfModification } from "./guard.ts";
import { maybeAutoPromote } from "./auto-promote.ts";
import { readAuditLog } from "./observability.ts";
import { existsSync, renameSync, mkdirSync, readdirSync } from "fs";
import { join } from "path";
import type { Proposal } from "./types.ts";

function pendingForCwd(cwd: string): Proposal[] {
  return [
    ...listPendingProposals(PATHS.projectRoot(cwd)),
    ...listPendingProposals(PATHS.globalRoot()),
  ];
}

export function registerApproverWidget(pi: ExtensionAPI): void {
  pi.on("session_start", async (_event: any, ctx: any) => {
    const pending = pendingForCwd(ctx.cwd);
    if (pending.length === 0) return;
    const first = pending[0]!;
    ctx.ui.setWidget("autopoiesis-pending", (_tui: any, theme: any) => ({
      render(width: number): string[] {
        const head = theme.fg("accent", `🌱 ${pending.length} autopoiesis proposal${pending.length === 1 ? "" : "s"} pending`);
        const hint = theme.fg("dim", `  /autopoiesis review`);
        const preview = theme.fg("dim", `  next: ${first.name} - ${first.candidate.summary.slice(0, width - 14)}`);
        return [head, preview, hint];
      },
      invalidate() {},
    }));
  });
}

export function registerApproverCommands(pi: ExtensionAPI): void {
  pi.registerCommand("autopoiesis", {
    description: "Review pending autopoiesis proposals",
    handler: async (args: string, ctx: any) => {
      const sub = (args ?? "").trim().split(/\s+/)[0] ?? "";
      if (sub === "review" || sub === "") {
        return runReview(pi, ctx);
      }
      if (sub === "status") return runStatus(ctx);
      if (sub === "log") {
        const tailArg = (args ?? "").split(/\s+/)[1];
        const n = tailArg && /^\d+$/.test(tailArg) ? parseInt(tailArg, 10) : 20;
        return runLog(ctx, n);
      }
      if (sub === "quarantine") {
        const name = (args ?? "").split(/\s+/).slice(1).join(" ").trim();
        if (!name) { ctx.ui.notify("Usage: /autopoiesis quarantine <name>", "warning"); return; }
        return runQuarantine(ctx, name);
      }
      ctx.ui.notify(`unknown subcommand: ${sub}`, "warning");
    },
  });
}

async function runReview(pi: ExtensionAPI, ctx: any): Promise<void> {
  const pending = pendingForCwd(ctx.cwd);
  if (pending.length === 0) {
    ctx.ui.notify("No pending proposals.", "info");
    return;
  }

  for (const proposal of pending) {
    const summary = `${proposal.name} (${proposal.kind}, ${proposal.scope}) - ${proposal.candidate.summary}`;
    const body =
      `Pattern: ${proposal.candidate.summary}\n` +
      `Rationale: ${proposal.rationale}\n` +
      `Advisor: ${proposal.advisor_verdict?.verdict ?? "pending"}\n\n` +
      `--- code (${proposal.code.split("\n").length} lines) ---\n` +
      proposal.code.slice(0, 4000) +
      (proposal.code.length > 4000 ? "\n... [truncated]" : "");

    const choice = await ctx.ui.input(
      `${summary}\n\n${body}\n\nAction: [a]pprove / [r]eject / [d]efer`,
      "a/r/d",
    );
    const c = (choice ?? "d").trim().toLowerCase()[0];

    const root = proposal.scope === "global" ? PATHS.globalRoot() : PATHS.projectRoot(ctx.cwd);

    if (c === "a") {
      if (isSelfModification(proposal.name)) {
        ctx.ui.notify(`Refusing to approve self-modification: ${proposal.name}`, "error");
        archiveRejected(root, proposal.id, "self-modification", "blocked at approve time");
        continue;
      }
      const targetDir = proposal.scope === "global" ? PATHS.globalExtensions() : PATHS.projectExtensions(ctx.cwd);
      promoteApproved(proposal, targetDir, root);
      ctx.ui.notify(`Approved: ${proposal.name}`, "success");
      const updatedManifest = readManifest(root);
      const allToolNames = [
        ...updatedManifest.tools.map(t => t.name),
        ...updatedManifest.extensions.map(e => e.name),
      ];
      await maybeAutoPromote(proposal, allToolNames, ctx.cwd);
    } else if (c === "r") {
      const reason = await ctx.ui.input("Reason for rejection (optional)", "");
      archiveRejected(root, proposal.id, "user", reason ?? "");
      ctx.ui.notify(`Rejected: ${proposal.name}`, "info");
    } else {
      ctx.ui.notify(`Deferred: ${proposal.name}`, "info");
    }
  }
}

function runStatus(ctx: any): void {
  const projectPending = listPendingProposals(PATHS.projectRoot(ctx.cwd));
  const globalPending = listPendingProposals(PATHS.globalRoot());
  const projCands = readCandidates(join(PATHS.projectRoot(ctx.cwd), "candidates.jsonl")).length;
  const globCands = readCandidates(join(PATHS.globalRoot(), "candidates.jsonl")).length;
  const recent = readAuditLog().slice(-5);
  const lines = [
    `Pending project: ${projectPending.length}`,
    `Pending global:  ${globalPending.length}`,
    `Candidates project: ${projCands}`,
    `Candidates global:  ${globCands}`,
    `Recent log:`,
    ...recent.map(e => `  ${e.timestamp}  ${JSON.stringify(e)}`),
  ].join("\n");
  ctx.ui.notify(lines, "info");
}

function runLog(ctx: any, n: number): void {
  const tail = readAuditLog().slice(-n);
  ctx.ui.notify(tail.map(e => JSON.stringify(e)).join("\n") || "(empty)", "info");
}

function runQuarantine(ctx: any, name: string): void {
  for (const dir of [PATHS.projectExtensions(ctx.cwd), PATHS.globalExtensions()]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      if (f === `${name}.ts`) {
        const quarantineDir = join(dir, ".quarantine");
        mkdirSync(quarantineDir, { recursive: true });
        renameSync(join(dir, f), join(quarantineDir, f));
        ctx.ui.notify(`Quarantined ${f} in ${dir}`, "success");
        return;
      }
    }
  }
  ctx.ui.notify(`Not found: ${name}`, "warning");
}
