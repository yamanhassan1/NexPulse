/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_EDITOR_PREFERENCES,
  normalizeEditorPreferences,
} from "../utils/editorPreferences.ts";

test("editor preferences default when nothing is stored", () => {
  assert.deepEqual(normalizeEditorPreferences(undefined), DEFAULT_EDITOR_PREFERENCES);
  assert.deepEqual(normalizeEditorPreferences(null), DEFAULT_EDITOR_PREFERENCES);
  assert.deepEqual(normalizeEditorPreferences({}), DEFAULT_EDITOR_PREFERENCES);
});

test("editor preferences accept stored overrides", () => {
  const prefs = normalizeEditorPreferences({
    lineNumbers: false,
    activeLine: false,
    bracketMatching: false,
    wordWrap: true,
    tabSize: 4,
  });
  assert.deepEqual(prefs, {
    lineNumbers: false,
    activeLine: false,
    bracketMatching: false,
    wordWrap: true,
    tabSize: 4,
  });
});

test("editor preferences reject invalid values", () => {
  const prefs = normalizeEditorPreferences({
    lineNumbers: "yes",
    wordWrap: 1,
    tabSize: 8,
  });
  assert.equal(prefs.lineNumbers, true);
  assert.equal(prefs.wordWrap, false);
  assert.equal(prefs.tabSize, 2);
});
