import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { registerObserver } from "./observer.ts";
import { registerApproverWidget, registerApproverCommands } from "./approver.ts";
import { writeAuditLog } from "./observability.ts";

const INSTALLED_PACKAGES = [
  "pi-subagents",
  "pi-mcp-adapter",
  "pi-web-access",
  "@juicesharp/rpiv-advisor",
  "@samfp/pi-memory",
  "pi-lens",
];

export default function (pi: ExtensionAPI): void {
  writeAuditLog({ event: "factory_loaded", cwd: process.cwd() });
  registerApproverCommands(pi);
  registerApproverWidget(pi);
  registerObserver(pi, INSTALLED_PACKAGES);
}
