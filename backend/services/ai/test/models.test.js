import assert from "node:assert/strict";
import test from "node:test";
import axios from "axios";
import { listAiModels, resolveAiModel, AI_MODEL } from "../src/utils/llm.js";

const originalGet = axios.get;
const TEST_KEY = "sk-or-v1-test-key-1234567890abcdef";

const withApiKey = (value, run) => {
  const previous = process.env.OPENROUTER_API_KEY;
  if (value === undefined || value === null) delete process.env.OPENROUTER_API_KEY;
  else process.env.OPENROUTER_API_KEY = value;
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previous;
  }
};

test("models endpoint returns an empty catalog when the provider key is missing", async () => {
  await withApiKey(undefined, async () => {
    const { models } = await listAiModels();
    assert.deepEqual(models, []);
  });
});

test("models endpoint surfaces provider failures to the caller", async () => {
  Object.assign(axios, {
    get: async () => {
      throw new Error("OpenRouter request failed");
    },
  });

  await withApiKey(TEST_KEY, async () => {
    await assert.rejects(() => listAiModels(), /OpenRouter request failed/);
  });

  Object.assign(axios, { get: originalGet });
});

test("models endpoint maps provider entries with safe defaults", async () => {
  const calls = [];
  Object.assign(axios, {
    get: async (url, config) => {
      calls.push({ url, config });
      return {
        data: {
          data: [
            { id: "deepseek/deepseek-chat", name: "DeepSeek Chat", author: "deepseek", context_length: 128000 },
            { id: "openai/gpt-4o-mini" },
          ],
        },
      };
    },
  });

  try {
    const { models } = await withApiKey(TEST_KEY, async () => listAiModels());
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://openrouter.ai/api/v1/models");
    assert.ok(calls[0].config.timeout > 0);
    assert.equal(models.length, 2);
    assert.deepEqual(models[0], {
      id: "deepseek/deepseek-chat",
      name: "DeepSeek Chat",
      provider: "deepseek",
      contextLength: 128000,
    });
    assert.equal(models[1].id, "openai/gpt-4o-mini");
    assert.equal(models[1].name, "openai/gpt-4o-mini");
    assert.equal(models[1].provider, "openrouter");
    assert.equal(models[1].contextLength, null);
  } finally {
    Object.assign(axios, { get: originalGet });
  }
});

test("models endpoint never leaks the provider credential into the response", async () => {
  const secret = "sk-or-v1-super-secret-value-1234567890";
  const { models } = await withApiKey(secret, async () => listAiModels());
  const serialized = JSON.stringify(models);
  assert.ok(!serialized.includes(secret));
  assert.ok(!serialized.includes("apiKey"));
});

test("resolveAiModel falls back to the configured model", () => {
  assert.equal(resolveAiModel(undefined), AI_MODEL);
  assert.equal(typeof resolveAiModel("deepseek/deepseek-chat"), "string");
});