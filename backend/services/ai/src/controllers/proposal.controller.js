import AiProposal from "../models/aiProposal.model.js";
import {
  createFile,
  createFolder,
  deleteFile,
  getFile,
  getTree,
  restoreDeleted,
  updateFile,
} from "../utils/fetchFileAPIs.js";
import {
  getUserId,
  isValidObjectId,
  sendControllerError,
} from "../../../../shared/src/http/controllerHelpers.js";
import { canonicalRevision, sanitizeEditorContext } from "../utils/editorContext.js";

class ProposalConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = "ProposalConflictError";
  }
}

const matchesRevision = ({ fileId, filePath, content, revision }) =>
  canonicalRevision({ fileId, filePath, content }) === revision;

const normalisePath = (value) =>
  String(value || "").replace(/\\/g, "/").split("/").filter(Boolean).join("/");

const indexTree = (tree) => {
  const paths = new Map();
  const nodes = new Map();
  const visit = (items, parentPath = "") => {
    for (const item of items || []) {
      const path = parentPath ? `${parentPath}/${item.name}` : item.name;
      const entry = { ...item, path };
      paths.set(path.toLowerCase(), entry);
      nodes.set(String(item._id), entry);
      visit(item.children, path);
    }
  };
  visit(tree);
  return { paths, nodes };
};

const assertProposalStillCurrent = async ({ proposal, userId, projectId }) => {
  const tree = await getTree({ userId, projectId });
  const { paths, nodes } = indexTree(tree);
  const reservedPaths = new Set(paths.keys());
  const plannedFolders = new Set();
  const seenFileIds = new Set();

  for (const change of proposal.changes) {
    if (change.operation === "create_file" || change.operation === "create_folder") {
      const path = normalisePath(change.path);
      if (reservedPaths.has(path.toLowerCase())) {
        throw new ProposalConflictError(`A project item now exists at ${path}.`);
      }

      const parentPath = normalisePath(change.parentPath);
      if (change.parentId) {
        const parent = nodes.get(String(change.parentId));
        if (!parent || parent.type !== "folder") {
          throw new ProposalConflictError(`The parent folder for ${path} no longer exists.`);
        }
      } else if (parentPath && !plannedFolders.has(parentPath.toLowerCase())) {
        const parent = paths.get(parentPath.toLowerCase());
        if (!parent || parent.type !== "folder") {
          throw new ProposalConflictError(`The parent folder for ${path} no longer exists.`);
        }
      } else if (!change.parentId && !parentPath) {
        throw new ProposalConflictError(`The parent folder for ${path} is invalid.`);
      }

      reservedPaths.add(path.toLowerCase());
      if (change.operation === "create_folder") plannedFolders.add(path.toLowerCase());
      continue;
    }

    const fileId = String(change.fileId || "");
    const treeNode = nodes.get(fileId);
    if (!treeNode || treeNode.type !== "file" || seenFileIds.has(fileId)) {
      throw new ProposalConflictError(`The file for ${change.path} has changed or is unavailable.`);
    }
    seenFileIds.add(fileId);

    const file = await getFile({ id: fileId, userId, projectId });
    if (
      !file ||
      file.type !== "file" ||
      file.name !== change.beforeName ||
      String(file.parentId) !== String(change.parentId) ||
      treeNode.path !== change.previousPath ||
      !matchesRevision({
        fileId,
        filePath: change.previousPath || change.path,
        content: file.content,
        revision: change.baseRevision,
      })
    ) {
      throw new ProposalConflictError(`The file ${change.previousPath || change.path} changed after the proposal was created.`);
    }

    if (change.operation === "delete_file") {
      reservedPaths.delete(treeNode.path.toLowerCase());
      continue;
    }

    const targetPath = normalisePath(change.path);
    if (
      targetPath.toLowerCase() !== treeNode.path.toLowerCase() &&
      reservedPaths.has(targetPath.toLowerCase())
    ) {
      throw new ProposalConflictError(`A project item now exists at ${targetPath}.`);
    }
    if (targetPath.toLowerCase() !== treeNode.path.toLowerCase()) {
      reservedPaths.delete(treeNode.path.toLowerCase());
      reservedPaths.add(targetPath.toLowerCase());
    }
  }
};

const compensate = async ({ proposal, applied, userId, projectId }) => {
  const change = proposal.changes[applied.changeIndex];
  if (!change) throw new Error("Applied change metadata is missing.");

  if (change.operation === "create_file") {
    const file = await getFile({ id: applied.resourceId, userId, projectId });
    if (!file) return;
    if (
      file.type !== "file" ||
      file.name !== change.name ||
      String(file.parentId) !== String(applied.parentId) ||
      file.content !== change.afterContent
    ) {
      throw new ProposalConflictError(`Cannot safely roll back the changed file ${change.path}.`);
    }
    await deleteFile({ userId, id: applied.resourceId, projectId });
    return;
  }

  if (change.operation === "create_folder") {
    const tree = await getTree({ userId, projectId });
    const { nodes } = indexTree(tree);
    const folder = nodes.get(String(applied.resourceId));
    if (!folder) return;
    if (
      folder.type !== "folder" ||
      String(folder.parentId) !== String(applied.parentId) ||
      folder.children?.length
    ) {
      throw new ProposalConflictError(`Cannot safely roll back the non-empty folder ${change.path}.`);
    }
    await deleteFile({ userId, id: applied.resourceId, projectId });
    return;
  }

  if (change.operation === "update_file") {
    const file = await getFile({ id: applied.resourceId, userId, projectId });
    if (!file) throw new ProposalConflictError(`Cannot safely roll back ${change.path}; the file is missing.`);
    if (file.name === change.beforeName && file.content === change.beforeContent) return;
    if (
      file.name !== change.name ||
      String(file.parentId) !== String(change.parentId) ||
      file.content !== change.afterContent
    ) {
      throw new ProposalConflictError(`Cannot safely roll back ${change.path}; it changed after approval.`);
    }
    await updateFile({
      id: applied.resourceId,
      userId,
      projectId,
      name: change.beforeName,
      content: change.beforeContent,
      baseRevision: file.sourceRevision,
    });
    return;
  }

  if (!applied.batchId) throw new Error("Delete recovery metadata is missing.");
  await restoreDeleted({ userId, batchId: applied.batchId, projectId });
};

const rollbackAppliedChanges = async ({ proposal, userId, projectId }) => {
  while (proposal.appliedChanges.length) {
    const applied = proposal.appliedChanges[proposal.appliedChanges.length - 1];
    await compensate({ proposal, applied, userId, projectId });
    proposal.appliedChanges.pop();
    await proposal.save();
  }
};

const getIdentity = (req, res) => {
  const userId = getUserId(req, res);
  if (!userId) return null;

  const projectId = req.body?.projectId;
  if (typeof projectId !== "string" || !isValidObjectId(projectId)) {
    res.status(400).json({ message: "Invalid project id" });
    return null;
  }
  return { userId, projectId };
};

const getProposal = async ({ req, res, userId, projectId }) => {
  const proposalId = req.params.proposalId;
  if (!isValidObjectId(proposalId)) {
    res.status(400).json({ message: "Invalid proposal id" });
    return null;
  }
  const proposal = await AiProposal.findOne({
    _id: proposalId,
    owner: userId,
    projectId,
  });
  if (!proposal) {
    res.status(404).json({ message: "Proposal not found" });
    return null;
  }
  return proposal;
};

export const approveProposal = async (req, res) => {
  const identity = getIdentity(req, res);
  if (!identity) return;

  try {
    const existing = await getProposal({ req, res, ...identity });
    if (!existing) return;
    if (
      existing.changes.some((change) => change.operation === "delete_file") &&
      req.body?.confirmDeletions !== true
    ) {
      return res.status(400).json({ message: "Confirm the proposed file deletions before approval." });
    }
    if (existing.editorContextRevision) {
      const currentContext = sanitizeEditorContext(req.body?.editorContext);
      if (
        !currentContext ||
        currentContext.filePath !== existing.editorContextPath ||
        currentContext.fileId !== String(existing.editorContextFileId) ||
        currentContext.sourceRevision !== existing.editorContextRevision
      ) {
        existing.status = "conflict";
        existing.failureMessage = "The active editor buffer changed. Review the file and create a fresh proposal.";
        await existing.save();
        return res.status(409).json({
          message: existing.failureMessage,
          status: existing.status,
        });
      }
    }

    const proposal = await AiProposal.findOneAndUpdate(
      {
        _id: existing._id,
        owner: identity.userId,
        projectId: identity.projectId,
        status: "pending",
        expiresAt: { $gt: new Date() },
      },
      { $set: { status: "applying", failureMessage: "" } },
      { new: true },
    );
    if (!proposal) {
      return res.status(409).json({ message: "This proposal is no longer pending or has expired." });
    }

    try {
      await assertProposalStillCurrent({ proposal, ...identity });
    } catch (error) {
      proposal.status = "conflict";
      proposal.failureMessage = error.message;
      await proposal.save();
      return res.status(409).json({ message: error.message, status: proposal.status });
    }

    const createdIdsByPath = new Map();
    try {
      for (const [changeIndex, change] of proposal.changes.entries()) {
        let result;
        if (change.operation === "create_folder" || change.operation === "create_file") {
          const parentId =
            change.parentId ||
            createdIdsByPath.get(normalisePath(change.parentPath).toLowerCase());
          if (!parentId) throw new ProposalConflictError(`The parent folder for ${change.path} is unavailable.`);

          result =
            change.operation === "create_folder"
              ? await createFolder({
                  projectId: identity.projectId,
                  parentId,
                  name: change.name,
                  userId: identity.userId,
                })
              : await createFile({
                  projectId: identity.projectId,
                  parentId,
                  name: change.name,
                  content: change.afterContent,
                  userId: identity.userId,
                });
          if (!result?._id) throw new Error(`The file service did not return an ID for ${change.path}.`);
          if (change.operation === "create_folder") {
            createdIdsByPath.set(normalisePath(change.path).toLowerCase(), String(result._id));
          }
          proposal.appliedChanges.push({
            changeIndex,
            operation: change.operation,
            resourceId: result._id,
            parentId,
            resultRevision: result.sourceRevision || "",
          });
        } else if (change.operation === "update_file") {
          result = await updateFile({
            id: change.fileId,
            userId: identity.userId,
            projectId: identity.projectId,
            name: change.name,
            content: change.afterContent,
            baseRevision: change.baseRevision,
          });
          proposal.appliedChanges.push({
            changeIndex,
            operation: change.operation,
            resourceId: change.fileId,
            parentId: change.parentId,
            resultRevision: result.sourceRevision || "",
          });
        } else {
          result = await deleteFile({
            id: change.fileId,
            userId: identity.userId,
            projectId: identity.projectId,
          });
          if (!result?.batchId) throw new Error(`The file service did not return a recovery ID for ${change.path}.`);
          proposal.appliedChanges.push({
            changeIndex,
            operation: change.operation,
            resourceId: change.fileId,
            parentId: change.parentId,
            batchId: result.batchId,
          });
        }
        await proposal.save();
      }

      proposal.status = "applied";
      proposal.expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await proposal.save();
      return res.status(200).json({
        success: true,
        proposalId: String(proposal._id),
        status: proposal.status,
        changes: proposal.changes.map((change, changeIndex) => {
          const applied = proposal.appliedChanges.find((item) => item.changeIndex === changeIndex);
          return {
            operation: change.operation,
            path: change.path,
            previousPath: change.previousPath,
            fileId: String(change.fileId || applied?.resourceId || ""),
            sourceRevision: applied?.resultRevision || "",
          };
        }),
      });
    } catch (error) {
      let rollbackError = null;
      try {
        await rollbackAppliedChanges({ proposal, ...identity });
      } catch (compensationError) {
        rollbackError = compensationError;
      }

      proposal.status = rollbackError ? "rollback_failed" : "failed";
      proposal.failureMessage = rollbackError
        ? `${error.message}; rollback incomplete: ${rollbackError.message}`
        : error.message;
      await proposal.save();
      console.error(`[ai proposal] apply failed: ${proposal.failureMessage}`);
      return res.status(rollbackError ? 500 : 502).json({
        success: false,
        proposalId: String(proposal._id),
        status: proposal.status,
        message: proposal.failureMessage,
      });
    }
  } catch (error) {
    return sendControllerError(res, "approve AI proposal", error);
  }
};

export const rejectProposal = async (req, res) => {
  const identity = getIdentity(req, res);
  if (!identity) return;
  if (!isValidObjectId(req.params.proposalId)) {
    return res.status(400).json({ message: "Invalid proposal id" });
  }

  try {
    const proposal = await AiProposal.findOneAndUpdate(
      {
        _id: req.params.proposalId,
        owner: identity.userId,
        projectId: identity.projectId,
        status: "pending",
        expiresAt: { $gt: new Date() },
      },
      { $set: { status: "rejected" } },
      { new: true },
    );
    if (!proposal) {
      return res.status(404).json({ message: "Pending proposal not found" });
    }
    return res.status(200).json({ success: true, status: proposal.status });
  } catch (error) {
    return sendControllerError(res, "reject AI proposal", error);
  }
};

export const rollbackProposal = async (req, res) => {
  const identity = getIdentity(req, res);
  if (!identity) return;
  if (!isValidObjectId(req.params.proposalId)) {
    return res.status(400).json({ message: "Invalid proposal id" });
  }

  try {
    const proposal = await AiProposal.findOneAndUpdate(
      {
        _id: req.params.proposalId,
        owner: identity.userId,
        projectId: identity.projectId,
        status: { $in: ["applied", "rollback_failed"] },
        expiresAt: { $gt: new Date() },
      },
      { $set: { status: "rolling_back", failureMessage: "" } },
      { new: true },
    );
    if (!proposal) {
      return res.status(409).json({ message: "This proposal cannot be rolled back." });
    }

    const changes = proposal.appliedChanges.map((applied) => {
      const change = proposal.changes[applied.changeIndex];
      const operation =
        change.operation === "create_file"
          ? "delete_file"
          : change.operation === "create_folder"
            ? "delete_folder"
            : change.operation === "delete_file"
              ? "restore_file"
              : "update_file";
      return {
        operation,
        path: change.path,
        fileId: String(applied.resourceId || change.fileId || ""),
      };
    });

    try {
      await rollbackAppliedChanges({ proposal, ...identity });
      proposal.status = "rolled_back";
      await proposal.save();
      return res.status(200).json({ success: true, status: proposal.status, changes });
    } catch (error) {
      proposal.status = "rollback_failed";
      proposal.failureMessage = error.message;
      await proposal.save();
      return res.status(409).json({
        success: false,
        status: proposal.status,
        message: proposal.failureMessage,
      });
    }
  } catch (error) {
    return sendControllerError(res, "roll back AI proposal", error);
  }
};
