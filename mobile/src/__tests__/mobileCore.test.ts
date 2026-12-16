/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import {
  detectLanguage,
  extractSessionCookieFromHeader,
  normalizeGatewayUrl,
  parseMessageSegments,
  stripAnsi,
} from "../utils/codeUtils.ts";
import {
  analyzeDiagnostics,
  applySmartEdit,
  duplicateCurrentLine,
  findMatchingBracket,
  getAutocompleteSuggestions,
  getCursorLineCol,
  getOffsetForLine,
  selectCurrentLine,
  toggleLineComment,
  tokenizeLine,
} from "../utils/editorEngine.ts";
import { validateMobileEnv } from "../utils/envValidation.ts";
import {
  buildPreviewDocument,
  detectEntryFile,
  parsePreviewBridgeMessage,
  resolveRelativePath,
} from "../utils/previewBuilder.ts";

test("extractSessionCookieFromHeader extracts valid UUID session cookie", () => {
  const id = "123e4567-e89b-12d3-a456-426614174000";
  assert.equal(
    extractSessionCookieFromHeader(`session=${id}; Path=/; HttpOnly; SameSite=Lax`),
    id,
  );
  assert.equal(extractSessionCookieFromHeader("other=abc"), null);
  assert.equal(extractSessionCookieFromHeader(null), null);
});

test("normalizeGatewayUrl trims trailing slashes and rejects invalid URLs", () => {
  assert.equal(normalizeGatewayUrl("http://10.0.2.2:8000///"), "http://10.0.2.2:8000");
  assert.equal(normalizeGatewayUrl("https://api.nexpulse.dev/"), "https://api.nexpulse.dev");
  assert.equal(normalizeGatewayUrl("not-a-url"), null);
  assert.equal(normalizeGatewayUrl(""), null);
});

test("detectLanguage resolves extensions and explicit overrides", () => {
  assert.equal(detectLanguage("App.tsx"), "tsx");
  assert.equal(detectLanguage("server.js"), "javascript");
  assert.equal(detectLanguage("main.py"), "python");
  assert.equal(detectLanguage("README.unknown", "markdown"), "markdown");
  assert.equal(detectLanguage("Makefile"), "plaintext");
});

test("stripAnsi removes ANSI color/control sequences and normalizes CRLF", () => {
  const raw = "\x1B[32mPASS\x1B[0m\r\n\x1B]0;title\x07Done\r";
  assert.equal(stripAnsi(raw), "PASS\nDone");
});

test("parseMessageSegments splits markdown prose and fenced code blocks", () => {
  const md = "Here is a fix:\n```ts\nconst x = 1;\n```\nDone.";
  const segments = parseMessageSegments(md);
  assert.equal(segments.length, 3);
  assert.equal(segments[0].type, "text");
  assert.deepEqual(segments[1], {
    type: "code",
    language: "ts",
    value: "const x = 1;",
  });
  assert.equal(segments[2].type, "text");
});

test("validateMobileEnv checks API URL and Firebase Web API key", () => {
  const ok = validateMobileEnv({
    apiUrl: "http://10.0.2.2:8000",
    firebaseApiKey: "AIzaSyExampleKey123",
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.hasFirebaseKey, true);
  assert.equal(ok.errors.length, 0);

  const missingKey = validateMobileEnv({
    apiUrl: "http://10.0.2.2:8000",
    firebaseApiKey: "your-firebase-web-api-key",
  });
  assert.equal(missingKey.valid, true);
  assert.equal(missingKey.hasFirebaseKey, false);
  assert.equal(missingKey.warnings.length, 1);

  const invalidUrl = validateMobileEnv({ apiUrl: "ftp://bad" });
  assert.equal(invalidUrl.valid, false);
  assert.equal(invalidUrl.errors.length, 1);
});

test("editorEngine tokenizes JS, HTML, and Python lines", () => {
  const jsTokens = tokenizeLine('const x = "hi"; // note', "javascript");
  assert.ok(jsTokens.some((t) => t.kind === "keyword" && t.text === "const"));
  assert.ok(jsTokens.some((t) => t.kind === "string" && t.text === '"hi"'));
  assert.ok(jsTokens.some((t) => t.kind === "comment"));

  const pyTokens = tokenizeLine("# python comment", "python");
  assert.deepEqual(pyTokens, [{ text: "# python comment", kind: "comment" }]);

  const htmlTokens = tokenizeLine('<div class="box"></div>', "html");
  assert.ok(htmlTokens.some((t) => t.kind === "tag" && t.text === "<div"));
});

test("editorEngine cursor, line selection, duplicate, and comment toggle", () => {
  const src = "const a = 1;\nconst b = 2;";
  assert.deepEqual(getCursorLineCol(src, 15), { line: 2, column: 3 });
  assert.equal(getOffsetForLine(src, 2), 13);
  assert.deepEqual(selectCurrentLine(src, 2), { start: 0, end: 12 });

  const dup = duplicateCurrentLine(src, 2);
  assert.equal(dup.text, "const a = 1;\nconst a = 1;\nconst b = 2;");

  const commented = toggleLineComment(src, 0, 5, "typescript");
  assert.equal(commented.text, "// const a = 1;\nconst b = 2;");
  const uncommented = toggleLineComment(commented.text, 0, 5, "typescript");
  assert.equal(uncommented.text, src);
});

test("editorEngine applySmartEdit handles auto-indent, bracket pairing, and smart backspace", () => {
  // Auto-indent after opening brace
  const afterBrace = applySmartEdit("if (ok) {", "if (ok) {\n", { start: 9, end: 9 });
  assert.equal(afterBrace.text, "if (ok) {\n  ");
  assert.equal(afterBrace.cursorOffset, 12);

  // Bracket pairing
  const paired = applySmartEdit("fn", "fn(", { start: 2, end: 2 });
  assert.equal(paired.text, "fn()");
  assert.equal(paired.cursorOffset, 3);

  // Smart backspace on empty pair
  const bs = applySmartEdit("fn()", "fn)", { start: 3, end: 3 });
  assert.equal(bs.text, "fn");
  assert.equal(bs.cursorOffset, 2);
});

test("editorEngine bracket matching, autocomplete, and diagnostics", () => {
  const code = "function test() {\n  return 1;\n";
  assert.deepEqual(findMatchingBracket("fn(a + b)", 2), { open: 2, close: 8 });

  const suggestions = getAutocompleteSuggestions("con", 3, "typescript");
  assert.ok(suggestions.some((s) => s.label === "const"));
  assert.ok(suggestions.some((s) => s.label === "console.log"));

  const codeDiags = analyzeDiagnostics(code, "typescript");
  assert.equal(codeDiags.length, 1);
  assert.equal(codeDiags[0].line, 1);

  const jsonDiags = analyzeDiagnostics('{"a": }', "json");
  assert.equal(jsonDiags.length, 1);
  assert.equal(jsonDiags[0].severity, "error");
});

test("previewBuilder detects entry file, inlines local CSS/JS, and validates bridge messages", () => {
  const files = [
    { _id: "1", name: "about.html", path: "pages/about.html", content: "<h1>About</h1>" },
    {
      _id: "2",
      name: "index.html",
      path: "index.html",
      content:
        '<html><head><link rel="stylesheet" href="./styles.css"></head><body><h1>Hi</h1><script src="./app.js"></script><script src="./missing.js"></script></body></html>',
    },
    { _id: "3", name: "styles.css", path: "styles.css", content: "h1 { color: red; }" },
    { _id: "4", name: "app.js", path: "app.js", content: "console.log('ok');" },
  ];

  const entry = detectEntryFile(files);
  assert.equal(entry?.path, "index.html");
  assert.equal(resolveRelativePath("pages/about.html", "../styles.css"), "styles.css");
  assert.equal(resolveRelativePath("index.html", "https://cdn.example.com/a.js"), null);

  const built = buildPreviewDocument(files, "index.html");
  assert.ok(built.html.includes("h1 { color: red; }"));
  assert.ok(built.html.includes("console.log('ok');"));
  assert.ok(built.html.includes("connect-src 'none'"));
  assert.deepEqual(built.missingAssets, ["missing.js"]);

  assert.deepEqual(parsePreviewBridgeMessage('{"type":"preview:ready","title":"App"}'), {
    type: "preview:ready",
    title: "App",
  });
  assert.equal(parsePreviewBridgeMessage('{"type":"arbitrary:exec"}'), null);
  assert.equal(parsePreviewBridgeMessage("not json"), null);
});
