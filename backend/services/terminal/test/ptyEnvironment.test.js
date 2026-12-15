import assert from "node:assert/strict"
import test from "node:test"
import { createPtyEnvironment } from "../src/ptyEnvironment.js"

test("PTY environment contains only the platform allowlist and terminal defaults", () => {
  const environment = createPtyEnvironment(
    {
      PATH: "C:\\Windows\\System32",
      SystemRoot: "C:\\Windows",
      HOME: "C:\\Users\\terminal",
      INTERNAL_SECRET: "must-not-reach-shell",
      MONGODB_URI: "mongodb://private",
      FORCE_COLOR: "0",
      TERM: "unknown",
    },
    "win32",
  )

  assert.equal(environment.PATH, "C:\\Windows\\System32")
  assert.equal(environment.SystemRoot, "C:\\Windows")
  assert.equal(environment.INTERNAL_SECRET, undefined)
  assert.equal(environment.MONGODB_URI, undefined)
  assert.equal(environment.FORCE_COLOR, "1")
  assert.equal(environment.TERM, "xterm-256color")
})

test("POSIX PTY environment keeps common shell variables but excludes service secrets", () => {
  const environment = createPtyEnvironment(
    {
      PATH: "/usr/bin",
      HOME: "/home/nexpulse",
      USER: "nexpulse",
      INTERNAL_SECRET: "must-not-reach-shell",
    },
    "linux",
  )

  assert.equal(environment.PATH, "/usr/bin")
  assert.equal(environment.HOME, "/home/nexpulse")
  assert.equal(environment.USER, "nexpulse")
  assert.equal(environment.INTERNAL_SECRET, undefined)
})
