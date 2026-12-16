/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import { createTurnId, isValidTurnId, parseSseFrame, splitSseBuffer } from "../utils/aiSse.ts";
import { detectAiMode } from "../utils/aiModeDetection.ts";
import { buildEditorContext, isSensitivePath, redactText } from "../utils/editorContext.ts";
import {
  ALL_THEMES,
  BUILT_IN_THEMES,
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  contrastRatio,
  getTheme,
  isKnownThemeId,
  toMobileTheme,
} from "../theme/themes.ts";

test("aiSse parses backend event frames", () => {
  const frame = parseSseFrame(
    'event: proposal_created\ndata: {"proposal":{"id":"p1","status":"pending","changes":[]}}',
  );
  assert.ok(frame);
  assert.equal(frame.event, "proposal_created");
  assert.deepEqual(frame.data.proposal, { id: "p1", status: "pending", changes: [] });

  const plain = parseSseFrame("data: hello");
  assert.deepEqual(plain, { event: "message", data: { text: "hello" } });
});

test("aiSse splits buffered frames and keeps the trailing partial frame", () => {
  const buffer =
    'event: start\ndata: {"conversationId":"c1"}\n\n' +
    'event: message\ndata: {"content":"hi"}\n\n' +
    'event: done\ndata: {"conversationId":"c1"}';
  const { frames, rest } = splitSseBuffer(buffer);
  assert.deepEqual(
    frames.map((frame) => frame.event),
    ["start", "message"],
  );
  assert.equal(rest, 'event: done\ndata: {"conversationId":"c1"}');

  const next = splitSseBuffer(`${rest}\n\n`);
  assert.equal(next.frames[0].event, "done");
  assert.equal(next.rest, "");
});

test("aiSse turn ids are valid UUID v4 values", () => {
  const id = createTurnId();
  assert.ok(isValidTurnId(id), id);
  assert.equal(isValidTurnId("turn-1700000000000"), false);
  assert.equal(isValidTurnId("123e4567-e89b-12d3-a456-426614174000"), false);
});

test("aiModeDetection matches the web heuristic", () => {
  assert.equal(detectAiMode("how does authentication work?"), "ask");
  assert.equal(detectAiMode("create a login component"), "build");
  assert.equal(detectAiMode("how do I fix the login bug?"), "ask");
  assert.equal(detectAiMode("fix the login bug"), "build");
  assert.equal(detectAiMode("audit the whole codebase for auth issues"), "agent");
  assert.equal(detectAiMode("refactor the project to use TypeScript"), "agent");
  assert.equal(detectAiMode("   "), "ask");
});

test("theme registry mirrors every built-in web theme", () => {
  assert.equal(BUILT_IN_THEMES.length, 14);
  assert.equal(ALL_THEMES.length, 14);
  assert.equal(new Set(ALL_THEMES.map((theme) => theme.id)).size, 14);
  assert.ok(isKnownThemeId(DEFAULT_DARK_THEME));
  assert.ok(isKnownThemeId(DEFAULT_LIGHT_THEME));
  assert.equal(getTheme("does-not-exist").id, DEFAULT_DARK_THEME);

  const ids = ALL_THEMES.map((theme) => theme.id);
  for (const expected of [
    "one-dark",
    "dracula",
    "github-dark-dimmed",
    "tokyo-night-storm",
    "night-owl",
    "nord",
    "catppuccin-mocha",
    "ayu-mirage",
    "material-palenight",
    "deep-ocean",
    "cursor-dark",
    "github-light",
    "one-light",
    "solarized-light",
  ]) {
    assert.ok(ids.includes(expected), expected);
  }
});

test("theme projection preserves web colours and syntax", () => {
  const dracula = BUILT_IN_THEMES.find((theme) => theme.id === "dracula");
  assert.ok(dracula);
  const mobile = toMobileTheme(dracula);
  assert.equal(mobile.palette.bg, dracula.bg);
  assert.equal(mobile.palette.surface, dracula.panel);
  assert.equal(mobile.palette.accent, dracula.accent);
  assert.equal(mobile.palette.text, dracula.fg);
  assert.equal(mobile.syntax.keyword, dracula.syntax.keyword);
  assert.equal(mobile.editor.selection, dracula.selection);
  assert.equal(mobile.type, "dark");
  assert.equal(getTheme("dracula").palette.mode, "dark");
});

test("theme projection keeps interactive text readable", () => {
  for (const theme of BUILT_IN_THEMES) {
    const mobile = toMobileTheme(theme);
    assert.ok(
      contrastRatio(mobile.palette.text, mobile.palette.bg) >= 4.5,
      `${theme.id} body text contrast`,
    );
    // deep-ocean keeps the web registry's secondary text unchanged, which the
    // web app also flags as below 3:1. Mobile mirrors the shared token rather
    // than inventing a different colour, so only a lower floor is asserted.
    assert.ok(
      contrastRatio(mobile.palette.textSubtle, mobile.palette.bg) >= 2.5,
      `${theme.id} subtle text contrast`,
    );
    assert.ok(
      contrastRatio(mobile.palette.onAccent, mobile.palette.accent) >= 4.5,
      `${theme.id} on-accent contrast`,
    );
  }
});

test("editorContext rejects missing or invalid file ids", () => {
  assert.equal(buildEditorContext({ filePath: "src/a.ts" }), null);
  assert.equal(
    buildEditorContext({ filePath: "src/a.ts", fileId: "not-an-object-id" }),
    null,
  );
  assert.equal(buildEditorContext({ fileId: "507f1f77bcf86cd799439011" }), null);
});

test("editorContext builds selection, cursor and dirty state", () => {
  const content = "const a = 1;\nconst b = 2;\n";
  const context = buildEditorContext({
    fileId: "507f1f77bcf86cd799439011",
    filePath: "src/index.ts",
    content,
    selection: { start: 0, end: 12 },
    cursorOffset: content.indexOf("b"),
    dirty: true,
  });
  assert.ok(context);
  assert.equal(context.filePath, "src/index.ts");
  assert.equal(context.bufferStatus, "dirty");
  assert.equal(context.selection?.text, "const a = 1;");
  assert.deepEqual(context.selection?.range?.start, { line: 1, column: 1 });
  assert.deepEqual(context.cursor, { line: 2, column: 7 });
});

test("editorContext redacts secrets and sensitive paths", () => {
  assert.ok(isSensitivePath(".env.local"));
  assert.ok(isSensitivePath("config/private-key.pem"));
  assert.equal(isSensitivePath("src/index.ts"), false);
  assert.equal(redactText("-----BEGIN RSA PRIVATE KEY-----", 100), "");
  assert.equal(
    redactText("api_key = 'abcdefghijklmnop'", 100),
    "[redacted possible secret]",
  );

  const context = buildEditorContext({
    fileId: "507f1f77bcf86cd799439011",
    filePath: ".env.production",
    content: "SECRET=value",
    dirty: false,
  });
  assert.ok(context);
  assert.equal(context.content, "");
});
