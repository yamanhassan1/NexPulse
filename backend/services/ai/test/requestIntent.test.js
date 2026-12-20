import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyAiRequest,
  toolBudgetForIntent,
  toolsForIntent,
} from "../src/utils/requestIntent.js";

test("general programming questions need no project exploration", () => {
  assert.equal(classifyAiRequest("What is a JavaScript closure?"), "general");
  assert.equal(classifyAiRequest("Explain async/await with an example"), "general");
  assert.equal(classifyAiRequest(""), "general");
  assert.equal(toolBudgetForIntent("general"), 1);
  // No tree access: a general question cannot explore the project.
  assert.deepEqual(toolsForIntent("general"), ["get_file", "search_project"]);
});

test("active-file questions use the editor context", () => {
  assert.equal(classifyAiRequest("Explain this code", { hasEditorContext: true }), "active-file");
  assert.equal(classifyAiRequest("What does this function do?"), "active-file");
  assert.equal(toolBudgetForIntent("active-file"), 2);
  assert.deepEqual(toolsForIntent("active-file"), ["get_file", "search_project"]);
});

test("project questions get bounded exploration", () => {
  assert.equal(classifyAiRequest("Find the middleware that validates sessions"), "project");
  assert.equal(toolBudgetForIntent("project"), 6);
  assert.ok(toolsForIntent("project").includes("get_tree"));
});

test("explicit project-wide analysis gets a larger but bounded budget", () => {
  assert.equal(
    classifyAiRequest("Give me an overview of the whole project architecture"),
    "project-wide",
  );
  assert.equal(toolBudgetForIntent("project-wide"), 12);
});

test("editor context does not turn a general question into exploration", () => {
  // With context present, "explain" style questions stay active-file, but a
  // project question still escalates.
  assert.equal(
    classifyAiRequest("Find where routes are registered", { hasEditorContext: true }),
    "active-file",
  );
  assert.equal(
    classifyAiRequest("Search the whole codebase for the session middleware", {
      hasEditorContext: true,
    }),
    "project-wide",
  );
});
