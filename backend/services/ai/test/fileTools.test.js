import assert from "node:assert/strict";
import test from "node:test";
import axios from "axios";
import AiProposal from "../src/models/aiProposal.model.js";
import { fileTool } from "../src/graph/tools.js";
import { canonicalRevision } from "../src/utils/editorContext.js";

test("Ask mode exposes read-only project tools", () => {
  const names = fileTool({ projectId: "64a000000000000000000002", userId: "64a000000000000000000001" })
    .map((item) => item.name);
  assert.deepEqual(names, ["get_tree", "get_file", "search_project"]);
});

test("Build mode can create proposals but has no direct write tools", () => {
  const names = fileTool({
    projectId: "64a000000000000000000002",
    userId: "64a000000000000000000001",
    mode: "build",
  }).map((item) => item.name);
  assert.deepEqual(names, ["get_tree", "get_file", "search_project", "propose_changes"]);
});

test("Agent mode can plan proposals but has no direct write tools", () => {
  const names = fileTool({
    projectId: "64a000000000000000000002",
    userId: "64a000000000000000000001",
    mode: "agent",
  }).map((item) => item.name);
  assert.deepEqual(names, ["get_tree", "get_file", "search_project", "propose_changes"]);
});

test("project search finds paths and text matches", async () => {
  const originals = { axiosGet: axios.get };
  axios.get = async (url) => {
    if (url.includes("/tree/")) {
      return {
        data: [
          {
            _id: "64a000000000000000000003",
            name: "src",
            type: "folder",
            children: [
              {
                _id: "64a000000000000000000004",
                name: "calculator.js",
                parentId: "64a000000000000000000003",
                type: "file",
                extension: "js",
                language: "javascript",
              },
            ],
          },
        ],
      };
    }
    return {
      data: {
        _id: "64a000000000000000000004",
        name: "calculator.js",
        type: "file",
        encoding: "utf8",
        content: "function calculate() {\n  return 2 + 2;\n}",
      },
    };
  };

  try {
    const tool = fileTool({
      projectId: "64a000000000000000000002",
      userId: "64a000000000000000000001",
      mode: "ask",
    }).find((item) => item.name === "search_project");
    const result = JSON.parse(await tool.invoke({ query: "calculate", extension: "js", limit: 10 }));
    assert.equal(result.success, true);
    assert.equal(result.matches[0].path, "src/calculator.js");
    assert.equal(result.matches[0].textMatches[0].line, 1);
  } finally {
    axios.get = originals.axiosGet;
  }
});

test("get_file resolves a valid project path when the model supplies a stale ID", async () => {
  const projectId = "64a000000000000000000002";
  const userId = "64a000000000000000000001";
  const rootId = "64a000000000000000000003";
  const fileId = "64a000000000000000000004";
  const staleFileId = "64a000000000000000000005";
  const originals = axios.get;
  const requestedUrls = [];

  axios.get = async (url) => {
    requestedUrls.push(url);
    if (url.includes("/tree/")) {
      return {
        data: [
          {
            _id: rootId,
            name: "project",
            type: "folder",
            children: [
              {
                _id: fileId,
                name: "calculator.js",
                parentId: rootId,
                type: "file",
              },
            ],
          },
        ],
      };
    }
    return {
      data: {
        _id: fileId,
        name: "calculator.js",
        parentId: rootId,
        type: "file",
        content: "const value = 2;",
      },
    };
  };

  try {
    const tool = fileTool({ projectId, userId }).find((item) => item.name === "get_file");
    const result = JSON.parse(
      await tool.invoke({ fileId: staleFileId, path: "project/calculator.js" }),
    );

    assert.equal(result.success, true);
    assert.equal(result.file._id, fileId);
    assert.ok(requestedUrls.some((url) => url.endsWith(`/${fileId}`)));
    assert.ok(requestedUrls.every((url) => !url.endsWith(`/${staleFileId}`)));
  } finally {
    axios.get = originals;
  }
});

test("get_file rejects IDs outside the project tree without requesting the file service", async () => {
  const projectId = "64a000000000000000000002";
  const userId = "64a000000000000000000001";
  const rootId = "64a000000000000000000003";
  const staleFileId = "64a000000000000000000005";
  const originals = axios.get;
  let fileReadCount = 0;

  axios.get = async (url) => {
    if (url.includes("/tree/")) {
      return {
        data: [{ _id: rootId, name: "project", type: "folder", children: [] }],
      };
    }
    fileReadCount += 1;
    throw new Error("An ID outside the tree must not be sent to the file service.");
  };

  try {
    const tool = fileTool({ projectId, userId }).find((item) => item.name === "get_file");
    const result = JSON.parse(await tool.invoke({ fileId: staleFileId }));

    assert.equal(result.success, false);
    assert.equal(result.code, "FILE_NOT_FOUND");
    assert.equal(fileReadCount, 0);
  } finally {
    axios.get = originals;
  }
});

test("unsupported modes are rejected by the tool factory", () => {
  assert.throws(
    () =>
      fileTool({
        projectId: "64a000000000000000000002",
        userId: "64a000000000000000000001",
        mode: "unknown",
      }),
    /Unsupported AI mode/,
  );
});

test("Build tool stores a project-scoped proposal without calling file write APIs", async () => {
  const projectId = "64a000000000000000000002";
  const userId = "64a000000000000000000001";
  const rootId = "64a000000000000000000003";
  const fileId = "64a000000000000000000004";
  const conversationId = "64a000000000000000000005";
  const originals = {
    axiosGet: axios.get,
    axiosPost: axios.post,
    axiosPatch: axios.patch,
    axiosDelete: axios.delete,
    proposalCreate: AiProposal.create,
    proposalFindOne: AiProposal.findOne,
  };
  let storedProposal;
  let writes = 0;
  axios.get = async (url) => {
    if (url.includes("/tree/")) {
      return {
        data: [
          {
            _id: rootId,
            name: "project",
            type: "folder",
            children: [
              {
                _id: fileId,
                name: "file.js",
                parentId: rootId,
                type: "file",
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
        parentId: rootId,
        type: "file",
        content: "const value = 1;",
      },
    };
  };
  axios.post = axios.patch = axios.delete = async () => {
    writes += 1;
    throw new Error("Proposal creation must not write files.");
  };
  AiProposal.create = async (proposal) => {
    storedProposal = proposal;
    return { ...proposal, _id: conversationId };
  };

  try {
    const tools = fileTool({
      projectId,
      userId,
      conversationId,
      mode: "build",
      editorContext: {
        filePath: "project/file.js",
        fileId,
        content: "const value = 1;",
        sourceRevision: canonicalRevision({
          fileId,
          filePath: "project/file.js",
          content: "const value = 1;",
        }),
      },
    });
    const proposalTool = tools.find((item) => item.name === "propose_changes");
    const result = JSON.parse(
      await proposalTool.invoke({
        summary: "Update the value",
        changes: [
          {
            operation: "update_file",
            fileId,
            content: "const value = 2;",
          },
        ],
      }),
    );

    assert.equal(result.operation, "proposal_created");
    assert.equal(result.proposal.changes[0].fileId, fileId);
    assert.equal(storedProposal.owner, userId);
    assert.equal(storedProposal.projectId, projectId);
    assert.equal(storedProposal.conversationId, conversationId);
    assert.equal(writes, 0);
  } finally {
    axios.get = originals.axiosGet;
    axios.post = originals.axiosPost;
    axios.patch = originals.axiosPatch;
    axios.delete = originals.axiosDelete;
    AiProposal.create = originals.proposalCreate;
    AiProposal.findOne = originals.proposalFindOne;
  }
});

test("proposal retries reuse the existing proposal for the same conversation turn", async () => {
  const proposalId = "64a000000000000000000006";
  const turnId = "4e4f1308-5cc4-4af4-8dad-06be1ba38996";
  const originals = {
    proposalFindOne: AiProposal.findOne,
    proposalCreate: AiProposal.create,
  };
  let createCalled = false;
  AiProposal.findOne = async () => ({
    _id: proposalId,
    summary: "Existing proposal",
    status: "pending",
    expiresAt: new Date(0),
    editorContextPath: "",
    editorContextFileId: null,
    editorContextRevision: "",
    changes: [],
  });
  AiProposal.create = async () => {
    createCalled = true;
    throw new Error("A retry must not create another proposal.");
  };

  try {
    const tools = fileTool({
      projectId: "64a000000000000000000002",
      userId: "64a000000000000000000001",
      conversationId: "64a000000000000000000005",
      turnId,
      mode: "build",
    });
    const proposalTool = tools.find((item) => item.name === "propose_changes");
    const result = JSON.parse(
      await proposalTool.invoke({
        summary: "Retry",
        changes: [{ operation: "create_file", name: "retry.js", content: "export {};" }],
      }),
    );
    assert.equal(result.proposal.id, proposalId);
    assert.equal(result.proposal.summary, "Existing proposal");
    assert.equal(createCalled, false);
  } finally {
    AiProposal.findOne = originals.proposalFindOne;
    AiProposal.create = originals.proposalCreate;
  }
});
