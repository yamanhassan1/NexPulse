import assert from "node:assert/strict";
import test from "node:test";
import { buildFileDiff } from "../src/utils/fileDiff.js";

test("file diff highlights localized changes with surrounding context", () => {
  const diff = buildFileDiff("first\nbefore\nlast", "first\nafter\nlast");
  assert.match(diff, /^@@/);
  assert.match(diff, /-before/);
  assert.match(diff, /\+after/);
  assert.match(diff, / first/);
});

test("file diff handles added and removed files", () => {
  assert.match(buildFileDiff("", "created"), /\+created/);
  assert.match(buildFileDiff("removed", ""), /-removed/);
});
