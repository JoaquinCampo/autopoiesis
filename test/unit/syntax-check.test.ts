import { test, expect } from "bun:test";
import { syntaxCheck } from "../../extensions/syntax-check.ts";

test("valid TS passes", async () => {
  const code = `export default function (pi: any) { console.log("ok"); }`;
  const r = await syntaxCheck(code);
  expect(r.ok).toBe(true);
});

test("missing brace fails", async () => {
  const code = `export default function (pi: any) { console.log("ok"); `;
  const r = await syntaxCheck(code);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toBeDefined();
});

test("invalid identifier fails", async () => {
  const code = `export default function (pi: any) { 12foo; }`;
  const r = await syntaxCheck(code);
  expect(r.ok).toBe(false);
});
