import { after, test } from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import { chat } from "../src/controllers/ai.controller.js";
import redis from "../../../shared/src/redis/redis.js";

after(() => {
  redis.disconnect();
});

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("chat rejects a model that is not in the provider catalog", async () => {
  const previousKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "test-openrouter-key";
  const originals = { axiosGet: axios.get };
  Object.assign(axios, {
    get: async () => ({
      data: {
        data: [
          { id: "deepseek/deepseek-chat", name: "DeepSeek Chat", author: "deepseek", context_length: 128000 },
        ],
      },
    }),
  });

  try {
    const res = createResponse();
    await chat({
      requestId: "test-request",
      headers: { "x-user-id": "64a000000000000000000001" },
      body: {
        projectId: "64a000000000000000000002",
        message: "Help me",
        mode: "ask",
        model: "openrouter/deepseek/deepseek-v4",
      },
    }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "The requested AI model is not available.");
  } finally {
    if (previousKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previousKey;
    Object.assign(axios, { get: originals.axiosGet });
  }
});

test("chat rejects a model ID that fails the shared validation rule", async () => {
  const res = createResponse();
  await chat({
    requestId: "test-request",
    headers: { "x-user-id": "64a000000000000000000001" },
    body: {
      projectId: "64a000000000000000000002",
      message: "Help me",
      mode: "ask",
      model: "~google/gemini-helium-latest",
    },
  }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "The requested AI model ID is invalid.");
});

test("chat returns 413 before provider catalog lookup for oversized messages", async () => {
  const originals = { axiosGet: axios.get };
  let providerLookupCalled = false;
  axios.get = async () => {
    providerLookupCalled = true;
    throw new Error("provider lookup should not run");
  };

  try {
    const res = createResponse();
    await chat({
      requestId: "test-request",
      headers: { "x-user-id": "64a000000000000000000001" },
      body: {
        projectId: "64a000000000000000000002",
        message: "x".repeat(4001),
        mode: "build",
        model: "deepseek/deepseek-chat",
      },
    }, res);
    assert.equal(res.statusCode, 413);
    assert.equal(providerLookupCalled, false);
  } finally {
    axios.get = originals.axiosGet;
  }
});