import { test, expect, beforeEach, afterEach } from "bun:test";
import { atomicWrite } from "../../extensions/state.ts";
import { readFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atomic-test-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("atomicWrite writes content and removes tmp file", () => {
  const path = join(dir, "f.txt");
  atomicWrite(path, "hello");
  expect(readFileSync(path, "utf8")).toBe("hello");
  expect(existsSync(`${path}.tmp`)).toBe(false);
});

test("atomicWrite overwrites existing file", () => {
  const path = join(dir, "f.txt");
  writeFileSync(path, "old");
  atomicWrite(path, "new");
  expect(readFileSync(path, "utf8")).toBe("new");
});

test("atomicWrite creates parent dir if missing", () => {
  const path = join(dir, "nested", "deeper", "f.txt");
  atomicWrite(path, "ok");
  expect(readFileSync(path, "utf8")).toBe("ok");
});
