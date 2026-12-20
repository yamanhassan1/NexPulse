import { tool } from "@langchain/core/tools";
import {
  getFile,
  getTree,
} from "../utils/fetchFileAPIs.js";
import { sanitizeEditorContext } from "../utils/editorContext.js";
import AiProposal from "../models/aiProposal.model.js";
import { buildFileDiff } from "../utils/fileDiff.js";
import { canonicalRevision } from "../utils/editorContext.js";
import { z } from "zod";

const MAX_TREE_NODES = 2000;

const compactTree = (
  items = [],
  parentPath = "",
  budget = { remaining: MAX_TREE_NODES, truncated: false },
) => {
  const result = [];
  for (const item of items) {
    if (budget.remaining === 0) {
      budget.truncated = true;
      break;
    }
    budget.remaining -= 1;
    const path = parentPath ? `${parentPath}/${item.name}` : item.name;
    result.push({
      _id: item._id,
      name: item.name,
      path,
      parentId: item.parentId,
      type: item.type,
      extension: item.extension,
      language: item.language,
      children: compactTree(item.children || [], path, budget),
    });
  }
  return result;
};

const normalisePath = (value) =>
  typeof value === "string"
    ? value.trim().replace(/\\/g, "/").split("/").filter(Boolean).join("/")
    : "";

const safeName = (value) => {
  if (typeof value !== "string") throw new Error("Every proposal item needs a name.");
  const name = value.trim();
  if (
    !name ||
    name.length > 255 ||
    name === "." ||
    name === ".." ||
    /[\\/\x00-\x1f\x7f]/.test(name)
  ) {
    throw new Error("A proposed file or folder name is invalid.");
  }
  return name;
};

const proposalToolResult = (proposal) =>
  JSON.stringify({
    success: true,
    operation: "proposal_created",
    proposal: {
      id: String(proposal._id),
      summary: proposal.summary,
      status: proposal.status,
      expiresAt: proposal.expiresAt,
      editorContextPath: proposal.editorContextPath,
      editorContextFileId: proposal.editorContextFileId
        ? String(proposal.editorContextFileId)
        : "",
      editorContextRevision: proposal.editorContextRevision,
      changes: proposal.changes.map(({ operation, fileId, path, previousPath, diff }) => ({
        operation,
        fileId: fileId ? String(fileId) : "",
        path,
        previousPath,
        diff,
      })),
    },
  });

export const fileTool = ({
  projectId,
  userId,
  conversationId = null,
  turnId = "",
  requestId = "",
  mode = "ask",
  editorContext = null,
  intent = "project",
}) => {
  if (!["ask", "build", "agent"].includes(mode)) {
    throw new Error("Unsupported AI mode.");
  }
  const canPropose = mode === "build" || mode === "agent";
  let projectTreePromise;
  const loadProjectTree = (signal) => {
    if (!projectTreePromise) {
      projectTreePromise = getTree({ userId, projectId, signal });
    }
    return projectTreePromise;
  };

  const findFilePath = async (fileId, fallback, signal) => {
    const tree = await loadProjectTree(signal);
    const visit = (nodes, parentPath = []) => {
      for (const node of nodes || []) {
        const path = [...parentPath, node.name];
        if (String(node._id) === String(fileId)) return path;
        const childPath = visit(node.children, path);
        if (childPath) return childPath;
      }
      return null;
    };
    return visit(tree)?.join("/") || fallback;
  };

  const indexTree = (tree) => {
    const nodesById = new Map();
    const nodesByPath = new Map();
    const visit = (nodes, parentPath = "") => {
      for (const node of nodes || []) {
        const path = parentPath ? `${parentPath}/${node.name}` : node.name;
        const entry = { ...node, path };
        nodesById.set(String(node._id), entry);
        nodesByPath.set(path.toLowerCase(), entry);
        visit(node.children, path);
      }
    };
    visit(tree);
    return { nodesById, nodesByPath };
  };

  let treeServed = false;
  const getTreeTool = tool(
    async (_input, _runManager, config) => {
      console.log("ai tool-get_tree called");
      if (treeServed) {
        console.info(JSON.stringify({ event: "ai_tool_duplicate", requestId, projectId, intent, tool: "get_tree" }));
        return JSON.stringify({
          success: true,
          note: "The project tree was already returned in this turn. Reuse it instead of calling get_tree again.",
        });
      }
      treeServed = true;
      const result = await loadProjectTree(config?.signal);
      const budget = { remaining: MAX_TREE_NODES, truncated: false };
      const tree = compactTree(result, "", budget);
      return JSON.stringify({
        success: true,
        tree,
        truncated: budget.truncated,
      });
    },
    {
      name: "get_tree",
      description: `Get the project file and folder tree. Large trees are capped and include a truncated flag.

            IMPORTANT: 

            1. Use this when the project structure is unknown.
            2. Do not repeatedly call get-tree.
            3. If truncated is true, treat the list as incomplete.
            4. type="folder" means a folder.
            5. type="file" means a file.
            6. Folder IDs are used as parentId.
            7. NEVER call get_file with a folder ID.
            8. Do not use terminal commands to inspect the project.
            9. Use the exact IDs returned by this tool.

            The tree contains:
            _id
            parentId
            name
            type
            language
            extension
            children
      `,
      schema: z.object({}),
    },
  );

  const readFiles = new Map();
  const getFileTool = tool(
    async ({ fileId, path }, _runManager, config) => {
      const tree = await loadProjectTree(config?.signal);
      const { nodesById, nodesByPath } = indexTree(tree);
      const normalizedPath = normalisePath(path);
      const pathEntry = normalizedPath
        ? nodesByPath.get(normalizedPath.toLowerCase())
        : null;
      const idEntry = fileId ? nodesById.get(String(fileId)) : null;
      const resolvedEntry = pathEntry?.type === "file" ? pathEntry : idEntry;
      if (!resolvedEntry) {
        console.info(JSON.stringify({
          event: "ai_file_read",
          requestId,
          projectId,
          requestedFileId: String(fileId || "").slice(0, 64),
          requestedPath: normalizedPath.slice(0, 512),
          result: "not_found_in_project_tree",
        }));
        return JSON.stringify({
          success: false,
          code: "FILE_NOT_FOUND",
          error: "File not found in this project. Use a file ID or path from get_tree.",
        });
      }
      if (resolvedEntry.type !== "file") {
        return JSON.stringify({
          success: false,
          error: "The provided ID corresponds to a folder, not a file.",
          instructions: "Do not call get_file for folders. Use the folder ID as parentId.",
        });
      }

      const resolvedFileId = String(resolvedEntry._id);
      const alreadyRead = readFiles.get(resolvedFileId);
      if (alreadyRead) {
        console.info(JSON.stringify({
          event: "ai_tool_duplicate",
          requestId,
          projectId,
          intent,
          tool: "get_file",
          resolvedFileId,
          resolvedPath: alreadyRead,
        }));
        return JSON.stringify({
          success: true,
          note: "This file was already read in this turn. Reuse the earlier content instead of reading it again.",
          path: alreadyRead,
        });
      }
      readFiles.set(resolvedFileId, resolvedEntry.path);
      console.info(JSON.stringify({
        event: "ai_file_read",
        requestId,
        projectId,
        intent,
        requestedFileId: String(fileId || "").slice(0, 64),
        resolvedFileId,
        requestedPath: normalizedPath.slice(0, 512),
        resolvedPath: resolvedEntry.path,
        result: "reading",
      }));
      let file;
      try {
        file = await getFile({ id: resolvedFileId, userId, projectId, signal: config?.signal });
      } catch (error) {
        console.info(JSON.stringify({
          event: "ai_file_read",
          requestId,
          projectId,
          resolvedFileId,
          resolvedPath: resolvedEntry.path,
          status: error?.response?.status || null,
          result: "service_error",
        }));
        if (error?.response?.status === 404) {
          return JSON.stringify({
            success: false,
            code: "FILE_NOT_FOUND",
            error: "File not found in this project. Refresh the project tree and retry.",
          });
        }
        throw error;
      }

      if (file && file.type !== "file") {
        return JSON.stringify({
          success: false,
          error: "The provided ID corresponds to a folder, not a file.",
          instructions: "Do not call get_file for folders. Use the folder ID as parentId.",
        });
      }

      if (!file) {
        return JSON.stringify({
          success: false,
          code: "FILE_NOT_FOUND",
          error: "File not found in this project. Refresh the project tree and retry.",
        });
      }

      const safeContext = sanitizeEditorContext({
        filePath: await findFilePath(resolvedFileId, normalizedPath || file.name, config?.signal),
        content: file.encoding === "base64" ? "" : file.content,
      });
      const sourceRevision = file.encoding === "base64"
        ? ""
        : file.sourceRevision || canonicalRevision({
            fileId: resolvedFileId,
            filePath: safeContext.filePath,
            content: safeContext.content,
          });

      console.info(JSON.stringify({
        event: "ai_file_read",
        requestId,
        projectId,
        resolvedFileId,
        resolvedPath: safeContext.filePath,
        contentLength: safeContext.content.length,
        result: "success",
      }));
      return JSON.stringify({
        success: true,
        file: {
          _id: file._id,
          name: file.name,
          parentId: file.parentId,
          type: file.type,
          language: file.language,
          extension: file.extension,
          path: safeContext.filePath,
          sourceRevision,
          content: safeContext.content,
          contentExcluded: file.encoding === "base64" || safeContext.contentExcluded,
          contentTruncated:
            !safeContext.contentExcluded &&
            typeof file.content === "string" &&
            file.content.length > safeContext.content.length,
        },
      });
    },
    {
      name: "get_file",
      description: `Read an EXISTING FILE before modifying it.

            STRICT RULES: 

            1. fileId must belong to a file.
            2. NEVER pass a folder ID.
            3. Use exact file ID from get_tree.
            4. Call this before proposing an update.
            5. Never propose a full-file replacement when contentTruncated is true.
            6. Do not call this for newly created files unless necessary.
            7. Do not call this repeatedly for same file.

            The response contains the complete file content.
      `,
      schema: z.object({
        fileId: z.string().optional(),
        path: z.string().max(512).optional(),
      }),
    },
  );

  const searchProjectTool = tool(
    async ({ query = "", extension = "", limit = 20 }, _runManager, config) => {
      const normalizedQuery = typeof query === "string" ? query.trim().toLowerCase() : "";
      const normalizedExtension = typeof extension === "string"
        ? extension.trim().toLowerCase().replace(/^\./, "")
        : "";
      const boundedLimit = Number.isInteger(limit)
        ? Math.max(1, Math.min(50, limit))
        : 20;
      const tree = await loadProjectTree(config?.signal);
      const matches = [];

      const visit = async (nodes, parentPath = "") => {
        for (const item of nodes || []) {
          if (matches.length >= boundedLimit) break;
          const path = parentPath ? `${parentPath}/${item.name}` : item.name;
          if (item.type === "folder") {
            if (!normalizedQuery || item.name.toLowerCase().includes(normalizedQuery)) {
              matches.push({
                _id: item._id,
                name: item.name,
                path,
                type: "folder",
              });
            }
            await visit(item.children, path);
            continue;
          }

          const nameMatches = !normalizedQuery ||
            item.name.toLowerCase().includes(normalizedQuery) ||
            path.toLowerCase().includes(normalizedQuery);
          const extensionMatches = !normalizedExtension ||
            String(item.extension || "").toLowerCase().replace(/^\./, "") === normalizedExtension;
          if (!extensionMatches) continue;

          const snippets = [];
          if (normalizedQuery) {
            try {
              const file = await getFile({
                id: item._id,
                userId,
                projectId,
                signal: config?.signal,
              });
              if (file?.encoding !== "base64" && typeof file?.content === "string") {
                const lines = file.content.split(/\r?\n/);
                for (let lineIndex = 0; lineIndex < lines.length && snippets.length < 3; lineIndex += 1) {
                  if (lines[lineIndex].toLowerCase().includes(normalizedQuery)) {
                    snippets.push({
                      line: lineIndex + 1,
                      text: lines[lineIndex].slice(0, 300),
                    });
                  }
                }
              }
            } catch (error) {
              console.error(`[ai search] file read failed for ${path}: ${error.message}`);
            }
          }
          if (!nameMatches && !snippets.length) continue;

          const match = {
            _id: item._id,
            name: item.name,
            path,
            type: "file",
            language: item.language,
            extension: item.extension,
          };
          if (snippets.length) match.textMatches = snippets;
          matches.push(match);
        }
      };
      await visit(tree);

      return JSON.stringify({
        success: true,
        query,
        extension: normalizedExtension,
        matches,
      });
    },
    {
      name: "search_project",
      description: "Search project filenames, paths, and text content. Use for project-wide questions before reading individual files.",
      schema: z.object({
        query: z.string().optional(),
        extension: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
    },
  );

  const proposeChangesTool = tool(
    async ({ summary, changes }, _runManager, config) => {
      if (!canPropose) {
        throw new Error("File changes can only be proposed in Build or Agent mode.");
      }
      if (turnId && conversationId) {
        const existingProposal = await AiProposal.findOne({
          owner: userId,
          projectId,
          conversationId,
          turnId,
        });
        if (existingProposal) return proposalToolResult(existingProposal);
      }

      const tree = await loadProjectTree(config?.signal);
      const { nodesById, nodesByPath } = indexTree(tree);
      const reservedPaths = new Set(nodesByPath.keys());
      const plannedFolders = new Map();
      const seenFileIds = new Set();
      const preparedChanges = [];
      let totalContentChars = 0;
      const safeSummary = summary.trim();
      if (!safeSummary) throw new Error("A proposal summary is required.");

      const resolveParent = (change) => {
        if (change.parentId) {
          const parent = nodesById.get(String(change.parentId));
          if (!parent || parent.type !== "folder") {
            throw new Error("A proposed item references a folder outside this project.");
          }
          return { id: parent._id, path: parent.path, planned: false };
        }

        const parentPath = normalisePath(change.parentPath);
        const existing = nodesByPath.get(parentPath.toLowerCase());
        if (existing?.type === "folder") {
          return { id: existing._id, path: existing.path, planned: false };
        }
        const plannedPath = plannedFolders.get(parentPath.toLowerCase());
        if (plannedPath) return { id: null, path: plannedPath, planned: true };
        throw new Error("A proposed item must be placed inside a project folder.");
      };

      for (const change of changes) {
        if (change.operation === "create_file" || change.operation === "create_folder") {
          const name = safeName(change.name);
          const parent = resolveParent(change);
          const path = `${parent.path}/${name}`;
          const pathKey = path.toLowerCase();
          const safePath = sanitizeEditorContext({ filePath: path, content: "" });
          if (safePath.contentExcluded) {
            throw new Error(`Sensitive paths cannot be proposed: ${path}`);
          }
          if (reservedPaths.has(pathKey)) {
            throw new Error(`The proposal contains a duplicate path: ${path}`);
          }

          let afterContent = "";
          let diff = `Create folder: ${path}`;
          if (change.operation === "create_file") {
            if (typeof change.content !== "string" || change.content.length > 20000) {
              throw new Error(`Proposed file content is missing or too large: ${path}`);
            }
            const safeContent = sanitizeEditorContext({ filePath: path, content: change.content });
            if (safeContent.contentExcluded || safeContent.content !== change.content) {
              throw new Error(`Sensitive or unsupported content cannot be proposed: ${path}`);
            }
            afterContent = change.content;
            diff = buildFileDiff("", afterContent);
            totalContentChars += afterContent.length;
          }

          preparedChanges.push({
            operation: change.operation,
            parentId: parent.id,
            parentPath: parent.planned ? parent.path : "",
            path,
            name,
            beforeName: "",
            beforeContent: "",
            afterContent,
            baseRevision: "",
            diff,
          });
          reservedPaths.add(pathKey);
          if (change.operation === "create_folder") {
            plannedFolders.set(pathKey, path);
          }
        } else {
          const fileId = String(change.fileId || "");
          const existing = nodesById.get(fileId);
          if (!existing || existing.type !== "file") {
            throw new Error("A proposal can only update or delete an existing project file.");
          }
          if (seenFileIds.has(fileId)) {
            throw new Error("A file cannot be changed more than once in one proposal.");
          }
          seenFileIds.add(fileId);

          const file = await getFile({
            id: fileId,
            userId,
            projectId,
            signal: config?.signal,
          });
          if (!file || file.type !== "file" || file.encoding === "base64") {
            throw new Error(`The proposed file is missing or binary: ${existing.path}`);
          }
          const safeBefore = sanitizeEditorContext({
            filePath: existing.path,
            content: file.content,
          });
          if (safeBefore.contentExcluded || safeBefore.content !== file.content) {
            throw new Error(`Sensitive file contents cannot be included in a proposal: ${existing.path}`);
          }

          const beforeContent = file.content || "";
          const beforeName = file.name;
          const baseRevision = canonicalRevision({
            fileId,
            filePath: existing.path,
            content: beforeContent,
          });
          totalContentChars += beforeContent.length;

          if (change.operation === "delete_file") {
            reservedPaths.delete(existing.path.toLowerCase());
            preparedChanges.push({
              operation: change.operation,
              fileId,
              parentId: file.parentId,
              path: existing.path,
              previousPath: existing.path,
              name: beforeName,
              beforeName,
              beforeContent,
              afterContent: "",
              baseRevision,
              diff: buildFileDiff(beforeContent, ""),
            });
          } else {
            if (typeof change.content !== "string" || change.content.length > 20000) {
              throw new Error(`Proposed file content is missing or too large: ${existing.path}`);
            }
            const name = safeName(change.name || beforeName);
            const parentPath = existing.path.split("/").slice(0, -1).join("/");
            const path = `${parentPath}/${name}`;
            const pathKey = path.toLowerCase();
            if (path !== existing.path && reservedPaths.has(pathKey)) {
              throw new Error(`The proposal contains a duplicate path: ${path}`);
            }
            const safeAfter = sanitizeEditorContext({ filePath: path, content: change.content });
            if (safeAfter.contentExcluded || safeAfter.content !== change.content) {
              throw new Error(`Sensitive or unsupported content cannot be proposed: ${path}`);
            }
            totalContentChars += change.content.length;
            if (path !== existing.path) {
              reservedPaths.delete(existing.path.toLowerCase());
              reservedPaths.add(pathKey);
            }
            if (beforeName === name && beforeContent === change.content) continue;
            preparedChanges.push({
              operation: change.operation,
              fileId,
              parentId: file.parentId,
              path,
              previousPath: existing.path,
              name,
              beforeName,
              beforeContent,
              afterContent: change.content,
              baseRevision,
              diff: buildFileDiff(beforeContent, change.content),
            });
          }
        }

        if (totalContentChars > 100000) {
          throw new Error("The proposal is too large. Split it into smaller changes.");
        }
      }

      if (!preparedChanges.length) {
        throw new Error("The proposal does not contain any changes.");
      }

      const proposal = await AiProposal.create({
        owner: userId,
        projectId,
        conversationId,
        turnId,
        summary: safeSummary,
        editorContextPath: editorContext?.filePath || "",
        editorContextFileId: editorContext?.fileId || null,
        editorContextRevision: editorContext?.sourceRevision || "",
        changes: preparedChanges,
        status: "pending",
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      });

      return proposalToolResult(proposal);
    },
    {
      name: "propose_changes",
      description: `REQUIRED for every create, update, rename, or delete request in Build or Agent mode.

            Create a structured, reviewable proposal for the requested project changes.
            Do not merely explain code or return a code block in chat when project changes were requested.
            For existing files: inspect with get_file, then include the complete replacement
            content or a delete operation.
            For new files/folders: include create_file/create_folder operations and their exact
            parent folder IDs or parentPath values.

            This tool NEVER writes or deletes files. Submit every requested change
            together. Use get_tree paths or exact file IDs from the project. For a
            folder created earlier in this proposal, use its parentPath for children.
            Existing files must be read with get_file first. Do not propose secrets,
            binary files, duplicate paths, or changes the user did not request.
      `,
      schema: z.object({
        summary: z.string().min(1).max(500),
        changes: z.array(
          z.object({
            operation: z.enum(["create_file", "create_folder", "update_file", "delete_file"]),
            fileId: z.string().optional(),
            parentId: z.string().nullable().optional(),
            parentPath: z.string().optional(),
            name: z.string().optional(),
            content: z.string().optional(),
          }),
        ).min(1).max(20),
      }),
    },
  );

  return canPropose
    ? [getTreeTool, getFileTool, searchProjectTool, proposeChangesTool]
    : [getTreeTool, getFileTool, searchProjectTool];
}
