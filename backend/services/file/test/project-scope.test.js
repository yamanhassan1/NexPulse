import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test, { after } from "node:test";
import File from "../src/models/file.model.js";
import {
  createFile,
  deleteFile,
  getFile,
  getWorkspaceManifest,
  importFiles,
  syncWorkspace,
  updateFile,
} from "../src/controllers/file.controller.js";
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

const withFind = async (implementation, run) => {
  const original = File.find;
  File.find = implementation;
  try {
    await run();
  } finally {
    File.find = original;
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
  const originalAggregate = File.aggregate;
  File.aggregate = async () => [{ bytes: 6, fileCount: 1 }];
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
  const originalFindOneAndUpdate = File.findOneAndUpdate;
  File.findOneAndUpdate = async () => ({
    ...file,
    content: "after",
  });

  try {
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
  } finally {
    File.aggregate = originalAggregate;
    File.findOneAndUpdate = originalFindOneAndUpdate;
  }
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

test("importFiles scopes target folder lookup by user and project", async () => {
  const parentId = "64a000000000000000000004";
  let filter;
  await withFindOne((query) => {
    filter = query;
    return { select: () => ({ lean: async () => null }) };
  }, async () => {
    const res = createResponse();
    await importFiles(
      request({
        body: {
          projectId,
          parentId,
          files: [{ path: "hello.txt", content: "hi" }],
        },
      }),
      res,
    );
    assert.equal(res.statusCode, 404);
  });
  assert.equal(filter._id, parentId);
  assert.equal(filter.owner, userId);
  assert.equal(filter.projectId, projectId);
  assert.equal(filter.type, "folder");
});

test("workspace manifest requires the authenticated owner and project root", async () => {
  let filter;
  await withFind((query) => {
    filter = query;
    return { select: () => ({ lean: async () => [] }) };
  }, async () => {
    const res = createResponse();
    await getWorkspaceManifest(
      request({ params: { projectId } }),
      res,
    );
    assert.equal(res.statusCode, 404);
  });
  assert.equal(filter.projectId, projectId);
  assert.equal(filter.owner, userId);
});

test("createFile rejects an individual file over the configured size limit", async () => {
  const originalLimit = process.env.MAX_FILE_BYTES;
  process.env.MAX_FILE_BYTES = "1024";
  try {
    const res = createResponse();
    await withFindOne((query) => {
      if (query.parentId) return { select: () => ({ lean: async () => ({ _id: query.parentId, type: "folder" }) }) };
      return { select: () => ({ lean: async () => null }) };
    }, async () => {
      await createFile(
        request({
          body: {
            projectId,
            parentId: "64a000000000000000000004",
            name: "large.txt",
            content: "x".repeat(1025),
          },
        }),
        res,
      );
      assert.equal(res.statusCode, 413);
    });
  } finally {
    if (originalLimit === undefined) delete process.env.MAX_FILE_BYTES;
    else process.env.MAX_FILE_BYTES = originalLimit;
  }
});

test("terminal workspace sync rejects traversal before reading project files", async () => {
  let queried = false;
  await withFindOne(() => {
    queried = true;
    return null;
  }, async () => {
    const res = createResponse();
    await syncWorkspace(
      request({
        params: { projectId },
        body: {
          changes: [{
            operation: "write",
            path: "../outside.txt",
            content: "not allowed",
            baseRevision: null,
          }],
        },
      }),
      res,
    );
    assert.equal(res.statusCode, 400);
    assert.equal(queried, false);
  });
});

test("terminal workspace sync reports a revision conflict without overwriting newer content", async () => {
  const rootId = "64a000000000000000000004";
  const current = {
    _id: fileId,
    projectId,
    owner: userId,
    parentId: rootId,
    name: "index.js",
    type: "file",
    encoding: "utf8",
    content: "newer content",
    updatedAt: new Date("2024-01-01T00:00:00.000Z"),
  };
  let updateAttempted = false;
  const originalUpdateOne = File.updateOne;
  File.updateOne = async () => {
    updateAttempted = true;
    return { modifiedCount: 1 };
  };
  try {
    await withFind(
      () => ({ select: () => ({ lean: async () => [{ type: "file", size: 13 }] }) }),
      async () => {
        await withFindOne((query) => {
          if (query.parentId === null) {
            return {
              select: () => ({
                lean: async () => ({ _id: rootId }),
              }),
            };
          }
          return Promise.resolve(current);
        }, async () => {
          const res = createResponse();
          await syncWorkspace(
            request({
              params: { projectId },
              body: {
                changes: [{
                  operation: "write",
                  path: "index.js",
                  content: "stale terminal content",
                  encoding: "utf8",
                  baseRevision: "a".repeat(64),
                }],
              },
            }),
            res,
          );
          assert.equal(res.statusCode, 200);
          assert.equal(res.body.results[0].status, "conflict");
          assert.equal(updateAttempted, false);
          assert.equal(current.content, "newer content");
        });
      },
    );
  } finally {
    File.updateOne = originalUpdateOne;
  }
});
