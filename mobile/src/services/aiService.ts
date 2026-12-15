import { getApiBaseUrl } from "../constants/config";
import {
  createTurnId,
  isValidTurnId,
  splitSseBuffer,
} from "../utils/aiSse";
import type {
  AiConversationDetail,
  AiConversationSummary,
  AiMode,
  AiModelOption,
  AiProposal,
  AiProposalStatus,
  AiUsage,
} from "../types/api";
import { apiRequest, getActiveSessionId } from "./apiClient";

export interface ConversationListResponse {
  conversations: AiConversationSummary[];
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface EditorContextPayload {
  filePath: string;
  fileId?: string;
  content?: string;
  selection?: {
    text: string;
    range?: {
      start: { line: number; column: number };
      end: { line: number; column: number };
    };
  } | null;
  cursor?: { line: number; column: number } | null;
  bufferStatus?: "saved" | "dirty";
}

export interface ProposalActionResult {
  status: AiProposalStatus;
  changes?: Array<{
    operation: string;
    path: string;
    previousPath?: string;
    fileId?: string;
    sourceRevision?: string;
  }>;
  message?: string;
}

export const listAiModels = (): Promise<{ models: AiModelOption[] }> =>
  apiRequest<{ models: AiModelOption[] }>("/api/ai/models");

export const listAiConversations = (
  projectId: string,
  page = 1,
  limit = 20,
): Promise<ConversationListResponse> =>
  apiRequest<ConversationListResponse>(
    `/api/ai/conversations?projectId=${encodeURIComponent(projectId)}&page=${page}&limit=${limit}`,
  );

export const createAiConversation = (
  projectId: string,
  mode: AiMode = "ask",
): Promise<AiConversationDetail> =>
  apiRequest<AiConversationDetail>("/api/ai/conversations", {
    method: "POST",
    body: { projectId, mode },
  });

export const getAiConversation = (
  conversationId: string,
  projectId: string,
): Promise<AiConversationDetail> =>
  apiRequest<AiConversationDetail>(
    `/api/ai/conversations/${encodeURIComponent(conversationId)}?projectId=${encodeURIComponent(projectId)}`,
  );

export const renameAiConversation = (
  conversationId: string,
  projectId: string,
  title: string,
): Promise<{ id: string; title: string }> =>
  apiRequest<{ id: string; title: string }>(
    `/api/ai/conversations/${encodeURIComponent(conversationId)}`,
    { method: "PATCH", body: { projectId, title } },
  );

export const deleteAiConversation = (
  conversationId: string,
  projectId: string,
): Promise<{ success: boolean; id: string }> =>
  apiRequest<{ success: boolean; id: string }>(
    `/api/ai/conversations/${encodeURIComponent(conversationId)}?projectId=${encodeURIComponent(projectId)}`,
    { method: "DELETE" },
  );

export const submitProposalAction = async (params: {
  proposalId: string;
  projectId: string;
  action: "approve" | "reject" | "rollback";
  confirmDeletions?: boolean;
  editorContext?: EditorContextPayload | null;
}): Promise<ProposalActionResult> => {
  const response = await apiRequest<{
    status?: AiProposalStatus;
    changes?: ProposalActionResult["changes"];
    message?: string;
  }>(
    `/api/ai/proposals/${encodeURIComponent(params.proposalId)}/${params.action}`,
    {
      method: "POST",
      body: {
        projectId: params.projectId,
        confirmDeletions: Boolean(params.confirmDeletions),
        editorContext: params.editorContext || undefined,
      },
    },
  );
  return {
    status: response.status || (params.action === "reject" ? "rejected" : "applied"),
    changes: response.changes,
    message: response.message,
  };
};

export interface StreamAiChatCallbacks {
  onStart?: (data: Record<string, unknown>) => void;
  onMessage?: (content: string, data: Record<string, unknown>) => void;
  onToolStart?: (data: Record<string, unknown>) => void;
  onToolResult?: (data: Record<string, unknown>) => void;
  onToolError?: (data: Record<string, unknown>) => void;
  onProposal?: (proposal: AiProposal) => void;
  onUsage?: (usage: AiUsage) => void;
  onDone?: (data: Record<string, unknown>) => void;
  onError?: (message: string) => void;
  onRetry?: (attempt: number) => void;
  onAbort?: () => void;
}

export interface StreamChatParams extends StreamAiChatCallbacks {
  projectId: string;
  message: string;
  mode: AiMode;
  model?: string;
  conversationId?: string;
  /** Optional; a valid UUID v4 is generated when omitted or malformed. */
  turnId?: string;
  editorContext?: EditorContextPayload | null;
}

const toProposal = (raw: unknown): AiProposal | null => {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const id = typeof value.id === "string" ? value.id : "";
  if (!id) return null;
  return value as unknown as AiProposal;
};

const handleFrame = (
  event: string,
  data: Record<string, unknown>,
  params: StreamChatParams,
): void => {
  switch (event) {
    case "start":
      params.onStart?.(data);
      break;
    case "message": {
      const content = typeof data.content === "string" ? data.content : "";
      if (content) params.onMessage?.(content, data);
      break;
    }
    case "tool_start":
      params.onToolStart?.(data);
      break;
    case "tool_result":
      params.onToolResult?.(data);
      break;
    case "tool_error":
      params.onToolError?.(data);
      break;
    case "proposal_created": {
      const proposal = toProposal(data.proposal);
      if (proposal) params.onProposal?.(proposal);
      break;
    }
    case "usage":
      params.onUsage?.({
        inputTokens: Number(data.inputTokens) || 0,
        outputTokens: Number(data.outputTokens) || 0,
        costUsd: Number(data.costUsd) || 0,
        estimated: Boolean(data.estimated),
      });
      break;
    case "done":
      params.onDone?.(data);
      break;
    case "error":
      params.onError?.(
        (typeof data.message === "string" && data.message) ||
          "AI generation failed.",
      );
      break;
    default:
      // Future server events (e.g. *_created) are intentionally ignored.
      break;
  }
};

/**
 * Streams POST /api/ai/chat over XMLHttpRequest.
 *
 * The backend emits `start`, `message`, `tool_start`, `tool_result`,
 * `tool_error`, `proposal_created`, `usage`, `done`, and `error`. `message`
 * carries the full assistant message rather than token deltas, so callers must
 * replace the assistant content instead of appending it.
 *
 * The backend caches a turn by `turnId`, which makes a single safe retry after
 * a pre-response network failure idempotent.
 */
export const streamAiChat = (params: StreamChatParams): (() => void) => {
  let aborted = false;
  let activeXhr: XMLHttpRequest | null = null;
  const turnId =
    params.turnId && isValidTurnId(params.turnId) ? params.turnId : createTurnId();

  const start = (attempt: number) => {
    const xhr = new XMLHttpRequest();
    activeXhr = xhr;
    let processedLength = 0;
    let buffer = "";
    let receivedAnyEvent = false;

    const consume = (text: string, flush = false) => {
      buffer += text;
      if (flush) buffer += "\n\n";
      const { frames, rest } = splitSseBuffer(buffer);
      buffer = rest;
      for (const frame of frames) {
        receivedAnyEvent = true;
        handleFrame(frame.event, frame.data, params);
      }
    };

    void (async () => {
      const sessionId = await getActiveSessionId();
      if (aborted) return;

      xhr.open("POST", `${getApiBaseUrl()}/api/ai/chat`, true);
      xhr.withCredentials = true;
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.setRequestHeader("Accept", "text/event-stream");
      if (sessionId) {
        xhr.setRequestHeader("Cookie", `session=${sessionId}`);
      }

      xhr.onprogress = () => {
        const next = xhr.responseText.slice(processedLength);
        processedLength = xhr.responseText.length;
        if (next) consume(next);
      };

      xhr.onload = () => {
        const tail = xhr.responseText.slice(processedLength);
        processedLength = xhr.responseText.length;
        if (tail) consume(tail, true);
        else if (buffer.trim()) consume("", true);

        if (xhr.status >= 400) {
          let message = `AI request failed (${xhr.status})`;
          try {
            const parsed = JSON.parse(xhr.responseText) as {
              message?: string;
              conflict?: unknown;
            };
            if (parsed?.message) message = parsed.message;
          } catch {
            /* non-JSON error body */
          }
          params.onError?.(message);
        }
      };

      xhr.onerror = () => {
        if (aborted) return;
        if (attempt === 0 && !receivedAnyEvent) {
          params.onRetry?.(2);
          setTimeout(() => {
            if (!aborted) start(1);
          }, 500);
          return;
        }
        params.onError?.("Network error while streaming the AI response.");
      };

      xhr.onabort = () => {
        if (!aborted) params.onAbort?.();
      };

      xhr.send(
        JSON.stringify({
          projectId: params.projectId,
          message: params.message,
          mode: params.mode,
          model: params.model || undefined,
          conversationId: params.conversationId || undefined,
          turnId,
          editorContext: params.editorContext || undefined,
        }),
      );
    })();
  };

  start(0);

  return () => {
    aborted = true;
    try {
      activeXhr?.abort();
    } catch {
      /* ignore */
    }
  };
};
