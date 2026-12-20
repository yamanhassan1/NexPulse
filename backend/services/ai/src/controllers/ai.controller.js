import { createHash, randomUUID } from "node:crypto";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { graph } from "../graph/graph.js";
import AiConversation from "../models/aiConversation.model.js";
import AiProposal from "../models/aiProposal.model.js";
import { AI_MODEL, listAiModels, resolveAiModel } from "../utils/llm.js";
import { canonicalRevision, sanitizeEditorContext } from "../utils/editorContext.js";
import { classifyAiRequest, toolBudgetForIntent } from "../utils/requestIntent.js";
import { emptyResponseMessage } from "../utils/responseOutcome.js";
import { getFile } from "../utils/fetchFileAPIs.js";
import {
  calculateAiCost,
  isAiBudgetExceeded,
  recordAiUsage,
} from "../utils/aiUsage.js";
import { isValidObjectId } from "../../../../shared/src/http/controllerHelpers.js";

const MAX_MESSAGE_LENGTH = 4000;
const MAX_TOOL_CALLS_BY_MODE = { ask: 8, build: 12, agent: 20 };

const buildHistory = (history) => {
  if (!Array.isArray(history)) {
    return [];
  }

  const recents = history.slice(-6);
  return recents
    .filter(
      (recent) =>
        typeof recent?.content === "string" &&
        recent.content.trim() &&
        (recent.role === "user" || recent.role === "assistant"),
    )
    .map((msg) => {
      if (msg.role === "user") {
        return new HumanMessage(msg.content);
      }
      return new AIMessage(msg.content);
    });
};

const sendEvent = (res, type, data) => {
  if (res.writableEnded || res.destroyed) {
    return false;
  }

  try {
    res.write(`event: ${type}\n`);
    res.write(`data: ${JSON.stringify(data || {})}\n\n`);
    return true;
  } catch (error) {
    console.error(`SSE error: ${error.message}`);
    return false;
  }
};

export const chat = async (req, res) => {
  const requestId = req.requestId || randomUUID();
  const taskId = requestId;
  const startedAt = Date.now();
  let disconnected = false;
  let activeConversationId = "";
  let modeForLog = "unknown";
  let toolCallCount = 0;
  let proposalCreated = false;
  let outcome = "failed";
  let requestIntent = "general";
  let effectiveMaxToolCalls = 0;
  let userIdForUsage = "";
  const tokenUsage = { inputTokens: 0, outputTokens: 0 };
  let usageEstimated = false;
  let heartbeat;
  const streamAbortController = new AbortController();
  try {
    const {
      projectId,
      message,
      mode = "ask",
      model,
      conversationId,
      turnId: requestedTurnId,
      editorContext: requestedEditorContext,
    } = req.body || {};
    const userId = req.headers["x-user-id"];

    if (typeof userId !== "string" || !isValidObjectId(userId.trim())) {
      return res.status(401).json({ message: "Authentication required" });
    }
    userIdForUsage = userId.trim();
    if (typeof projectId !== "string" || !isValidObjectId(projectId.trim())) {
      return res.status(400).json({ message: "Project ID not found" });
    }
    if (!["ask", "build", "agent"].includes(mode)) {
      return res.status(400).json({ message: "Invalid AI mode" });
    }
    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ message: "Message not found" });
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return res.status(413).json({
        message: `Message exceeds the ${MAX_MESSAGE_LENGTH}-character limit.`,
      });
    }
    if (conversationId && !isValidObjectId(conversationId)) {
      return res.status(400).json({ message: "Conversation ID is invalid." });
    }
    const turnId =
      typeof requestedTurnId === "string" &&
      /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(requestedTurnId)
        ? requestedTurnId
        : requestedTurnId
          ? ""
          : randomUUID();
    if (!turnId) {
      return res.status(400).json({ message: "Turn ID is invalid." });
    }
    if (typeof model === "string" && model.trim()) {
      try {
        resolveAiModel(model);
      } catch (error) {
        return res.status(400).json({ message: error.message });
      }
    } else if (model !== undefined && model !== null && model !== "") {
      return res.status(400).json({ message: "The requested AI model ID is invalid." });
    }
    const editorContext = sanitizeEditorContext(requestedEditorContext);
    if (requestedEditorContext?.filePath && !editorContext?.fileId) {
      return res.status(400).json({ message: "The active editor file identity is invalid. Reopen the file and retry." });
    }
    if (
      editorContext?.fileId &&
      editorContext.bufferStatus === "saved" &&
      !editorContext.contentExcluded &&
      editorContext.content.length < 20000
    ) {
      let authoritativeFile;
      try {
        authoritativeFile = await getFile({
          id: editorContext.fileId,
          userId: userId.trim(),
          projectId: projectId.trim(),
        });
      } catch (error) {
        if (error?.response?.status === 404) {
          return res.status(409).json({ message: "The active file no longer exists. Select another file and retry." });
        }
        console.error(`[AI editor context] request=${requestId} file metadata lookup failed (${error?.response?.status || "unavailable"})`);
        return res.status(503).json({ message: "Could not verify the active file. Check the file service and retry." });
      }
      if (!authoritativeFile || authoritativeFile.type !== "file") {
        return res.status(409).json({ message: "The active file is no longer available. Select another file and retry." });
      }
      if (authoritativeFile.encoding !== "base64") {
        if (authoritativeFile.path && authoritativeFile.path !== editorContext.filePath) {
          return res.status(409).json({ message: "The active file path changed. Refresh the project and retry." });
        }
        const authoritativeRevision =
          authoritativeFile.sourceRevision ||
          canonicalRevision({
            fileId: editorContext.fileId,
            filePath: editorContext.filePath,
            content: authoritativeFile.content || "",
          });
        if (authoritativeRevision !== editorContext.sourceRevision) {
          return res.status(409).json({
            message: "The active file changed on the server. Refresh it before asking AI to modify it.",
            status: 409,
            conflict: {
              fileId: editorContext.fileId,
              filePath: editorContext.filePath,
              sourceRevision: editorContext.sourceRevision,
              authoritativeRevision,
              bufferStatus: editorContext.bufferStatus,
              contentExcluded: editorContext.contentExcluded,
            },
          });
        }
      }
    }
    if (typeof model === "string" && model.trim()) {
      const explicitModel = resolveAiModel(model);
      const modelCatalog = await listAiModels();
      const validModelIds = new Set(modelCatalog.models.map((entry) => entry.id));
      if (modelCatalog.models.length > 0 && !validModelIds.has(explicitModel)) {
        return res.status(400).json({ message: "The requested AI model is not available." });
      }
    }
    const requestHash = createHash("sha256")
      .update(
        JSON.stringify({
          message: message.trim(),
          mode,
          editorContext: editorContext || null,
        }),
      )
      .digest("hex");
    modeForLog = mode;
    let conversation;
    if (conversationId) {
      conversation = await AiConversation.findOne({
        _id: conversationId,
        owner: userId,
        projectId,
      });
      if (!conversation) {
        return res.status(404).json({ message: "Conversation not found." });
      }
    } else {
      conversation = await AiConversation.create({
        owner: userId,
        projectId,
        title: message.trim().replace(/\s+/g, " ").slice(0, 100),
        mode,
        model: resolveAiModel(model),
      });
    }
    const requestedModel =
      typeof model === "string" && model.trim()
        ? resolveAiModel(model)
        : (typeof conversation.model === "string" && conversation.model.trim()
          ? conversation.model.trim()
          : AI_MODEL);
    const modelCatalog = await listAiModels();
    const validModelIds = new Set(modelCatalog.models.map((entry) => entry.id));
    if (modelCatalog.models.length > 0 && !validModelIds.has(requestedModel)) {
      return res.status(400).json({ message: "The requested AI model is not available." });
    }
    const resolvedModel = requestedModel;
    activeConversationId = String(conversation._id);
    const existingUserIndex = conversation.messages.findIndex(
      (item) => item.turnId === turnId && item.role === "user",
    );
    const existingUser =
      existingUserIndex >= 0 ? conversation.messages[existingUserIndex] : null;
    if (
      existingUser &&
      (existingUser.content !== message.trim() ||
        existingUser.mode !== mode ||
        (existingUser.requestHash && existingUser.requestHash !== requestHash))
    ) {
      return res.status(409).json({ message: "This turn ID was already used for a different request." });
    }
    const cachedAssistant = conversation.messages.find(
      (item) => item.turnId === turnId && item.role === "assistant",
    );
    const historyMessages =
      existingUserIndex >= 0
        ? conversation.messages.slice(0, existingUserIndex)
        : conversation.messages;
    const recentHistory = buildHistory(
      historyMessages.map(({ role, content }) => ({ role, content })),
    );
    const title =
      conversation.messages.length === 0
        ? message.trim().replace(/\s+/g, " ").slice(0, 100)
        : conversation.title;
    if (!existingUser) {
      const userMessage = {
        role: "user",
        content: message.trim(),
        mode,
        model: resolvedModel,
        turnId,
        requestHash,
        createdAt: new Date(),
      };
      const appended = await AiConversation.updateOne(
        { _id: conversation._id, owner: userId, projectId },
        {
          $set: { mode, title, model: resolvedModel },
          $push: { messages: { $each: [userMessage], $slice: -100 } },
        },
      );
      if (!appended.matchedCount) {
        return res.status(404).json({ message: "Conversation not found." });
      }
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("x-Accel-Buffering", "no");

    res.flushHeaders?.();

    res.once("close", () => {
      clearInterval(heartbeat);
      if (!res.writableEnded) {
        disconnected = true;
        outcome = "cancelled";
        streamAbortController.abort();
      }
    });
    heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) return;
      try {
        res.write(": keepalive\n\n");
      } catch (error) {
        console.error(`AI heartbeat error (${requestId}): ${error.message}`);
        disconnected = true;
        outcome = "cancelled";
        clearInterval(heartbeat);
      }
    }, 15000);

    sendEvent(res, "start", {
      success: true,
      message: "AI started",
      requestId,
      taskId,
      conversationId: activeConversationId,
      turnId,
    });

    if (cachedAssistant) {
      const cachedProposals = await AiProposal.find({
        owner: userId,
        projectId,
        conversationId: activeConversationId,
        turnId,
      }).sort({ createdAt: 1 });
      for (const proposal of cachedProposals) {
        sendEvent(res, "proposal_created", {
          success: true,
          operation: "proposal_created",
          requestId,
          taskId,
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
            changes: proposal.changes.map((change) => ({
              operation: change.operation,
              fileId: change.fileId ? String(change.fileId) : "",
              path: change.path,
              previousPath: change.previousPath,
              diff: change.diff,
            })),
          },
        });
      }
      sendEvent(res, "message", {
        content: cachedAssistant.content,
        requestId,
        taskId,
      });
      sendEvent(res, "done", {
        success: true,
        message: cachedAssistant.content,
        requestId,
        taskId,
        conversationId: activeConversationId,
        turnId,
        replayed: true,
      });
      outcome = "completed";
      res.end();
      return;
    }

    recentHistory.push(new HumanMessage(existingUser?.content || message.trim()));

    // General questions answer from knowledge; only project-related asks get
    // filesystem tools, with a relevance-sized budget.
    requestIntent =
      mode === "ask"
        ? classifyAiRequest(message, { hasEditorContext: Boolean(editorContext) })
        : "project";
    const toolBudget =
      mode === "ask"
        ? toolBudgetForIntent(requestIntent)
        : MAX_TOOL_CALLS_BY_MODE[mode];
    effectiveMaxToolCalls = toolBudget;

    const graphData = graph({
      projectId,
      userId,
      conversationId: activeConversationId,
      turnId,
      requestId,
      editorContext,
      mode,
      model: resolvedModel,
      intent: requestIntent,
      toolBudget,
    });
    // Hard safety net; the graph itself degrades gracefully at the soft budget.
    const maxToolCalls = MAX_TOOL_CALLS_BY_MODE[mode];
    const stream = await graphData.stream(
      { messages: recentHistory },
      {
        streamMode: "updates",
        recursionLimit: Math.max(4, Math.min(40, maxToolCalls * 2 + 2)),
        signal: streamAbortController.signal,
      },
    );

    let finalMessage = "";
    let lastEmittedMessage = "";
    const changeRequest =
      /\b(?:create|add|update|modify|change|delete|remove|rename|fix|implement|build|folder|file|project)\b/i.test(message);
    let step = 0;
    const toolSteps = new Map();

    for await (const chunk of stream) {
      if (disconnected || res.writableEnded) break;

      if (chunk.agent) {
        const agentMessages = chunk.agent.messages;
        const lastMessage = agentMessages[agentMessages.length - 1];
        if (!lastMessage) continue;
        const reportedUsage = lastMessage.usage_metadata;
        const reportedInputTokens = Number(reportedUsage?.input_tokens);
        const reportedOutputTokens = Number(reportedUsage?.output_tokens);
        let callInputTokens;
        let callOutputTokens;
        if (
          Number.isFinite(reportedInputTokens) &&
          Number.isFinite(reportedOutputTokens)
        ) {
          callInputTokens = Math.max(0, Math.floor(reportedInputTokens));
          callOutputTokens = Math.max(0, Math.floor(reportedOutputTokens));
        } else {
          const historyChars = recentHistory.reduce(
            (total, item) => total + String(item.content || "").length,
            0,
          );
          const editorContextChars = JSON.stringify(editorContext || "").length;
          callInputTokens = Math.ceil(
            (4000 + message.length + historyChars + editorContextChars + toolCallCount * 8000) /
              4,
          );
          callOutputTokens = 4096;
          usageEstimated = true;
        }
        tokenUsage.inputTokens += callInputTokens;
        tokenUsage.outputTokens += callOutputTokens;
        const dailyUsage = await recordAiUsage(userIdForUsage, {
          inputTokens: callInputTokens,
          outputTokens: callOutputTokens,
        });
        if (isAiBudgetExceeded(dailyUsage)) {
          throw new Error("AI daily usage budget reached; the request was stopped.");
        }
        if (
          Array.isArray(lastMessage.tool_calls) &&
          lastMessage.tool_calls.length
        ) {
          for (const call of lastMessage.tool_calls) {
            if (toolCallCount >= maxToolCalls) {
              throw new Error(`The ${mode} tool-call limit (${maxToolCalls}) was reached.`);
            }
            toolCallCount += 1;
            step += 1;
            toolSteps.set(call.id, step);
            sendEvent(res, "tool_start", {
              tool: call.name,
              requestId,
              taskId,
              step,
            });
          }
          continue;
        }

        let content = "";

        if (typeof lastMessage.content === "string") {
          content = lastMessage.content;
        } else if (Array.isArray(lastMessage.content)) {
          content = lastMessage.content
            .filter((item) => typeof item?.text === "string")
            .map((item) => item.text)
            .join("");
        }

        if (content) {
          finalMessage = content;
          if (mode === "ask" || proposalCreated || !changeRequest) {
            sendEvent(res, "message", { content, requestId, taskId });
            lastEmittedMessage = content;
          }
        }
      }

      if (chunk.tools) {
        const toolMessages = chunk.tools?.messages || [];
        for (const toolMessage of toolMessages) {
          let result = null;

          try {
            result =
              typeof toolMessage?.content === "string"
                ? JSON.parse(toolMessage.content)
                : toolMessage?.content;
          } catch (error) {
            result = null;
          }

          const tool = toolMessage?.name || "project_tool";
          const toolStep = toolSteps.get(toolMessage?.tool_call_id) || step;
          if (result?.operation === "proposal_created") {
            proposalCreated = true;
            sendEvent(res, result.operation, {
              ...result,
              requestId,
              taskId,
              step: toolStep,
            });
            continue;
          }

          if (result?.success === true) {
            const summary = result.tree
              ? result.truncated
                ? "Project tree loaded with a node limit"
                : "Project tree loaded"
              : result.file
                ? result.file.contentExcluded
                  ? "File metadata loaded; sensitive or binary content excluded"
                  : result.file.contentTruncated
                    ? "Project file loaded partially"
                    : "Project file loaded"
                : "Project operation completed";
            sendEvent(res, "tool_result", {
              requestId,
              taskId,
              step: toolStep,
              tool,
              summary,
            });
          } else {
            sendEvent(res, "tool_error", {
              requestId,
              taskId,
              step: toolStep,
              tool,
              message: String(result?.error || "The project tool could not complete.").slice(0, 300),
            });
          }
        }
      }
    }

    if (!disconnected && !res.writableEnded) {
      let emptyResponse = false;
      if ((mode === "build" || mode === "agent") && !proposalCreated && changeRequest) {
        finalMessage =
          "I could not create a change proposal. No project files or folders were changed. " +
          "Please retry and ask me to prepare the proposal explicitly.";
      } else if (!finalMessage) {
        // Never fabricate "Done" as an answer: report the real outcome.
        emptyResponse = true;
        finalMessage = emptyResponseMessage({ proposalCreated, toolCallCount });
      }
      if (finalMessage !== lastEmittedMessage) {
        sendEvent(res, "message", { content: finalMessage, requestId, taskId });
        lastEmittedMessage = finalMessage;
      }
      await AiConversation.updateOne(
        { _id: activeConversationId, owner: userId, projectId },
        {
          $push: {
            messages: {
              $each: [
                {
                  role: "assistant",
                  content: finalMessage.slice(0, 20000),
                  mode,
                  model: resolvedModel,
                  turnId,
                  createdAt: new Date(),
                },
              ],
              $slice: -100,
            },
          },
        },
      );
      sendEvent(res, "usage", {
        inputTokens: tokenUsage.inputTokens,
        outputTokens: tokenUsage.outputTokens,
        costUsd: calculateAiCost(tokenUsage),
        estimated: usageEstimated,
        requestId,
        taskId,
      });
      sendEvent(res, "done", {
        success: true,
        empty: emptyResponse,
        message: finalMessage,
        requestId,
        taskId,
        conversationId: activeConversationId,
        turnId,
      });
      outcome = emptyResponse ? "empty" : "completed";
      res.end();
    }
  } catch (error) {
    console.error(`AI STREAM ERROR (${requestId}): ${error}`);
    if (disconnected) {
      outcome = "cancelled";
      return;
    }
    if (res.headersSent) {
      sendEvent(res, "error", {
        success: false,
        message: String(error?.message || "AI request failed").slice(0, 500),
        requestId,
        taskId,
      });

      if (!res.writableEnded) {
        res.end();
      }

      return;
    }

    return res.status(500).json({
      success: false,
      message: error?.message || "AI request failed",
    });
  } finally {
    clearInterval(heartbeat);
    console.info(
      JSON.stringify({
        event: "ai_task",
        requestId,
        mode: modeForLog,
        durationMs: Date.now() - startedAt,
        toolCallCount,
        maxToolCalls: effectiveMaxToolCalls,
        intent: requestIntent,
        inputTokens: tokenUsage.inputTokens,
        outputTokens: tokenUsage.outputTokens,
        usageEstimated,
        outcome,
      }),
    );
  }
};
