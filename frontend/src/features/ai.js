import { buildEditorContext } from "../utils/aiContext.js"

const AI_BASE_URL = (import.meta.env?.VITE_SERVER_URL || "http://localhost:8000").replace(/\/$/, "");

const requestJson = async (path, options = {}) => {
  const response = await fetch(`${AI_BASE_URL}${path}`, {
    credentials: "include",
    ...options,
  });
  if (!response.ok) {
    let detail;
    try {
      detail = await response.json();
    } catch {
      detail = null;
    }
    throw new Error(detail?.message || `AI request failed (${response.status})`);
  }
  return response.json();
};

export const listConversations = (projectId, { page = 1, limit = 20, signal } = {}) =>
  requestJson(
    `/api/ai/conversations?projectId=${encodeURIComponent(projectId)}&page=${page}&limit=${limit}`,
    { signal },
  );

export const createConversation = (projectId, mode = "ask") =>
  requestJson("/api/ai/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, mode }),
  });

export const listModels = () => requestJson("/api/ai/models");

export const getConversation = (conversationId, projectId, { signal } = {}) =>
  requestJson(
    `/api/ai/conversations/${encodeURIComponent(conversationId)}?projectId=${encodeURIComponent(projectId)}`,
    { signal },
  );

export const renameConversation = (conversationId, projectId, title) =>
  requestJson(`/api/ai/conversations/${encodeURIComponent(conversationId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, title }),
  });

export const deleteConversation = (conversationId, projectId) =>
  requestJson(
    `/api/ai/conversations/${encodeURIComponent(conversationId)}?projectId=${encodeURIComponent(projectId)}`,
    { method: "DELETE" },
  );

const parseFrame = (frame) => {
  let event = "message";
  const data = [];

  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      data.push(line.slice(5).trimStart());
    }
  }

  if (!data.length) return null;
  const rawData = data.join("\n");
  try {
    return { event, data: JSON.parse(rawData) };
  } catch {
    return { event, data: rawData };
  }
};

const submitProposalAction = async ({
  proposalId,
  projectId,
  action,
  confirmDeletions = false,
  editorContext,
  signal,
}) => {
  const response = await fetch(
    `${AI_BASE_URL}/api/ai/proposals/${encodeURIComponent(proposalId)}/${action}`,
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        confirmDeletions,
        editorContext: await buildEditorContext(editorContext),
      }),
      signal,
    },
  );

  if (!response.ok) {
    let detail;
    try {
      detail = await response.json();
    } catch {
      detail = null;
    }
    const error = new Error(detail?.message || `Proposal ${action} failed (${response.status})`);
    error.proposalStatus = detail?.status;
    throw error;
  }
  return response.json();
};

export const approveProposal = (options) =>
  submitProposalAction({ ...options, action: "approve" });

export const rejectProposal = (options) =>
  submitProposalAction({ ...options, action: "reject" });

export const rollbackProposal = (options) =>
  submitProposalAction({ ...options, action: "rollback" });

export const chat = async function* (
  { projectId, conversationId, turnId, message, mode = "ask", model = "", editorContext, signal } = {},
) {
  if (!projectId) throw new Error("Project ID not found");
  if (typeof message !== "string" || !message.trim()) {
    throw new Error("Message is required");
  }
  const safeEditorContext = await buildEditorContext(editorContext)

  const body = JSON.stringify({
    projectId,
    conversationId,
    turnId,
    message: message.trim(),
    model,
    mode,
    editorContext: safeEditorContext,
  });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response;
    try {
      response = await fetch(`${AI_BASE_URL}/api/ai/chat`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body,
        signal,
      });
    } catch (error) {
      if (attempt === 0 && !signal?.aborted && error instanceof TypeError) {
        yield { event: "retry", data: { attempt: 2 } };
        continue;
      }
      throw error;
    }

    if (!response.ok) {
      let detail;
      try {
        detail = await response.json();
      } catch {
        detail = null;
      }
      const error = new Error(detail?.message || `AI request failed (${response.status})`);
      error.status = response.status;
      error.conflict = detail?.conflict || null;
      throw error;
    }
    if (!response.body) {
      throw new Error("AI response did not include a stream");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let receivedDone = false;

    try {
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });

        let boundary = buffer.search(/\r?\n\r?\n/);
        while (boundary !== -1) {
          const frame = buffer.slice(0, boundary);
          const separator = buffer.slice(boundary).match(/^\r?\n\r?\n/)[0];
          buffer = buffer.slice(boundary + separator.length);
          const parsed = parseFrame(frame);
          if (parsed?.event === "done") receivedDone = true;
          if (parsed) yield parsed;
          boundary = buffer.search(/\r?\n\r?\n/);
        }

        if (done) break;
      }

      if (buffer.trim()) {
        const parsed = parseFrame(buffer);
        if (parsed?.event === "done") receivedDone = true;
        if (parsed) yield parsed;
      }
      if (receivedDone) return;
      if (attempt === 0 && !signal?.aborted) {
        yield { event: "retry", data: { attempt: 2 } };
        continue;
      }
      throw new Error("AI stream ended before completion.");
    } catch (error) {
      if (attempt === 0 && !signal?.aborted && error instanceof TypeError) {
        yield { event: "retry", data: { attempt: 2 } };
        continue;
      }
      throw error;
    } finally {
      reader.releaseLock();
    }
  }
};
