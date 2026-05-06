import { test, expect, beforeEach, afterEach } from "bun:test";
import { writeAuditLog, readAuditLog, setLogPathOverride } from "../../extensions/observability.ts";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "log-test-"));
  setLogPathOverride(join(dir, "autopoiesis.log"));
});

afterEach(() => {
  setLogPathOverride(null);
  rmSync(dir, { recursive: true, force: true });
});

test("writeAuditLog appends JSONL entries", () => {
  writeAuditLog({ event: "a", id: "1" });
  writeAuditLog({ event: "b", id: "2" });
  const entries = readAuditLog();
  expect(entries).toHaveLength(2);
  expect(entries[0]!.event).toBe("a");
  expect(entries[1]!.event).toBe("b");
});

test("each entry has timestamp", () => {
  writeAuditLog({ event: "x" });
  const e = readAuditLog()[0]!;
  expect(e.timestamp).toBeDefined();
});
