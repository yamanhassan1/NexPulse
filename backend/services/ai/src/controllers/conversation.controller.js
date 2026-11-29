import AiConversation from "../models/aiConversation.model.js";
import AiProposal from "../models/aiProposal.model.js";
import { AI_MODEL } from "../utils/llm.js";
import {
  getUserId,
  isValidObjectId,
  sendControllerError,
} from "../../../../shared/src/http/controllerHelpers.js";

const validModes = ["ask", "build", "agent"];

const getProjectIdentity = (req, res, projectId) => {
  const userId = getUserId(req, res);
  if (!userId) return null;
  if (typeof projectId !== "string" || !isValidObjectId(projectId)) {
    res.status(400).json({ message: "Project ID is invalid." });
    return null;
  }
  return { owner: userId, projectId };
};

export const listConversations = async (req, res) => {
  const identity = getProjectIdentity(req, res, req.query.projectId);
  if (!identity) return;
  const pageValue = req.query.page ?? "1";
  const limitValue = req.query.limit ?? "20";
  if (!/^\d+$/.test(String(pageValue)) || !/^\d+$/.test(String(limitValue))) {
    return res.status(400).json({ message: "Invalid conversation pagination." });
  }
  const page = Number(pageValue);
  const limit = Number(limitValue);
  if (page < 1 || page > 10000 || limit < 1 || limit > 50) {
    return res.status(400).json({ message: "Invalid conversation pagination." });
  }
  try {
    const conversations = await AiConversation.find(identity)
      .sort({ updatedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit + 1)
      .select("_id title mode model updatedAt");
    const hasMore = conversations.length > limit;
    return res.status(200).json({
      conversations: conversations.slice(0, limit).map((item) => ({
        id: String(item._id),
        title: item.title,
        mode: item.mode,
        model: item.model,
        updatedAt: item.updatedAt,
      })),
      page,
      limit,
      hasMore,
    });
  } catch (error) {
    return sendControllerError(res, "Could not load AI conversations.", error);
  }
};

export const renameConversation = async (req, res) => {
  const identity = getProjectIdentity(req, res, req.body?.projectId);
  if (!identity) return;
  const conversationId = req.params.conversationId;
  if (!isValidObjectId(conversationId)) {
    return res.status(400).json({ message: "Conversation ID is invalid." });
  }
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  if (!title || title.length > 100) {
    return res.status(400).json({ message: "Conversation title must be between 1 and 100 characters." });
  }
  try {
    const conversation = await AiConversation.findOneAndUpdate(
      { _id: conversationId, ...identity },
      { $set: { title } },
      { new: true, runValidators: true },
    );
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found." });
    }
    return res.status(200).json({
      id: String(conversation._id),
      title: conversation.title,
    });
  } catch (error) {
    return sendControllerError(res, "Could not rename the AI conversation.", error);
  }
};

export const deleteConversation = async (req, res) => {
  const identity = getProjectIdentity(req, res, req.query.projectId);
  if (!identity) return;
  const conversationId = req.params.conversationId;
  if (!isValidObjectId(conversationId)) {
    return res.status(400).json({ message: "Conversation ID is invalid." });
  }
  try {
    const conversation = await AiConversation.findOne({
      _id: conversationId,
      ...identity,
    }).select("_id");
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found." });
    }
    const hasProtectedProposal = await AiProposal.exists({
      conversationId,
      ...identity,
      status: { $in: ["applied", "applying", "rolling_back", "rollback_failed"] },
    });
    if (hasProtectedProposal) {
      return res.status(409).json({
        message: "Roll back or finish this conversation's applied changes before deleting it.",
      });
    }
    await AiProposal.deleteMany({ conversationId, ...identity });
    await AiConversation.deleteOne({ _id: conversationId, ...identity });
    return res.status(200).json({ success: true, id: conversationId });
  } catch (error) {
    return sendControllerError(res, "Could not delete the AI conversation.", error);
  }
};

export const createConversation = async (req, res) => {
  const identity = getProjectIdentity(req, res, req.body?.projectId);
  if (!identity) return;
  const mode = req.body?.mode ?? "ask";
  if (!validModes.includes(mode)) {
    return res.status(400).json({ message: "Invalid AI mode." });
  }
  try {
    const conversation = await AiConversation.create({
      ...identity,
      title: "New chat",
      mode,
      model: AI_MODEL,
    });
    return res.status(201).json({
      id: String(conversation._id),
      title: conversation.title,
      mode: conversation.mode,
      model: conversation.model,
      messages: [],
      proposals: [],
    });
  } catch (error) {
    return sendControllerError(res, "Could not create an AI conversation.", error);
  }
};

export const getConversation = async (req, res) => {
  const identity = getProjectIdentity(req, res, req.query.projectId);
  if (!identity) return;
  const conversationId = req.params.conversationId;
  if (!isValidObjectId(conversationId)) {
    return res.status(400).json({ message: "Conversation ID is invalid." });
  }
  try {
    const conversation = await AiConversation.findOne({
      _id: conversationId,
      ...identity,
    });
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found." });
    }

    const proposals = await AiProposal.find({
      conversationId,
      ...identity,
    }).sort({ createdAt: 1 });
    return res.status(200).json({
      id: String(conversation._id),
      title: conversation.title,
      mode: conversation.mode,
      model: conversation.model,
      messages: conversation.messages.map(({ role, content, mode, model, turnId, createdAt }) => ({
        role,
        content,
        mode,
        model,
        turnId,
        createdAt,
      })),
      proposals: proposals.map((proposal) => ({
        id: String(proposal._id),
        summary: proposal.summary,
        status: proposal.status,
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
      })),
    });
  } catch (error) {
    return sendControllerError(res, "Could not load the AI conversation.", error);
  }
};
