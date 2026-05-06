import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { registerObserver } from "./observer.ts";
import { registerApproverWidget, registerApproverCommands } from "./approver.ts";

const INSTALLED_PACKAGES = [
  "pi-subagents",
  "pi-mcp-adapter",
  "pi-web-access",
  "@juicesharp/rpiv-advisor",
  "@samfp/pi-memory",
  "pi-lens",
];

export default function (pi: ExtensionAPI): void {
  registerApproverCommands(pi);
  registerApproverWidget(pi);
  registerObserver(pi, INSTALLED_PACKAGES);
}
