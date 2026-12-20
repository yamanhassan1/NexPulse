import type { AiModelOption } from "../types/api";

// Pure helpers for the AI workspace. They are kept out of the screen so the
// behavior can be unit-tested without a React Native renderer.

const CATEGORY_HINTS: Array<{ test: RegExp; hint: string }> = [
  {
    test: /insufficient credits|out of credits|quota exceeded/i,
    hint: "The provider account is out of credits - top it up or choose another model, then retry.",
  },
  {
    test: /rate limit|too many requests|\b429\b/i,
    hint: "The provider is rate-limiting requests - wait a moment and retry.",
  },
  {
    test: /unauthorized|invalid api key|authentication|\b401\b|\b403\b/i,
    hint: "The provider rejected the credentials - check the AI provider configuration or sign in again.",
  },
  {
    test: /model\b.*(not found|unavailable|invalid)|no available model|\b404\b/i,
    hint: "That model is not available - choose a different model and retry.",
  },
  {
    test: /network|econnrefused|econnreset|fetch failed|socket hang up/i,
    hint: "The connection to the AI service was interrupted - check your connection and retry.",
  },
  {
    test: /timeout|timed out|etimedout/i,
    hint: "The AI request timed out - retry the request.",
  },
  {
    test: /invalid request|bad request|\b400\b/i,
    hint: "The request was rejected as invalid - adjust the prompt or context and retry.",
  },
  {
    test: /internal server error|overloaded|\b5\d\d\b/i,
    hint: "The AI provider had an internal error - retry in a moment.",
  },
];

/**
 * Turns a raw provider/backend error into a safe, actionable sentence.
 * Raw provider metadata (after "| metadata:") is never shown.
 */
export const cleanAiErrorMessage = (raw: unknown): string => {
  const text = String(raw || "").trim();
  const head = text.split("| metadata:")[0].trim() || "The AI request failed.";
  const category = CATEGORY_HINTS.find((entry) => entry.test.test(text));
  if (!category) return head;
  const title = head.replace(/[.\s]+$/, "");
  return `${title}. ${category.hint}`;
};

/** A catalogue entry is selectable unless the server explicitly says not. */
export const isModelAvailable = (
  model?: Pick<AiModelOption, "available"> | null,
): boolean => Boolean(model) && model?.available !== false;

export const findModel = (
  models: AiModelOption[],
  modelId: string,
): AiModelOption | undefined =>
  modelId ? models.find((model) => model.id === modelId) : undefined;

const EMPTY_RESPONSE_NOTICE =
  "The model returned an empty response. Retry the request or choose a different model.";

/**
 * Decides the assistant bubble content when the stream finishes.
 * Valid streamed text is never overwritten; the legacy "Done" placeholder is
 * never treated as an answer.
 */
export const mergeDoneContent = ({
  existing,
  doneMessage,
  empty,
}: {
  existing?: string;
  doneMessage?: string;
  empty?: boolean;
}): string => {
  const current = String(existing || "").trim();
  if (current) return String(existing);
  const message = String(doneMessage || "").trim();
  if (empty || !message || /^done$/i.test(message)) return EMPTY_RESPONSE_NOTICE;
  return message;
};
