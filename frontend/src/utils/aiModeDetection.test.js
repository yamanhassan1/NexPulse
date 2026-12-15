import test from "node:test"
import assert from "node:assert/strict"
import { detectAiMode } from "./aiModeDetection.js"

test("empty or missing prompts default to ask", () => {
  assert.equal(detectAiMode(""), "ask")
  assert.equal(detectAiMode(undefined), "ask")
  assert.equal(detectAiMode(null), "ask")
})

test("questions and explanations stay read-only", () => {
  assert.equal(detectAiMode("Explain the structure of this project."), "ask")
  assert.equal(detectAiMode("What does this function do?"), "ask")
  assert.equal(detectAiMode("Review the active file and suggest improvements."), "ask")
  assert.equal(detectAiMode("Help me understand this error"), "ask")
  assert.equal(detectAiMode("How does the auth middleware work?"), "ask")
})

test("mutation prompts select build", () => {
  assert.equal(detectAiMode("Create a reusable button component"), "build")
  assert.equal(detectAiMode("Add tests for the active file."), "build")
  assert.equal(detectAiMode("Rename this file to utils.js"), "build")
  assert.equal(detectAiMode("Fix the typo in README"), "build")
  assert.equal(detectAiMode("Scaffold a project for a todo app"), "build")
})

test("multi-step and project-wide prompts select agent", () => {
  assert.equal(detectAiMode("Inspect the project and prepare an implementation proposal for auth"), "agent")
  assert.equal(detectAiMode("Trace this bug through the project and prepare a focused fix"), "agent")
  assert.equal(detectAiMode("Audit the codebase for unsafe renders"), "agent")
  assert.equal(detectAiMode("Plan a multi-step migration of the API layer"), "agent")
})

test("agent intent wins over a build verb", () => {
  assert.equal(detectAiMode("Find and fix every stale import across the project"), "agent")
})

test("a how-to question with a mutation verb stays a question", () => {
  assert.equal(detectAiMode("How do I add a new route?"), "ask")
})

test("detection is case-insensitive", () => {
  assert.equal(detectAiMode("CREATE a new page"), "build")
})