import assert from "node:assert/strict";
import test from "node:test";
import axios from "axios";
import AiProposal from "../src/models/aiProposal.model.js";
import { approveProposal } from "../src/controllers/proposal.controller.js";
import { canonicalRevision } from "../src/utils/editorContext.js";

const userId = "64a000000000000000000001";
const projectId = "64a000000000000000000002";
const rootId = "64a000000000000000000003";
const fileId = "64a000000000000000000004";
const proposalId = "64a000000000000000000005";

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

const runWithMocks = async (mocks, run) => {
  const originals = {
    findOne: AiProposal.findOne,
    findOneAndUpdate: AiProposal.findOneAndUpdate,
    axiosGet: axios.get,
    axiosPost: axios.post,
    axiosPatch: axios.patch,
    axiosDelete: axios.delete,
  };
  Object.assign(AiProposal, {
    findOne: mocks.findOne || originals.findOne,
    findOneAndUpdate: mocks.findOneAndUpdate || originals.findOneAndUpdate,
  });
  Object.assign(axios, {
    get: mocks.axiosGet || originals.axiosGet,
    post: mocks.axiosPost || originals.axiosPost,
    patch: mocks.axiosPatch || originals.axiosPatch,
    delete: mocks.axiosDelete || originals.axiosDelete,
  });
  try {
    await run();
  } finally {
    AiProposal.findOne = originals.findOne;
    AiProposal.findOneAndUpdate = originals.findOneAndUpdate;
    Object.assign(axios, {
      get: originals.axiosGet,
      post: originals.axiosPost,
      patch: originals.axiosPatch,
      delete: originals.axiosDelete,
    });
  }
};

test("deletion proposals require explicit confirmation before applying", async () => {
  let transitioned = false;
  await runWithMocks(
    {
      findOne: async () => ({ changes: [{ operation: "delete_file" }] }),
      findOneAndUpdate: async () => {
        transitioned = true;
      },
    },
    async () => {
      const res = createResponse();
      await approveProposal(
        {
          headers: { "x-user-id": userId },
          params: { proposalId },
          body: { projectId },
        },
        res,
      );
      assert.equal(res.statusCode, 400);
      assert.equal(transitioned, false);
    },
  );
});

test("approval refuses a changed active editor buffer", async () => {
  const proposal = {
    _id: proposalId,
    owner: userId,
    projectId,
    editorContextPath: "project/file.js",
    editorContextFileId: fileId,
    editorContextRevision: canonicalRevision({
      fileId,
      filePath: "project/file.js",
      content: "original buffer",
    }),
    changes: [{ operation: "update_file" }],
    status: "pending",
    save: async () => {},
  };
  let transitionCalled = false;

  await runWithMocks(
    {
      findOne: async () => proposal,
      findOneAndUpdate: async () => {
        transitionCalled = true;
      },
    },
    async () => {
      const res = createResponse();
      await approveProposal(
        {
          headers: { "x-user-id": userId },
          params: { proposalId },
          body: {
            projectId,
            editorContext: {
              fileId,
              filePath: "project/file.js",
              content: "changed buffer",
              sourceRevision: canonicalRevision({
                fileId,
                filePath: "project/file.js",
                content: "changed buffer",
              }),
            },
          },
        },
        res,
      );
      assert.equal(res.statusCode, 409);
      assert.equal(res.body.status, "conflict");
    },
  );
  assert.equal(transitionCalled, false);
});

test("approval refuses stale file revisions without making a file-service write", async () => {
  const originalContent = "const value = 'before';";
  const changedContent = "const value = 'someone else changed this';";
  const proposal = {
    _id: proposalId,
    owner: userId,
    projectId,
    status: "applying",
    changes: [
      {
        operation: "update_file",
        fileId,
        parentId: rootId,
        path: "project/file.js",
        previousPath: "project/file.js",
        beforeName: "file.js",
        name: "file.js",
        baseRevision: canonicalRevision({
          fileId,
          filePath: "project/file.js",
          content: originalContent,
        }),
      },
    ],
    appliedChanges: [],
    save: async () => {},
  };
  let writeCalled = false;
  let claimFilter;

  await runWithMocks(
    {
      findOne: async () => proposal,
      findOneAndUpdate: async (filter) => {
        claimFilter = filter;
        return proposal;
      },
      axiosGet: async (url) => {
        if (url.includes("/tree/")) {
          return {
            data: [
              {
                _id: rootId,
                name: "project",
                type: "folder",
                parentId: null,
                children: [
                  {
                    _id: fileId,
                    name: "file.js",
                    type: "file",
                    parentId: rootId,
                    children: [],
                  },
                ],
              },
            ],
          };
        }
        return {
          data: {
            _id: fileId,
            name: "file.js",
            type: "file",
            parentId: rootId,
            content: changedContent,
          },
        };
      },
      axiosPost: async () => {
        writeCalled = true;
        throw new Error("Unexpected file-service write");
      },
      axiosPatch: async () => {
        writeCalled = true;
        throw new Error("Unexpected file-service write");
      },
      axiosDelete: async () => {
        writeCalled = true;
        throw new Error("Unexpected file-service write");
      },
    },
    async () => {
      const res = createResponse();
      await approveProposal(
        {
          headers: { "x-user-id": userId },
          params: { proposalId },
          body: { projectId },
        },
        res,
      );
      assert.equal(res.statusCode, 409);
      assert.equal(res.body.status, "conflict");
    },
  );

  assert.equal(claimFilter.owner, userId);
  assert.equal(claimFilter.projectId, projectId);
  assert.equal(writeCalled, false);
});
