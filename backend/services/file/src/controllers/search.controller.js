// Project-wide text search over the canonical MongoDB file store.
//
// Every request is scoped to one project owned by the authenticated user and
// runs with hard work limits: excluded directories, binary/sensitive files
// skipped, capped files and content sizes, capped matches and a wall-clock
// deadline so a large project or a pathological pattern cannot stall a worker.
import File from "../models/file.model.js";
import {
  getUserId,
  isValidObjectId,
} from "../../../../shared/src/http/controllerHelpers.js";
import {
  buildSearchMatcher,
  clampSearchLimit,
  clampSearchOffset,
  filterByExtensions,
  findLineMatches,
  isExcludedPath,
  isSensitivePath,
  isWithinDirectory,
  normalizeReplacement,
  normalizeSearchQuery,
  parseExtensionFilter,
  replaceAllMatches,
  replaceOneMatch,
} from "../utils/searchUtils.js";

const MAX_FILES_SCANNED = 2000;
const MAX_SEARCH_FILE_BYTES = 2 * 1024 * 1024;
const MAX_REPLACEMENTS = 1000;
const SEARCH_DEADLINE_MS = Number(process.env.NEXPULSE_SEARCH_DEADLINE_MS || 1500);

const pathMapFor = (nodes) => {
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

export const searchProjectFiles = async (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;
  const projectId = String(req.params.projectId || "");
  if (!isValidObjectId(projectId)) {
    return res.status(400).json({ message: "Invalid project id" });
  }
  const owned = await File.exists({ projectId, owner: userId, isDeleted: false });
  if (!owned) {
    return res.status(404).json({ message: "Project not found" });
  }

  const query = normalizeSearchQuery(req.query.q);
  if (!query) {
    return res
      .status(400)
      .json({ message: "A search query of 1-200 characters is required" });
  }
  const { matcher, error } = buildSearchMatcher({
    query,
    caseSensitive: req.query.caseSensitive === "true",
    wholeWord: req.query.wholeWord === "true",
    regex: req.query.regex === "true",
  });
  if (!matcher) return res.status(400).json({ message: error });

  const extensions = parseExtensionFilter(req.query.extensions);
  const directory =
    typeof req.query.directory === "string"
      ? req.query.directory.trim().replace(/^\/+|\/+$/g, "")
      : "";
  const limit = clampSearchLimit(req.query.limit);
  const offset = clampSearchOffset(req.query.offset);

  const nodes = await File.find({ projectId, owner: userId, isDeleted: false })
    .select("_id name parentId type content encoding language size")
    .limit(MAX_FILES_SCANNED + 1)
    .lean();
  const paths = pathMapFor(nodes);
  const deadline = Date.now() + SEARCH_DEADLINE_MS;

  const results = [];
  let truncated = nodes.length > MAX_FILES_SCANNED;
  let scannedFiles = 0;
  const wanted = offset + limit;

  for (const node of nodes) {
    if (node.type !== "file") continue;
    scannedFiles += 1;
    if (Date.now() > deadline) {
      truncated = true;
      break;
    }
    const relativePath = paths.get(String(node._id)) || node.name;
    if (isExcludedPath(relativePath)) continue;
    if (isSensitivePath(relativePath)) continue;
    if (!filterByExtensions(relativePath, extensions)) continue;
    if (!isWithinDirectory(relativePath, directory)) continue;
    if (node.encoding === "base64") continue;
    const content = String(node.content ?? "");
    if (!content || Buffer.byteLength(content, "utf8") > MAX_SEARCH_FILE_BYTES) {
      continue;
    }

    const remaining = Math.max(1, wanted - results.length);
    const lineMatches = findLineMatches(content, matcher, { maxMatches: remaining });
    for (const match of lineMatches) {
      results.push({
        fileId: String(node._id),
        path: relativePath,
        language: node.language || "plaintext",
        ...match,
      });
    }
    if (results.length >= wanted) {
      truncated = true;
      break;
    }
  }

  return res.json({
    results: results.slice(offset, offset + limit),
    total: results.length,
    truncated,
    scannedFiles,
    limit,
    offset,
  });
};

/**
 * Replaces matches in real project files. Every write is an optimistic
 * conditional update (`content` must still equal the scanned value), so a
 * concurrent edit can never be overwritten silently.
 */
export const replaceInProjectFiles = async (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return;
  const projectId = String(req.params.projectId || "");
  if (!isValidObjectId(projectId)) {
    return res.status(400).json({ message: "Invalid project id" });
  }
  const owned = await File.exists({ projectId, owner: userId, isDeleted: false });
  if (!owned) return res.status(404).json({ message: "Project not found" });

  const query = normalizeSearchQuery(req.body?.q);
  if (!query) {
    return res.status(400).json({ message: "A search query of 1-200 characters is required" });
  }
  const replacement = normalizeReplacement(req.body?.replacement);
  if (replacement === null) {
    return res.status(400).json({ message: "A replacement string is required" });
  }
  const regex = req.body?.regex === true;
  const { matcher, error } = buildSearchMatcher({
    query,
    caseSensitive: req.body?.caseSensitive === true,
    wholeWord: req.body?.wholeWord === true,
    regex,
  });
  if (!matcher) return res.status(400).json({ message: error });

  const mode = req.body?.mode === "one" ? "one" : "all";

  if (mode === "one") {
    const fileId = String(req.body?.fileId || "");
    const line = Number(req.body?.line);
    const column = Number(req.body?.column);
    if (!isValidObjectId(fileId)) {
      return res.status(400).json({ message: "Invalid file id" });
    }
    if (!Number.isInteger(line) || line < 1 || !Number.isInteger(column) || column < 1) {
      return res.status(400).json({ message: "A valid result line and column are required" });
    }
    const node = await File.findOne({ _id: fileId, projectId, owner: userId, isDeleted: false })
      .select("_id content encoding")
      .lean();
    if (!node) return res.status(404).json({ message: "File not found" });
    if (node.encoding === "base64") {
      return res.status(400).json({ message: "Binary files cannot be replaced" });
    }
    const outcome = replaceOneMatch(
      node.content,
      matcher,
      { line, column, matchText: req.body?.matchText },
      replacement,
    );
    if (!outcome.replaced) {
      return res.status(409).json({
        message: "The file changed since this result was produced. Run the search again.",
      });
    }
    const update = await File.updateOne(
      { _id: fileId, owner: userId, projectId, content: node.content },
      {
        $set: {
          content: outcome.content,
          size: Buffer.byteLength(outcome.content, "utf8"),
        },
      },
    );
    if (!update.modifiedCount) {
      return res.status(409).json({
        message: "The file changed since this result was produced. Run the search again.",
      });
    }
    return res.json({ replaced: 1, files: [{ fileId, replacements: 1 }] });
  }

  const extensions = parseExtensionFilter(req.body?.extensions);
  const directory =
    typeof req.body?.directory === "string"
      ? req.body.directory.trim().replace(/^\/+|\/+$/g, "")
      : "";
  const nodes = await File.find({ projectId, owner: userId, isDeleted: false })
    .select("_id name parentId type content encoding")
    .limit(MAX_FILES_SCANNED)
    .lean();
  const paths = pathMapFor(nodes);
  const deadline = Date.now() + SEARCH_DEADLINE_MS;
  const changed = [];
  let replaced = 0;
  let truncated = false;

  for (const node of nodes) {
    if (node.type !== "file") continue;
    if (replaced >= MAX_REPLACEMENTS) {
      truncated = true;
      break;
    }
    if (Date.now() > deadline) {
      truncated = true;
      break;
    }
    const relativePath = paths.get(String(node._id)) || node.name;
    if (isExcludedPath(relativePath)) continue;
    if (isSensitivePath(relativePath)) continue;
    if (!filterByExtensions(relativePath, extensions)) continue;
    if (!isWithinDirectory(relativePath, directory)) continue;
    if (node.encoding === "base64") continue;
    const content = String(node.content ?? "");
    if (!content) continue;

    const outcome = replaceAllMatches(content, matcher, replacement, { allowGroups: regex });
    if (outcome.count === 0) continue;
    const update = await File.updateOne(
      { _id: node._id, owner: userId, projectId, content: node.content },
      {
        $set: {
          content: outcome.content,
          size: Buffer.byteLength(outcome.content, "utf8"),
        },
      },
    );
    if (!update.modifiedCount) continue;
    replaced += outcome.count;
    changed.push({ fileId: String(node._id), path: relativePath, replacements: outcome.count });
  }

  return res.json({ replaced, files: changed, truncated });
};
