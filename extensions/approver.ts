import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { listPendingProposals } from "./state.ts";
import { PATHS } from "./config.ts";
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
