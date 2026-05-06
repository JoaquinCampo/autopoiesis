import { appendFileSync, existsSync, readFileSync, mkdirSync } from "fs";
import { dirname } from "path";
import { PATHS } from "./config.ts";

let logPathOverride: string | null = null;
export function setLogPathOverride(path: string | null): void { logPathOverride = path; }
function logPath(): string { return logPathOverride ?? PATHS.log(); }

export type LogEntry = { timestamp: string } & Record<string, unknown>;

export function writeAuditLog(entry: Record<string, unknown>): void {
  const path = logPath();
  mkdirSync(dirname(path), { recursive: true });
  const full: LogEntry = { timestamp: new Date().toISOString(), ...entry };
  appendFileSync(path, JSON.stringify(full) + "\n");
}

export function readAuditLog(): LogEntry[] {
  const path = logPath();
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map(l => JSON.parse(l) as LogEntry);
}
