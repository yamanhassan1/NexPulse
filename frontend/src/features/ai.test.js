import assert from "node:assert/strict";
import test from "node:test";
import { chat } from "./ai.js";

test("chat retries an interrupted stream with the same conversation turn ID", async () => {
  const originalFetch = globalThis.fetch;
  const requestBodies = [];
  let attempt = 0;
  globalThis.fetch = async (_url, options) => {
    attempt += 1;
    requestBodies.push(JSON.parse(options.body));
    const body =
      attempt === 1
        ? 'event: start\ndata: {"conversationId":"conversation"}\n\n'
        : 'event: done\ndata: {"success":true,"message":"Complete"}\n\n';
    return new Response(body, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  };

  try {
    const events = [];
    for await (const event of chat({
      projectId: "project",
      conversationId: "conversation",
      turnId: "stable-turn-id",
      message: "Help me",
    })) {
      events.push(event.event);
    }

    assert.deepEqual(events, ["start", "retry", "done"]);
    assert.equal(requestBodies.length, 2);
    assert.deepEqual(requestBodies[0], requestBodies[1]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("chat sends the selected model with the conversation turn", async () => {
  const originalFetch = globalThis.fetch;
  const requestBodies = [];
  globalThis.fetch = async (_url, options) => {
    requestBodies.push(JSON.parse(options.body));
    return new Response('event: done\ndata: {"success":true,"message":"Complete"}\n\n', {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  };

  try {
    const events = [];
    for await (const item of chat({
      projectId: "project",
      conversationId: "conversation",
      turnId: "stable-turn-id",
      message: "Help me",
      mode: "build",
      model: "openrouter/deepseek/deepseek-v3",
    })) {
      events.push(item.event);
    }

    assert.equal(requestBodies.length, 1);
    assert.equal(requestBodies[0].model, "openrouter/deepseek/deepseek-v3");
    assert.equal(requestBodies[0].mode, "build");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("chat defaults the model when no model is selected", async () => {
  const originalFetch = globalThis.fetch;
  const requestBodies = [];
  globalThis.fetch = async (_url, options) => {
    requestBodies.push(JSON.parse(options.body));
    return new Response('event: done\ndata: {"success":true,"message":"Complete"}\n\n', {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  };

  try {
    const events = [];
    for await (const item of chat({
      projectId: "project",
      conversationId: "conversation",
      turnId: "stable-turn-id",
      message: "Help me",
    })) {
      events.push(item.event);
    }

    assert.equal(requestBodies.length, 1);
    assert.equal(requestBodies[0].model, "");
  } finally {
    globalThis.fetch = originalFetch;
  }
});