import { test, expect } from "bun:test";
import { ulid, evidenceHash } from "../../extensions/ids.ts";
import type { Evidence } from "../../extensions/types.ts";

test("ulid produces a unique string each call", () => {
  const a = ulid();
  const b = ulid();
  expect(a).not.toBe(b);
  expect(a).toMatch(/^[0-9A-Z]{26}$/);
});

test("evidenceHash is deterministic", () => {
  const ev: Evidence[] = [
    { session_id: "s1", timestamp: "t1", snippet: "x", confidence: 0.5 },
    { session_id: "s2", timestamp: "t2", snippet: "y", confidence: 0.6 },
  ];
  expect(evidenceHash(ev)).toBe(evidenceHash(ev));
});

test("evidenceHash is order-independent", () => {
  const a: Evidence[] = [
    { session_id: "s1", timestamp: "t1", snippet: "x", confidence: 0.5 },
    { session_id: "s2", timestamp: "t2", snippet: "y", confidence: 0.6 },
  ];
  const b: Evidence[] = [
    { session_id: "s2", timestamp: "t2", snippet: "y", confidence: 0.6 },
    { session_id: "s1", timestamp: "t1", snippet: "x", confidence: 0.5 },
  ];
  expect(evidenceHash(a)).toBe(evidenceHash(b));
});

test("evidenceHash differs for different evidence", () => {
  const a: Evidence[] = [{ session_id: "s1", timestamp: "t1", snippet: "x", confidence: 0.5 }];
  const b: Evidence[] = [{ session_id: "s1", timestamp: "t1", snippet: "y", confidence: 0.5 }];
  expect(evidenceHash(a)).not.toBe(evidenceHash(b));
});
