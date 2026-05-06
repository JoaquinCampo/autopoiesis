import { test, expect } from "bun:test";
import { parseSynthesizerOutput } from "../../extensions/synthesizer.ts";

test("parses well-formed JSON", () => {
  const out = `{
    "candidates_updated": [],
    "candidates_new": [],
    "graduations": []
  }`;
  const r = parseSynthesizerOutput(out);
  expect(r).not.toBeNull();
  expect(r!.candidates_new).toEqual([]);
});

test("extracts JSON when fenced in markdown", () => {
  const out = "Here is the result:\n```json\n{\"candidates_updated\":[],\"candidates_new\":[],\"graduations\":[]}\n```\n";
  const r = parseSynthesizerOutput(out);
  expect(r).not.toBeNull();
});

test("returns null on malformed input", () => {
  expect(parseSynthesizerOutput("not json at all")).toBeNull();
  expect(parseSynthesizerOutput("{ bad json")).toBeNull();
});

test("returns null when required keys missing", () => {
  expect(parseSynthesizerOutput(`{"only": "this"}`)).toBeNull();
});
