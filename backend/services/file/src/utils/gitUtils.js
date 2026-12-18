// Pure helpers for the project Git layer. Kept free of database and process
// imports so they can be unit-tested with the Node test runner.
import path from "node:path";

const MAX_RELATIVE_PATH = 512;

/**
 * Validates a client-supplied repository-relative path.
 * Rejects absolute paths, drive letters, traversal, NUL bytes and Git
 * pathspec magic so a path can never address anything outside the work tree.
 */
export const normalizeRepoPath = (value) => {
  if (typeof value !== "string") return null;
  const raw = value.trim().replace(/\\/g, "/");
  if (!raw || raw.length > MAX_RELATIVE_PATH) return null;
  if (raw.startsWith("/") || /^[a-z]:/i.test(raw)) return null;
  if (raw.startsWith("-") || raw.startsWith(":")) return null;
  const parts = raw.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || part.includes("\0"))) {
    return null;
  }
  return parts.join("/");
};

export const normalizeRepoPaths = (value, { max = 1000 } = {}) => {
  if (!Array.isArray(value) || value.length === 0 || value.length > max) return null;
  const seen = new Set();
  const out = [];
  for (const item of value) {
    const normalized = normalizeRepoPath(item);
    if (!normalized) return null;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
};

// Conservative subset of git-check-ref-format rules; the controller also runs
// `git check-ref-format --branch` before touching the repository.
export const isPlausibleBranchName = (value) => {
  if (typeof value !== "string") return false;
  const name = value.trim();
  if (!name || name.length > 200) return false;
  if (/[\s~^:?*\[\\\x00-\x1f\x7f]/.test(name)) return false;
  if (name.startsWith("-") || name.startsWith("/") || name.endsWith("/")) return false;
  if (name.endsWith(".") || name.includes("..") || name.includes("@{") || name === "@") return false;
  if (name.split("/").some((part) => !part || part.startsWith(".") || part.endsWith(".lock"))) {
    return false;
  }
  return true;
};

const STATUS_LABELS = {
  M: "modified",
  A: "added",
  D: "deleted",
  R: "renamed",
  C: "copied",
  U: "conflicted",
  "?": "untracked",
};

const labelFor = (code) => STATUS_LABELS[code] || "modified";

/**
 * Parses `git status --porcelain=v1 -z --untracked-files=all --branch`.
 * Returns grouped, path-safe entries (no raw Git output reaches clients).
 */
export const parsePorcelainStatus = (raw = "") => {
  const result = {
    branch: "",
    ahead: 0,
    behind: 0,
    clean: true,
    staged: [],
    unstaged: [],
    untracked: [],
    conflicted: [],
  };
  const tokens = String(raw).split("\0");
  for (let index = 0; index < tokens.length; index += 1) {
    const entry = tokens[index];
    if (!entry) continue;

    if (entry.startsWith("## ")) {
      const header = entry.slice(3);
      const branchMatch = /^(?:No commits yet on )?(.+?)(?:\.\.\.|$)/.exec(header);
      result.branch = (branchMatch?.[1] || header).trim();
      const ahead = /ahead (\d+)/.exec(header);
      const behind = /behind (\d+)/.exec(header);
      result.ahead = ahead ? Number(ahead[1]) : 0;
      result.behind = behind ? Number(behind[1]) : 0;
      continue;
    }

    const x = entry[0];
    const y = entry[1];
    let filePath = entry.slice(3);
    // Renames/copies carry the original path in the next NUL token.
    if (x === "R" || x === "C" || y === "R" || y === "C") {
      index += 1;
    }
    const safePath = normalizeRepoPath(filePath);
    if (!safePath) continue;

    if (x === "?" && y === "?") {
      result.untracked.push({ path: safePath, status: "untracked" });
    } else if (x === "!" && y === "!") {
      continue;
    } else {
      if (x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D")) {
        result.conflicted.push({ path: safePath, status: "conflicted" });
      } else {
        if (x !== " " && x !== "?") {
          result.staged.push({ path: safePath, status: labelFor(x), code: x });
        }
        if (y !== " " && y !== "?") {
          result.unstaged.push({ path: safePath, status: labelFor(y), code: y });
        }
      }
    }
  }

  result.clean =
    result.staged.length === 0 &&
    result.unstaged.length === 0 &&
    result.untracked.length === 0 &&
    result.conflicted.length === 0;
  return result;
};

/** Parses `git log --pretty=format:%H%x1f%an%x1f%at%x1f%s` output. */
export const parseCommitLog = (raw = "", { max = 50 } = {}) => {
  const commits = [];
  for (const line of String(raw).split("\n")) {
    if (!line.trim() || commits.length >= max) continue;
    const [hash, author, timestamp, ...subject] = line.split("\x1f");
    if (!/^[0-9a-f]{40}$/i.test(hash || "")) continue;
    commits.push({
      hash,
      shortHash: hash.slice(0, 7),
      author: author || "",
      timestamp: Number(timestamp) || 0,
      subject: subject.join("\x1f"),
    });
  }
  return commits;
};

/** Parses `git branch --format=%(refname:short)%09%(HEAD)`. */
export const parseBranches = (raw = "") => {
  const branches = [];
  for (const line of String(raw).split("\n")) {
    const [name, head] = line.split("\t");
    if (!name) continue;
    branches.push({ name, current: head === "*" });
  }
  return branches;
};

/** Caps a diff payload so a huge file cannot exhaust the mobile bridge. */
export const truncateDiff = (text, maxChars = 400000) => {
  const value = String(text ?? "");
  if (value.length <= maxChars) return { text: value, truncated: false };
  return { text: value.slice(0, maxChars), truncated: true };
};

/**
 * Blocks loopback, link-local, private and internal addresses (SSRF defence).
 * Handles IPv4, IPv6 and IPv4-mapped IPv6 literals.
 */
export const isPrivateAddress = (address) => {
  const value = String(address || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!value) return true;

  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(value);
  const ipv4 = mapped ? mapped[1] : value;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ipv4)) {
    const [a, b] = ipv4.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
    return false;
  }

  if (value === "::" || value === "::1") return true;
  if (value.startsWith("fe80:")) return true; // link-local
  if (/^f[cd][0-9a-f]{2}:/.test(value)) return true; // unique local
  if (value.startsWith("ff")) return true; // multicast
  return false;
};

export const isPrivateHost = (hostname) => {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return true;
  return isPrivateAddress(host);
};

/**
 * Resolves a remote hostname and rejects it when any address is private.
 * The injected `lookup` keeps this testable and lets callers re-check at
 * connection time (DNS can change after a remote was saved).
 */
export const resolvePublicHost = async (hostname, lookup) => {
  const host = String(hostname || "");
  if (!host || isPrivateHost(host)) return false;
  let records;
  try {
    records = await lookup(host);
  } catch {
    return false;
  }
  if (!Array.isArray(records) || records.length === 0) return false;
  return records.every((record) =>
    !isPrivateAddress(typeof record === "string" ? record : record?.address),
  );
};

/**
 * Validates a remote URL. HTTPS only in production (and always without
 * embedded credentials or private hosts); local bare repositories are only
 * accepted in development and only under `devRemoteRoot`.
 */
export const validateRemoteUrlInput = (
  value,
  { isProduction = false, devRemoteRoot = "" } = {},
) => {
  const raw = String(value || "").trim();
  if (!raw || raw.length > 500 || /\s/.test(raw)) return null;
  if (/^https:\/\//i.test(raw)) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      return null;
    }
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null; // never store credentials
    if (isPrivateHost(parsed.hostname)) return null;
    return raw;
  }
  if (isProduction) return null;
  const withoutScheme = raw.replace(/^file:\/\//i, "");
  const resolved = path.resolve(withoutScheme.replace(/^\//, ""));
  const root = path.resolve(devRemoteRoot || "");
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return `file://${resolved.replace(/\\/g, "/")}`;
};

/**
 * Resolves conflict markers by keeping both sides (ours followed by theirs)
 * for the "accept both" strategy. Non-conflicted text is preserved verbatim.
 */
export const combineConflictSides = (content) => {
  const lines = String(content ?? "").split("\n");
  const output = [];
  let state = "normal";
  let ours = [];
  let theirs = [];
  let blocks = 0;
  for (const line of lines) {
    if (/^<{7}/.test(line)) {
      state = "ours";
      ours = [];
      theirs = [];
      continue;
    }
    if (/^\|{7}/.test(line) && state === "ours") {
      // diff3-style base section: informational only.
      state = "base";
      continue;
    }
    if (/^={7}/.test(line) && (state === "ours" || state === "base")) {
      state = "theirs";
      continue;
    }
    if (/^>{7}/.test(line) && state === "theirs") {
      output.push(...ours, ...theirs);
      blocks += 1;
      state = "normal";
      continue;
    }
    if (state === "ours") ours.push(line);
    else if (state === "theirs") theirs.push(line);
    else if (state === "normal") output.push(line);
  }
  // Unbalanced markers: return the original content rather than corrupting it.
  if (state !== "normal") return String(content ?? "");
  return { content: output.join("\n"), blocks };
};
