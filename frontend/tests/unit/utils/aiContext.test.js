import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import test from "node:test"
import { buildEditorContext } from "../../../src/utils/aiContext.js"

const sha256Hex = (content) => createHash("sha256").update(content || "").digest("hex")

test("editor context excludes secret files and sensitive key material", async () => {
  const env = await buildEditorContext({
    filePath: "config/.env.local",
    content: "API_KEY=top-secret-value",
    selection: { text: "top-secret-value", range: { start: { line: 1, column: 9 }, end: { line: 1, column: 25 } } },
  })
  assert.equal(env.content, "")
  assert.equal(env.selection, null)
  assert.equal(env.contentExcluded, true)

  const source = await buildEditorContext({
    filePath: "src/config.js",
    content: 'const apiKey = "a-literal-secret-value"',
  })
  assert.match(source.content, /redacted possible secret/)
  assert.doesNotMatch(source.content, /a-literal-secret-value/)

  const credentials = await buildEditorContext({
    filePath: "secrets/config.js",
    content: "const key = 'value'",
  })
  assert.equal(credentials.content, "")
  assert.equal(credentials.contentExcluded, true)
})

test("editor context bounds file and selection text and validates positions", async () => {
  const context = await buildEditorContext({
    filePath: "src/main.js",
    fileId: "64a000000000000000000003",
    content: "x".repeat(25000),
    selection: {
      text: "y".repeat(5000),
      range: { start: { line: 0, column: 2 }, end: { line: 3, column: 5 } },
    },
    cursor: { line: 4, column: 0 },
    bufferStatus: "dirty",
  })

  assert.equal(context.content.length, 20000)
  assert.equal(context.selection.text.length, 4000)
  assert.deepEqual(context.selection.range.start, { line: 1, column: 2 })
  assert.deepEqual(context.cursor, { line: 4, column: 1 })
  assert.equal(context.bufferStatus, "dirty")
  assert.equal(context.sourceRevision, sha256Hex(`nexpulse-source-v1\u000064a000000000000000000003\u0000src/main.js\u0000${"x".repeat(20000)}`))
})

test("editor context assigns the canonical content revision", async () => {
  const context = await buildEditorContext({ fileId: "64a000000000000000000003", filePath: "src/main.js", content: "hello world" })
  assert.equal(context.sourceRevision, sha256Hex("nexpulse-source-v1\u000064a000000000000000000003\u0000src/main.js\u0000hello world"))
})

test("editor context revision changes only when content changes", async () => {
  const first = await buildEditorContext({ filePath: "src/main.js", content: "const value = 1;" })
  const second = await buildEditorContext({ filePath: "src/main.js", content: "const value = 2;" })
  assert.notEqual(first.sourceRevision, second.sourceRevision)
  const third = await buildEditorContext({ filePath: "src/main.js", content: "const value = 1;" })
  assert.equal(first.sourceRevision, third.sourceRevision)
})

test("editor context revision is content based across file paths", async () => {
  const first = await buildEditorContext({ fileId: "64a000000000000000000003", filePath: "src/a.js", content: "same content" })
  const second = await buildEditorContext({ fileId: "64a000000000000000000003", filePath: "src/deep/b.js", content: "same content" })
  assert.notEqual(first.sourceRevision, second.sourceRevision)
})

test("editor context cross-language revision vector is stable", async () => {
  const context = await buildEditorContext({
    fileId: "64A000000000000000000003",
    filePath: "src\\unicode.js",
    content: "hello",
  })
  assert.equal(
    context.sourceRevision,
    "5b95ab126ecd280bff6ff1cc0e47e45e6f372ec75056f54d2bb5f1c006131735",
  )
})