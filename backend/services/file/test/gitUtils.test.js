import assert from "node:assert/strict";
import test from "node:test";
import {
  combineConflictSides,
  isPrivateAddress,
  isPrivateHost,
  isPlausibleBranchName,
  normalizeRepoPath,
  normalizeRepoPaths,
  parseBranches,
  parseCommitLog,
  parsePorcelainStatus,
  resolvePublicHost,
  truncateDiff,
  validateRemoteUrlInput,
} from "../src/utils/gitUtils.js";

test("normalizeRepoPath accepts safe relative paths and rejects escapes", () => {
  assert.equal(normalizeRepoPath("src/index.js"), "src/index.js");
  assert.equal(normalizeRepoPath("src\\components\\App.tsx"), "src/components/App.tsx");
  assert.equal(normalizeRepoPath("../secret"), null);
  assert.equal(normalizeRepoPath("/etc/passwd"), null);
  assert.equal(normalizeRepoPath("C:/Windows/system32"), null);
  assert.equal(normalizeRepoPath("--upload-pack=calc.exe"), null);
  assert.equal(normalizeRepoPath(":(glob)**/*.js"), null);
  assert.equal(normalizeRepoPath("a/./b"), null);
  assert.equal(normalizeRepoPath("a//b"), null);
  assert.equal(normalizeRepoPath("a\0b"), null);
  assert.equal(normalizeRepoPath(""), null);
  assert.equal(normalizeRepoPath(42), null);
});

test("normalizeRepoPaths deduplicates and enforces limits", () => {
  assert.deepEqual(normalizeRepoPaths(["a.js", "a.js", "b/c.js"]), ["a.js", "b/c.js"]);
  assert.equal(normalizeRepoPaths([]), null);
  assert.equal(normalizeRepoPaths(["../x"]), null);
  assert.equal(normalizeRepoPaths("a.js"), null);
  assert.equal(normalizeRepoPaths(["a", "b"], { max: 1 }), null);
});

test("branch names are validated before reaching Git", () => {
  assert.equal(isPlausibleBranchName("feature/mobile-editor"), true);
  assert.equal(isPlausibleBranchName("main"), true);
  assert.equal(isPlausibleBranchName("-force"), false);
  assert.equal(isPlausibleBranchName("bad name"), false);
  assert.equal(isPlausibleBranchName("a..b"), false);
  assert.equal(isPlausibleBranchName("branch.lock"), false);
  assert.equal(isPlausibleBranchName("feat@{1}"), false);
  assert.equal(isPlausibleBranchName(""), false);
});

test("porcelain status is grouped into staged, unstaged, untracked and conflicts", () => {
  const raw = [
    "## feature/x...origin/feature/x [ahead 2, behind 1]",
    "M  staged.js",
    " M modified.js",
    "A  added.js",
    " D deleted.js",
    "?? untracked/file.ts",
    "UU conflict.js",
    "R  new-name.js",
    "old-name.js",
    "",
  ].join("\0");
  const status = parsePorcelainStatus(raw);
  assert.equal(status.branch, "feature/x");
  assert.equal(status.ahead, 2);
  assert.equal(status.behind, 1);
  assert.deepEqual(status.staged.map((item) => item.path), ["staged.js", "added.js", "new-name.js"]);
  assert.deepEqual(status.unstaged.map((item) => item.path), ["modified.js", "deleted.js"]);
  assert.deepEqual(status.untracked.map((item) => item.path), ["untracked/file.ts"]);
  assert.deepEqual(status.conflicted.map((item) => item.path), ["conflict.js"]);
  assert.equal(status.clean, false);
});

test("an empty status is clean and a fresh repository reports no branch", () => {
  const status = parsePorcelainStatus("## No commits yet on main\0");
  assert.equal(status.branch, "main");
  assert.equal(status.clean, true);
});

test("commit history and branches are parsed defensively", () => {
  const hash = "a".repeat(40);
  const log = parseCommitLog(`${hash}\x1fAda\x1f1700000000\x1fInitial commit\nnot-a-hash\x1fX\x1f0\x1fbad\n`);
  assert.equal(log.length, 1);
  assert.equal(log[0].shortHash, "aaaaaaa");
  assert.equal(log[0].subject, "Initial commit");

  assert.deepEqual(parseBranches("main\t*\nfeature\t\n"), [
    { name: "main", current: true },
    { name: "feature", current: false },
  ]);
});

test("large diffs are truncated", () => {
  const small = truncateDiff("+ one line", 100);
  assert.equal(small.truncated, false);
  const big = truncateDiff("x".repeat(50), 10);
  assert.equal(big.truncated, true);
  assert.equal(big.text.length, 10);
});

test("private, loopback and internal hosts are rejected for remote URLs", () => {
  for (const host of [
    "localhost",
    "127.0.0.1",
    "10.1.2.3",
    "192.168.1.5",
    "172.16.0.1",
    "172.31.255.1",
    "169.254.1.1",
    "::1",
    "fe80::1",
    "fd00::1",
    "git.internal",
    "server.local",
  ]) {
    assert.equal(isPrivateHost(host), true, host);
  }
  for (const host of ["github.com", "gitlab.com", "api.nexpulse.dev", "8.8.8.8", "172.32.0.1"]) {
    assert.equal(isPrivateHost(host), false, host);
  }
});

test("both-sides conflict resolution keeps both versions", () => {
  const raw = "top\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> feature\nbottom";
  const result = combineConflictSides(raw);
  assert.equal(result.blocks, 1);
  assert.equal(result.content, "top\nours\ntheirs\nbottom");

  const unbalanced = "x\n<<<<<<< HEAD\nours\n";
  assert.equal(combineConflictSides(unbalanced), unbalanced);
});

test("diff3-style base sections are ignored when keeping both", () => {
  const raw = [
    "before",
    "<<<<<<< HEAD",
    "ours line",
    "||||||| base",
    "base line",
    "=======",
    "theirs line",
    ">>>>>>> feature",
    "after",
  ].join("\n");
  const result = combineConflictSides(raw);
  assert.equal(result.blocks, 1);
  assert.equal(result.content, "before\nours line\ntheirs line\nafter");
});

test("IPv4, IPv6 and mapped addresses are classified", () => {
  for (const address of [
    "127.0.0.1",
    "10.0.0.1",
    "192.168.0.10",
    "172.20.1.1",
    "169.254.1.1",
    "0.0.0.0",
    "100.64.0.1",
    "::1",
    "::",
    "fe80::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
  ]) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  for (const address of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2001:4860:4860::8888", "github.com"]) {
    assert.equal(isPrivateAddress(address), false, address);
  }
});

test("DNS is re-checked at connection time, including rebinding", async () => {
  const publicLookup = async () => [{ address: "140.82.112.3" }];
  const privateLookup = async () => [{ address: "127.0.0.1" }];
  const mixedLookup = async () => [{ address: "140.82.112.3" }, { address: "10.0.0.5" }];
  const failingLookup = async () => {
    throw new Error("ENOTFOUND");
  };

  assert.equal(await resolvePublicHost("github.com", publicLookup), true);
  assert.equal(await resolvePublicHost("github.com", privateLookup), false);
  assert.equal(await resolvePublicHost("github.com", mixedLookup), false);
  assert.equal(await resolvePublicHost("github.com", failingLookup), false);
  assert.equal(await resolvePublicHost("127.0.0.1", publicLookup), false);

  // DNS rebinding: the first check passes, the second (connection-time) fails.
  let calls = 0;
  const changingLookup = async () => {
    calls += 1;
    return calls === 1 ? [{ address: "140.82.112.3" }] : [{ address: "10.1.2.3" }];
  };
  assert.equal(await resolvePublicHost("git.example.com", changingLookup), true);
  assert.equal(await resolvePublicHost("git.example.com", changingLookup), false);
});

test("remote URLs reject credentials, private hosts and malformed values", () => {
  const options = { isProduction: false, devRemoteRoot: "C:/temp/nexpulse-remotes" };

  assert.equal(
    validateRemoteUrlInput("https://github.com/nexpulse/repo.git", options),
    "https://github.com/nexpulse/repo.git",
  );
  assert.equal(validateRemoteUrlInput("https://user:pass@github.com/x/y.git", options), null);
  assert.equal(validateRemoteUrlInput("https://127.0.0.1/x.git", options), null);
  assert.equal(validateRemoteUrlInput("https://localhost/x.git", options), null);
  assert.equal(validateRemoteUrlInput("https://192.168.1.10/x.git", options), null);
  assert.equal(validateRemoteUrlInput("https://[::1]/x.git", options), null);
  assert.equal(validateRemoteUrlInput("https://[fd00::1]/x.git", options), null);
  assert.equal(validateRemoteUrlInput("http://github.com/x.git", options), null);
  assert.equal(validateRemoteUrlInput("not a url", options), null);
  assert.equal(validateRemoteUrlInput("", options), null);
  assert.equal(validateRemoteUrlInput("https://github.com/x.git", { ...options, isProduction: true }), "https://github.com/x.git");
});

test("local remotes are development-only and stay inside the remote root", () => {
  const root = "C:\\temp\\nexpulse-remotes";
  const options = { isProduction: false, devRemoteRoot: root };
  assert.equal(
    validateRemoteUrlInput("C:\\temp\\nexpulse-remotes\\repo.git", options),
    "file://C:/temp/nexpulse-remotes/repo.git",
  );
  assert.equal(validateRemoteUrlInput("C:\\Windows\\system32", options), null);
  assert.equal(
    validateRemoteUrlInput("C:\\temp\\nexpulse-remotes\\repo.git", { ...options, isProduction: true }),
    null,
  );
});
