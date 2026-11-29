import assert from "node:assert/strict";
import test from "node:test";
import AiConversation from "../src/models/aiConversation.model.js";
import AiProposal from "../src/models/aiProposal.model.js";
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
} from "../src/controllers/conversation.controller.js";

const userId = "64a000000000000000000001";
const projectId = "64a000000000000000000002";
const conversationId = "64a000000000000000000005";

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

const withMocks = async (mocks, run) => {
  const originals = {
    find: AiConversation.find,
    findOne: AiConversation.findOne,
    create: AiConversation.create,
    findOneAndUpdate: AiConversation.findOneAndUpdate,
    deleteOne: AiConversation.deleteOne,
    proposalFind: AiProposal.find,
    proposalExists: AiProposal.exists,
    proposalDeleteMany: AiProposal.deleteMany,
  };
  AiConversation.find = mocks.find || originals.find;
  AiConversation.findOne = mocks.findOne || originals.findOne;
  AiConversation.create = mocks.create || originals.create;
  AiConversation.findOneAndUpdate = mocks.findOneAndUpdate || originals.findOneAndUpdate;
  AiConversation.deleteOne = mocks.deleteOne || originals.deleteOne;
  AiProposal.find = mocks.proposalFind || originals.proposalFind;
  AiProposal.exists = mocks.proposalExists || originals.proposalExists;
  AiProposal.deleteMany = mocks.proposalDeleteMany || originals.proposalDeleteMany;
  try {
    await run();
  } finally {
    AiConversation.find = originals.find;
    AiConversation.findOne = originals.findOne;
    AiConversation.create = originals.create;
    AiConversation.findOneAndUpdate = originals.findOneAndUpdate;
    AiConversation.deleteOne = originals.deleteOne;
    AiProposal.find = originals.proposalFind;
    AiProposal.exists = originals.proposalExists;
    AiProposal.deleteMany = originals.proposalDeleteMany;
  }
};

test("conversation list is scoped to the authenticated user and project", async () => {
  let query;
  const rows = [{ _id: conversationId, title: "Test", mode: "ask", updatedAt: new Date(0) }];
  await withMocks(
    {
      find: (value) => {
        query = value;
        return {
          sort() {
            return this;
          },
            skip() {
              return this;
            },
          limit() {
            return this;
          },
          select: async () => rows,
        };
      },
    },
    async () => {
      const res = createResponse();
      await listConversations(
        { headers: { "x-user-id": userId }, query: { projectId } },
        res,
      );
      assert.equal(res.statusCode, 200);
      assert.deepEqual(query, { owner: userId, projectId });
      assert.equal(res.body.conversations[0].id, conversationId);
      assert.equal(res.body.hasMore, false);
    },
  );
});

test("conversation pagination uses bounded pages and reports more results", async () => {
  let skip;
  let limit;
  const rows = Array.from({ length: 6 }, (_, index) => ({
    _id: `${index}`.padStart(24, "0"),
    title: `Chat ${index}`,
    mode: "ask",
    model: "test-model",
  }));
  await withMocks(
    {
      find: () => ({
        sort() {
          return this;
        },
        skip(value) {
          skip = value;
          return this;
        },
        limit(value) {
          limit = value;
          return this;
        },
        select: async () => rows,
      }),
    },
    async () => {
      const res = createResponse();
      await listConversations(
        {
          headers: { "x-user-id": userId },
          query: { projectId, page: "2", limit: "5" },
        },
        res,
      );
      assert.equal(skip, 5);
      assert.equal(limit, 6);
      assert.equal(res.body.page, 2);
      assert.equal(res.body.hasMore, true);
      assert.equal(res.body.conversations.length, 5);
    },
  );
});

test("invalid conversation modes are rejected before creating a conversation", async () => {
  let created = false;
  await withMocks(
    {
      create: async () => {
        created = true;
      },
    },
    async () => {
      const res = createResponse();
      await createConversation(
        {
          headers: { "x-user-id": userId },
          body: { projectId, mode: "write-anything" },
        },
        res,
      );
      assert.equal(res.statusCode, 400);
      assert.equal(created, false);
    },
  );
});

test("conversation rename is scoped and validates the title", async () => {
  let query;
  await withMocks(
    {
      findOneAndUpdate: async (value, update) => {
        query = { value, update };
        return { _id: conversationId, title: "Renamed" };
      },
    },
    async () => {
      const res = createResponse();
      await renameConversation(
        {
          headers: { "x-user-id": userId },
          params: { conversationId },
          body: { projectId, title: "  Renamed  " },
        },
        res,
      );
      assert.equal(res.statusCode, 200);
      assert.deepEqual(query, {
        value: { _id: conversationId, owner: userId, projectId },
        update: { $set: { title: "Renamed" } },
      });
    },
  );
});

test("conversation deletion removes only the scoped conversation proposals", async () => {
  let proposalQuery;
  let conversationQuery;
  let protectedProposalQuery;
  await withMocks(
    {
      findOne: () => ({ select: async () => ({ _id: conversationId }) }),
      proposalExists: async (query) => {
        protectedProposalQuery = query;
        return null;
      },
      proposalDeleteMany: async (query) => {
        proposalQuery = query;
      },
      deleteOne: async (query) => {
        conversationQuery = query;
      },
    },
    async () => {
      const res = createResponse();
      await deleteConversation(
        {
          headers: { "x-user-id": userId },
          params: { conversationId },
          query: { projectId },
        },
        res,
      );
      assert.equal(res.statusCode, 200);
      assert.deepEqual(protectedProposalQuery, {
        conversationId,
        owner: userId,
        projectId,
        status: { $in: ["applied", "applying", "rolling_back", "rollback_failed"] },
      });
      assert.deepEqual(proposalQuery, { conversationId, owner: userId, projectId });
      assert.deepEqual(conversationQuery, {
        _id: conversationId,
        owner: userId,
        projectId,
      });
    },
  );
});

test("conversation deletion preserves applied proposals needed for rollback", async () => {
  let deleted = false;
  await withMocks(
    {
      findOne: () => ({ select: async () => ({ _id: conversationId }) }),
      proposalExists: async () => true,
      proposalDeleteMany: async () => {
        deleted = true;
      },
      deleteOne: async () => {
        deleted = true;
      },
    },
    async () => {
      const res = createResponse();
      await deleteConversation(
        {
          headers: { "x-user-id": userId },
          params: { conversationId },
          query: { projectId },
        },
        res,
      );
      assert.equal(res.statusCode, 409);
      assert.equal(deleted, false);
    },
  );
});

test("conversation details scope both messages and proposals", async () => {
  let conversationQuery;
  let proposalQuery;
  const conversation = {
    _id: conversationId,
    title: "Test",
    mode: "build",
    messages: [{ role: "user", content: "Build this", mode: "build", createdAt: new Date(0) }],
  };
  await withMocks(
    {
      findOne: async (value) => {
        conversationQuery = value;
        return conversation;
      },
      proposalFind: (value) => {
        proposalQuery = value;
        return {
          sort: async () => [],
        };
      },
    },
    async () => {
      const res = createResponse();
      await getConversation(
        {
          headers: { "x-user-id": userId },
          params: { conversationId },
          query: { projectId },
        },
        res,
      );
      assert.equal(res.statusCode, 200);
      assert.deepEqual(conversationQuery, {
        _id: conversationId,
        owner: userId,
        projectId,
      });
      assert.deepEqual(proposalQuery, {
        conversationId,
        owner: userId,
        projectId,
      });
      assert.equal(res.body.messages[0].content, "Build this");
      assert.deepEqual(res.body.proposals, []);
    },
  );
});
