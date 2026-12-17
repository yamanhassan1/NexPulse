import assert from "node:assert/strict";
import http from "node:http";
import test, { mock } from "node:test";

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });

test("deleteProject notifies the terminal service with internal auth headers", async () => {
  const terminalCalls = [];
  const fileCalls = [];
  const terminal = await listen((req, res) => {
    terminalCalls.push({ method: req.method, url: req.url, headers: req.headers });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  const file = await listen((req, res) => {
    fileCalls.push({ method: req.method, url: req.url, headers: req.headers });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });

  const previousEnv = {
    TERMINAL_SERVICE: process.env.TERMINAL_SERVICE,
    FILE_SERVICE: process.env.FILE_SERVICE,
    INTERNAL_SECRET: process.env.INTERNAL_SECRET,
  };
  process.env.TERMINAL_SERVICE = terminal.url;
  process.env.FILE_SERVICE = file.url;
  process.env.INTERNAL_SECRET = "project-delete-test-secret";

  const { deleteProject } = await import("../src/controllers/project.controller.js");
  const { default: Project } = await import("../src/models/project.model.js");
  const { default: redis } = await import("../../../shared/src/redis/redis.js");

  const userId = "64b7f0c2a1b2c3d4e5f60718";
  const projectId = "64b7f0c2a1b2c3d4e5f60719";

  mock.method(redis, "del", async () => 1);
  mock.method(Project, "findOne", () => ({
    lean: async () => ({ _id: projectId, owner: userId, name: "Demo" }),
  }));
  mock.method(Project, "deleteOne", async () => ({ deletedCount: 1 }));

  const response = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };

  try {
    await deleteProject(
      {
        headers: { "x-user-id": userId },
        params: { id: projectId },
        requestId: "req-project-delete-test",
      },
      response,
    );

    assert.equal(response.statusCode, 200);
    assert.equal(terminalCalls.length, 1);
    assert.equal(
      terminalCalls[0].url,
      `/internal/terminal/projects/${projectId}/sessions`,
    );
    assert.equal(terminalCalls[0].method, "POST");
    assert.equal(terminalCalls[0].headers["x-internal-secret"], "project-delete-test-secret");
    assert.equal(terminalCalls[0].headers["x-user-id"], userId);
    assert.equal(terminalCalls[0].headers["x-request-id"], "req-project-delete-test");
    assert.equal(fileCalls.length, 1);
    assert.equal(fileCalls[0].url, `/project/${projectId}`);
    assert.equal(fileCalls[0].method, "DELETE");
    assert.equal(fileCalls[0].headers["x-internal-secret"], "project-delete-test-secret");
  } finally {
    mock.restoreAll();
    redis.disconnect();
    for (const key of Object.keys(previousEnv)) {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    }
    await Promise.all([
      new Promise((resolve) => terminal.server.close(resolve)),
      new Promise((resolve) => file.server.close(resolve)),
    ]);
  }
});
