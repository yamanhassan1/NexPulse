import { ChatOpenRouter } from "@langchain/openrouter";
import axios from "axios";

export const AI_MODEL = process.env.AI_MODEL || "deepseek/deepseek-chat";

const MODEL_LIST_CACHE_MS = 10 * 60 * 1000;
let modelListCache = { data: [], fetchedAt: 0 };

// One rule for both the catalogue and chat validation, so the mobile selector
// can never enable a model ID that the server would reject later.
const MODEL_ID_RE = /^[a-z0-9][a-z0-9._:/-]*$/i;
const MAX_MODEL_ID_LENGTH = 200;

export const isSelectableModelId = (modelId) =>
  typeof modelId === "string" &&
  modelId.trim().length > 0 &&
  modelId.trim().length <= MAX_MODEL_ID_LENGTH &&
  MODEL_ID_RE.test(modelId.trim());

export const createLlm = (model = AI_MODEL) => {
  const resolvedModel = resolveAiModel(model);
  if (!process.env.OPENROUTER_API_KEY) {
    throw new Error("The OpenRouter API key is not configured.");
  }
  return new ChatOpenRouter({
    model: resolvedModel,
    temperature: 0,
    maxTokens: 4096,
    maxRetries: 0,
  });
};

export const listAiModels = async () => {
  if (Date.now() - modelListCache.fetchedAt < MODEL_LIST_CACHE_MS) {
    return { models: modelListCache.data };
  }
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return { models: [] };
  }
  const response = await axios.get("https://openrouter.ai/api/v1/models", {
    headers: { Authorization: `Bearer ${apiKey}` },
    timeout: 15000,
  });
  const models = (response.data?.data || []).map((entry) => ({
    id: entry.id,
    name: entry.name || entry.id,
    provider: entry.author || "openrouter",
    contextLength: entry.context_length ?? entry.contextLength ?? null,
    // Server-authoritative: the client must only enable selectable IDs.
    available: isSelectableModelId(entry.id),
  }));
  modelListCache = { data: models, fetchedAt: Date.now() };
  return { models };
};

export const resolveAiModel = (modelId) => {
  if (typeof modelId !== "string" || !modelId.trim()) return AI_MODEL;
  const resolved = modelId.trim();
  if (!isSelectableModelId(resolved)) {
    throw new Error("The requested AI model ID is invalid.");
  }
  return resolved;
};
