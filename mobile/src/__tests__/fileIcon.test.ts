/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import { fileIconForName } from "../utils/fileIcon.ts";

test("file icon language mirrors the web explorer", () => {
  assert.equal(fileIconForName("App.tsx"), "fileCode");
  assert.equal(fileIconForName("server.py"), "fileCode");
  assert.equal(fileIconForName("package.json"), "braces");
  assert.equal(fileIconForName("README.md"), "fileText");
  assert.equal(fileIconForName("styles.css"), "palette");
  assert.equal(fileIconForName("data.csv"), "fileSpreadsheet");
  assert.equal(fileIconForName("logo.png"), "fileImage");
  assert.equal(fileIconForName("bundle.zip"), "fileArchive");
  assert.equal(fileIconForName("run.sh"), "fileTerminal");
  assert.equal(fileIconForName("db.sqlite"), "database");
  assert.equal(fileIconForName("Dockerfile"), "fileCog");
  assert.equal(fileIconForName(".env"), "lock");
  assert.equal(fileIconForName("unknown.bin"), "fileText");
  assert.equal(fileIconForName(""), "fileText");
});
