import { test, expect } from "bun:test";
import { findOverlappingProjects } from "../../extensions/auto-promote.ts";
import type { ProjectsIndex } from "../../extensions/types.ts";

test("findOverlappingProjects returns paths with shared tool name", () => {
  const idx: ProjectsIndex = {
    "/proj/a": { last_seen_iso: "2026", approved_tool_names: ["find_test_files", "lint_python"] },
    "/proj/b": { last_seen_iso: "2026", approved_tool_names: ["find_test_files"] },
    "/proj/c": { last_seen_iso: "2026", approved_tool_names: ["unrelated"] },
  };
  expect(findOverlappingProjects(idx, "find_test_files", "/proj/a").sort()).toEqual(["/proj/b"]);
  expect(findOverlappingProjects(idx, "lint_python", "/proj/a")).toEqual([]);
});

test("findOverlappingProjects excludes the source project", () => {
  const idx: ProjectsIndex = {
    "/proj/a": { last_seen_iso: "2026", approved_tool_names: ["x"] },
  };
  expect(findOverlappingProjects(idx, "x", "/proj/a")).toEqual([]);
});
