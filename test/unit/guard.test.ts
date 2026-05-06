import { test, expect } from "bun:test";
import { isSelfModification, collidesWithExistingTools } from "../../extensions/guard.ts";

test("isSelfModification flags autopoiesis paths", () => {
  expect(isSelfModification("autopoiesis.ts")).toBe(true);
  expect(isSelfModification("autopoiesis-helpers.ts")).toBe(true);
  expect(isSelfModification("/some/path/autopoiesis.ts")).toBe(true);
  expect(isSelfModification("AUTOPOIESIS.TS")).toBe(true);
});

test("isSelfModification ignores other paths", () => {
  expect(isSelfModification("foo.ts")).toBe(false);
  expect(isSelfModification("auto.ts")).toBe(false);
});

test("collidesWithExistingTools detects exact name match", () => {
  expect(collidesWithExistingTools("read", ["read", "write", "bash"])).toBe(true);
  expect(collidesWithExistingTools("foobar", ["read", "write"])).toBe(false);
});
