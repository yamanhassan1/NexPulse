import { ChatOpenRouter } from "@langchain/openrouter";
import axios from "axios";

export const AI_MODEL = process.env.AI_MODEL || "deepseek/deepseek-chat";

const MODEL_LIST_CACHE_MS = 10 * 60 * 1000;
let modelListCache = { data: [], fetchedAt: 0 };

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
  }));
  modelListCache = { data: models, fetchedAt: Date.now() };
  return { models };
};

export const resolveAiModel = (modelId) => {
  if (typeof modelId !== "string" || !modelId.trim()) return AI_MODEL;
  const resolved = modelId.trim();
  if (!/^[a-z0-9][a-z0-9._:/-]*$/i.test(resolved) || resolved.length > 200) {
    throw new Error("The requested AI model ID is invalid.");
  }
  return resolved;
};
