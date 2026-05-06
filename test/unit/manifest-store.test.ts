import { test, expect, beforeEach, afterEach } from "bun:test";
import {
  readManifest,
  appendApproved,
  readProjectsIndex,
  upsertProjectIndex,
} from "../../extensions/state.ts";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "manifest-test-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

test("readManifest returns empty for missing file", () => {
  expect(readManifest(root)).toEqual({ tools: [], extensions: [] });
});

test("appendApproved adds to correct kind list", () => {
  appendApproved(root, "tool", { name: "x", id: "1", approved_at: "2026", source_candidate_id: "c1" });
  appendApproved(root, "extension", { name: "y", id: "2", approved_at: "2026", source_candidate_id: "c2" });
  const m = readManifest(root);
  expect(m.tools).toHaveLength(1);
  expect(m.extensions).toHaveLength(1);
  expect(m.tools[0]!.name).toBe("x");
});

test("appendApproved is idempotent on same id", () => {
  const entry = { name: "x", id: "1", approved_at: "2026", source_candidate_id: "c1" };
  appendApproved(root, "tool", entry);
  appendApproved(root, "tool", entry);
  expect(readManifest(root).tools).toHaveLength(1);
});

test("projects index round-trip", () => {
  const indexPath = join(root, "projects-index.json");
  expect(readProjectsIndex(indexPath)).toEqual({});
  upsertProjectIndex(indexPath, "/proj/a", { last_seen_iso: "2026", approved_tool_names: ["t1"] });
  upsertProjectIndex(indexPath, "/proj/b", { last_seen_iso: "2026", approved_tool_names: ["t2"] });
  const idx = readProjectsIndex(indexPath);
  expect(Object.keys(idx).sort()).toEqual(["/proj/a", "/proj/b"]);
});
