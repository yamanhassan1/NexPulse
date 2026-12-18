// Pure helpers for project-wide search. No database or process imports so the
// matching, filtering and preview logic runs under the Node test runner.

export const MAX_QUERY_LENGTH = 200;
export const MAX_REGEX_LENGTH = 120;
export const MAX_PREVIEW_LENGTH = 300;
export const DEFAULT_SEARCH_LIMIT = 50;
export const MAX_SEARCH_LIMIT = 200;

export const DEFAULT_EXCLUDED_DIRECTORIES = [
  "node_modules",
  ".git",
  ".hg",
  ".svn",
  "dist",
  "build",
  "out",
  ".output",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".parcel-cache",
  ".cache",
  ".expo",
  ".gradle",
  ".idea",
  "coverage",
  "vendor",
  "target",
  "__pycache__",
  ".venv",
  "venv",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
];

const SENSITIVE_PATH =
  /(^|\/)(\.env(\..*)?|serviceAccountKey\.json|google-services\.json|GoogleService-Info\.plist|credentials[^/]*\.json|.*\.(pem|key|p12|pfx|jks|keystore))$/i;

export const normalizeSearchQuery = (value) => {
  if (typeof value !== "string") return null;
  const query = value.trim();
  if (!query || query.length > MAX_QUERY_LENGTH) return null;
  return query;
};

export const isExcludedPath = (relativePath, extraExclusions = []) => {
  const segments = String(relativePath || "")
    .toLowerCase()
    .split("/");
  const excluded = new Set(
    [...DEFAULT_EXCLUDED_DIRECTORIES, ...extraExclusions].map((item) =>
      String(item).toLowerCase().replace(/^\/+|\/+$/g, ""),
    ),
  );
  return segments.some((segment) => excluded.has(segment));
};

export const isSensitivePath = (relativePath) =>
  SENSITIVE_PATH.test(String(relativePath || "").replace(/\\/g, "/"));

export const parseExtensionFilter = (value) => {
  if (typeof value !== "string" || !value.trim()) return null;
  const extensions = value
    .split(",")
    .map((item) => item.trim().toLowerCase().replace(/^\./, ""))
    .filter(Boolean);
  if (extensions.length === 0 || extensions.length > 20) return null;
  return new Set(extensions);
};

export const filterByExtensions = (relativePath, extensions) => {
  if (!extensions) return true;
  const name = String(relativePath || "").split("/").pop() || "";
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return false;
  return extensions.has(name.slice(dot + 1).toLowerCase());
};

export const isWithinDirectory = (relativePath, directory) => {
  const dir = String(directory || "").replace(/^\/+|\/+$/g, "");
  if (!dir) return true;
  const path = String(relativePath || "");
  return path === dir || path.startsWith(`${dir}/`);
};

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Heuristic ReDoS guard (defence in depth; the controller also applies a
 * deadline and work caps): rejects stacked or nested quantifiers.
 */
export const looksLikeUnsafeRegex = (pattern) => {
  const value = String(pattern || "");
  if (value.length > MAX_REGEX_LENGTH) return true;
  if (/\([^()]*[+*][^()]*\)\s*[+*{]/.test(value)) return true;
  if (/([+*]|\{\d+,?\d*\})\s*([+*]|\{\d+,?\d*\})/.test(value)) return true;
  return false;
};

export const buildSearchMatcher = ({
  query,
  caseSensitive = false,
  wholeWord = false,
  regex = false,
}) => {
  const normalized = normalizeSearchQuery(query);
  if (!normalized) return { matcher: null, error: "A search query is required" };
  if (regex && looksLikeUnsafeRegex(normalized)) {
    return { matcher: null, error: "Regular expression is too complex or unsafe" };
  }
  let source = regex ? normalized : escapeRegExp(normalized);
  if (wholeWord) source = `\\b(?:${source})\\b`;
  const flags = caseSensitive ? "" : "i";
  try {
    return { matcher: new RegExp(source, flags), error: null };
  } catch {
    return { matcher: null, error: "Invalid regular expression" };
  }
};

/** Finds every match per line with 1-based line/column positions. */
export const findLineMatches = (content, matcher, { maxMatches = 100 } = {}) => {
  const matches = [];
  if (!matcher || maxMatches <= 0) return matches;
  const lines = String(content ?? "").split("\n");
  const flags = matcher.flags.includes("g") ? matcher.flags : `${matcher.flags}g`;
  for (let index = 0; index < lines.length && matches.length < maxMatches; index += 1) {
    const line = lines[index];
    const lineMatcher = new RegExp(matcher.source, flags);
    let match;
    while ((match = lineMatcher.exec(line)) !== null) {
      if (match[0].length === 0) {
        lineMatcher.lastIndex += 1;
        continue;
      }
      matches.push({
        line: index + 1,
        column: match.index + 1,
        text: line.trim().slice(0, MAX_PREVIEW_LENGTH),
        match: match[0].slice(0, MAX_QUERY_LENGTH),
      });
      if (matches.length >= maxMatches) break;
    }
  }
  return matches;
};

export const clampSearchLimit = (value) => {
  const limit = Number(value);
  if (!Number.isFinite(limit)) return DEFAULT_SEARCH_LIMIT;
  return Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.floor(limit)));
};

export const clampSearchOffset = (value) => {
  const offset = Number(value);
  if (!Number.isFinite(offset) || offset < 0) return 0;
  return Math.min(10000, Math.floor(offset));
};

export const MAX_REPLACEMENT_LENGTH = 1000;

export const normalizeReplacement = (value) => {
  if (typeof value !== "string") return null;
  if (value.length > MAX_REPLACEMENT_LENGTH) return null;
  return value;
};

/** Builds the path (relative to the project root) for every stored node. */
export const buildPathMap = (nodes) => {
  const byId = new Map(nodes.map((node) => [String(node._id), node]));
  const byPath = new Map();
  const pathOf = (node) => {
    const segments = [node.name];
    let current = node;
    let guard = 0;
    while (current.parentId && guard < 1000) {
      const parent = byId.get(String(current.parentId));
      if (!parent) break;
      if (parent.parentId) segments.unshift(parent.name);
      current = parent;
      guard += 1;
    }
    return segments.join("/");
  };
  for (const node of nodes) byPath.set(String(node._id), pathOf(node));
  return byPath;
};

const globalMatcher = (matcher) =>
  new RegExp(matcher.source, matcher.flags.includes("g") ? matcher.flags : `${matcher.flags}g`);

/**
 * Replaces every match in one file. Literal replacements never interpret `$`
 * patterns; regex mode keeps `$1`/`$&` group references.
 */
export const replaceAllMatches = (
  content,
  matcher,
  replacement,
  { allowGroups = false } = {},
) => {
  const source = String(content ?? "");
  const global = globalMatcher(matcher);
  let count = 0;
  const counted = source.replace(global, () => {
    count += 1;
    return "";
  });
  void counted;
  const next = allowGroups
    ? source.replace(globalMatcher(matcher), replacement)
    : source.replace(globalMatcher(matcher), () => replacement);
  return { content: next, count };
};

/** Replaces exactly the match at a 1-based line/column from a search result. */
export const replaceOneMatch = (
  content,
  matcher,
  { line, column, matchText },
  replacement,
) => {
  const source = String(content ?? "");
  const lines = source.split("\n");
  const index = Number(line) - 1;
  if (!Number.isInteger(index) || index < 0 || index >= lines.length) {
    return { content: source, replaced: false };
  }
  const lineText = lines[index];
  const lineMatcher = globalMatcher(matcher);
  let match;
  while ((match = lineMatcher.exec(lineText)) !== null) {
    if (match[0].length === 0) {
      lineMatcher.lastIndex += 1;
      continue;
    }
    const atColumn = match.index + 1 === Number(column);
    const sameText = !matchText || match[0] === matchText;
    if (atColumn && sameText) {
      lines[index] =
        lineText.slice(0, match.index) + replacement + lineText.slice(match.index + match[0].length);
      return { content: lines.join("\n"), replaced: true };
    }
  }
  return { content: source, replaced: false };
};
