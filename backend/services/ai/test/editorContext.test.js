import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeEditorContext, canonicalRevision, contentRevision } from "../src/utils/editorContext.js";


test("sensitive paths and credential material are excluded", () => {
  const env = sanitizeEditorContext({
    filePath: "config/.env.production",
    content: "DATABASE_URL=mongodb://private",
    selection: { text: "private" },
  });
  assert.equal(env.content, "");
  assert.equal(env.selection, null);
  assert.equal(env.contentExcluded, true);

  const source = sanitizeEditorContext({
    filePath: "src/config.js",
    content: 'const apiKey = "literal-secret-value"',
  });
  assert.match(source.content, /redacted possible secret/);
  assert.doesNotMatch(source.content, /literal-secret-value/);
});

test("editor context is bounded, normalized, and assigns a canonical content revision", () => {
  const boundedRevision = canonicalRevision({
    fileId: "64a000000000000000000003",
    filePath: "src/main.js",
    content: "x".repeat(20000),
  });
  const context = sanitizeEditorContext({
    filePath: "src\\main.js",
    fileId: "64a000000000000000000003",
    content: "x".repeat(25000),
    sourceRevision: boundedRevision,
    selection: {
      text: "y".repeat(5000),
      range: { start: { line: 0, column: 2 }, end: { line: 3, column: 5 } },
    },
    cursor: { line: 4, column: 0 },
    bufferStatus: "dirty",
  });

  assert.equal(context.filePath, "src/main.js");
  assert.equal(context.content.length, 20000);
  assert.equal(context.selection.text.length, 4000);
  assert.deepEqual(context.selection.range.start, { line: 1, column: 2 });
  assert.deepEqual(context.cursor, { line: 4, column: 1 });
  assert.equal(context.bufferStatus, "dirty");
  assert.equal(context.sourceRevision, canonicalRevision({
    fileId: "64a000000000000000000003",
    filePath: "src/main.js",
    content: "x".repeat(20000),
  }));
});

test("editor context computes a source revision without trusting client input", () => {
  const validRevision = canonicalRevision({
    fileId: "",
    filePath: "src/main.js",
    content: "const value = 1;",
  });
  const valid = sanitizeEditorContext({
    filePath: "src/main.js",
    content: "const value = 1;",
    sourceRevision: validRevision,
  });
  assert.equal(valid.sourceRevision, validRevision);

  const missing = sanitizeEditorContext({
    filePath: "src/main.js",
    content: "const value = 1;",
  });
  assert.equal(missing.sourceRevision, canonicalRevision({
    fileId: "",
    filePath: "src/main.js",
    content: "const value = 1;",
  }));

  const invalid = sanitizeEditorContext({
    filePath: "src/main.js",
    content: "const value = 1;",
    sourceRevision: "not-a-valid-revision",
  });
  assert.equal(invalid.sourceRevision, validRevision);
});

test("editor context never trusts a mismatched client revision", () => {
  const context = sanitizeEditorContext({
    fileId: "64A000000000000000000003",
    filePath: "src/main.js",
    content: "const value = 1;",
    sourceRevision: "f".repeat(64),
  });
  assert.equal(context.sourceRevision, canonicalRevision({
    fileId: "64A000000000000000000003",
    filePath: "src/main.js",
    content: "const value = 1;",
  }));
  assert.notEqual(context.sourceRevision, "f".repeat(64));
});

test("editor context uses one canonical content revision across files and contents", () => {
  const revisionA = canonicalRevision({
    fileId: "",
    filePath: "src/a.js",
    content: "same content",
  });
  const first = sanitizeEditorContext({
    filePath: "src/a.js",
    content: "same content",
    sourceRevision: revisionA,
  });
  const revisionB = canonicalRevision({
    fileId: "",
    filePath: "src/deep/b.js",
    content: "same content",
  });
  const second = sanitizeEditorContext({
    filePath: "src/deep/b.js",
    content: "same content",
    sourceRevision: revisionB,
  });
  assert.notEqual(first.sourceRevision, second.sourceRevision);
  assert.equal(first.sourceRevision, canonicalRevision({
    fileId: "",
    filePath: "src/a.js",
    content: "same content",
  }));
});

test("editor context computes the canonical revision for unicode content", () => {
  const content = "const value = 'héllo — wörld';";
  const revision = canonicalRevision({
    fileId: "",
    filePath: "src/main.js",
    content,
  });
  const context = sanitizeEditorContext({
    filePath: "src/main.js",
    content,
    sourceRevision: revision,
  });
  assert.equal(context.sourceRevision, canonicalRevision({
    fileId: "",
    filePath: "src/main.js",
    content,
  }));
  assert.equal(contentRevision(content), canonicalRevision({ content }));
});

test("editor context assigns the empty-content revision for empty buffers", () => {
  const revision = canonicalRevision({
    fileId: "",
    filePath: "src/main.js",
    content: "",
  });
  const context = sanitizeEditorContext({
    filePath: "src/main.js",
    content: "",
    sourceRevision: revision,
  });
  assert.equal(context.sourceRevision, canonicalRevision({
    fileId: "",
    filePath: "src/main.js",
    content: "",
  }));
});