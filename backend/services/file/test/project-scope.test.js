import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test, { after } from "node:test";
import File from "../src/models/file.model.js";
import { deleteFile, getFile, updateFile } from "../src/controllers/file.controller.js";
import { closeRedis } from "../../../shared/src/redis/redis.js";

const userId = "64a000000000000000000001";
const projectId = "64a000000000000000000002";
const fileId = "64a000000000000000000003";

after(async () => {
  await closeRedis();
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

const withFindOne = async (implementation, run) => {
  const original = File.findOne;
  File.findOne = implementation;
  try {
    await run();
  } finally {
    File.findOne = original;
  }
};

const request = (overrides = {}) => ({
  headers: { "x-user-id": userId },
  params: { id: fileId },
  query: { projectId },
  body: { projectId, content: "updated" },
  ...overrides,
});

test("getFile requires a project id before querying", async () => {
  let queried = false;
  await withFindOne(() => {
    queried = true;
  }, async () => {
    const res = createResponse();
    await getFile(request({ query: {} }), res);
    assert.equal(res.statusCode, 400);
    assert.equal(queried, false);
  });
});

test("getFile scopes file lookup by user and project", async () => {
  let filter;
  await withFindOne((query) => {
    filter = query;
    return { lean: async () => null };
  }, async () => {
    const res = createResponse();
    await getFile(request(), res);
    assert.equal(res.statusCode, 404);
  });
  assert.equal(filter._id, fileId);
  assert.equal(filter.owner, userId);
  assert.equal(filter.projectId, projectId);
});

test("getFile returns the canonical revision for the persisted file identity and content", async () => {
  const rootId = "64a000000000000000000004";
  const file = {
    _id: fileId,
    projectId,
    owner: userId,
    parentId: rootId,
    name: "index.html",
    type: "file",
    encoding: "utf8",
    content: "<h1>Clock</h1>",
  };
  await withFindOne((query) => {
    if (String(query._id) === fileId) return { lean: async () => file };
    return {
      select: () => ({
        lean: async () => ({
          _id: rootId,
          name: "clock",
          parentId: null,
          type: "folder",
        }),
      }),
    };
  }, async () => {
    const res = createResponse();
    await getFile(request(), res);
    const canonicalInput = `nexpulse-source-v1\0${fileId}\0clock/index.html\0${file.content}`;
    assert.equal(res.body.path, "clock/index.html");
    assert.equal(
      res.body.sourceRevision,
      createHash("sha256").update(canonicalInput).digest("hex"),
    );
  });
});

test("updateFile scopes updates by user and project", async () => {
  let filter;
  await withFindOne(async (query) => {
    filter = query;
    return null;
  }, async () => {
    const res = createResponse();
    await updateFile(request(), res);
    assert.equal(res.statusCode, 404);
  });
  assert.equal(filter._id, fileId);
  assert.equal(filter.owner, userId);
  assert.equal(filter.projectId, projectId);
});

test("updateFile rejects an AI update with a stale base revision", async () => {
  const rootId = "64a000000000000000000004";
  let saved = false;
  const file = {
    _id: fileId,
    projectId,
    owner: userId,
    parentId: rootId,
    name: "index.html",
    type: "file",
    encoding: "utf8",
    content: "newer persisted content",
    save: async () => {
      saved = true;
    },
  };
  await withFindOne((query) => {
    if (String(query._id) === fileId) return Promise.resolve(file);
    return {
      select: () => ({
        lean: async () => ({
          _id: rootId,
          name: "clock",
          parentId: null,
          type: "folder",
        }),
      }),
    };
  }, async () => {
    const res = createResponse();
    await updateFile(
      request({
        body: { projectId, content: "proposed content", baseRevision: "stale" },
      }),
      res,
    );
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "FILE_REVISION_CONFLICT");
    assert.equal(saved, false);
  });
});

test("updateFile returns the new canonical revision after a valid conditional update", async () => {
  const rootId = "64a000000000000000000004";
  const file = {
    _id: fileId,
    projectId,
    owner: userId,
    parentId: rootId,
    name: "index.html",
    type: "file",
    encoding: "utf8",
    content: "before",
    async save() {},
  };
  const currentRevision = createHash("sha256")
    .update(`nexpulse-source-v1\0${fileId}\0clock/index.html\0before`)
    .digest("hex");
  await withFindOne((query) => {
    if (String(query._id) === fileId) return Promise.resolve(file);
    return {
      select: () => ({
        lean: async () => ({
          _id: rootId,
          name: "clock",
          parentId: null,
          type: "folder",
        }),
      }),
    };
  }, async () => {
    const res = createResponse();
    await updateFile(
      request({
        body: { projectId, content: "after", baseRevision: currentRevision },
      }),
      res,
    );
    const expectedRevision = createHash("sha256")
      .update(`nexpulse-source-v1\0${fileId}\0clock/index.html\0after`)
      .digest("hex");
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.content, "after");
    assert.equal(res.body.sourceRevision, expectedRevision);
  });
});

test("deleteFile scopes deletion by user and project", async () => {
  let filter;
  await withFindOne((query) => {
    filter = query;
    return { select: () => ({ lean: async () => null }) };
  }, async () => {
    const res = createResponse();
    await deleteFile(request({ query: { projectId } }), res);
    assert.equal(res.statusCode, 404);
  });
  assert.equal(filter._id, fileId);
  assert.equal(filter.owner, userId);
  assert.equal(filter.projectId, projectId);
});
