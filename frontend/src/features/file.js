import { api } from "../utils/axios";

export const createRootFolder = async ({ projectId, projectName }) => {
  const { data } = await api.post("/api/file/create-root-folder", {
    projectId,
    projectName,
  });
  return data;
};

export const createFolder = async ({ projectId, name, parentId }) => {
  const { data } = await api.post("/api/file/create-folder", {
    projectId,
    name,
    parentId,
  });
  return data;
};

export const createFile = async ({
  projectId,
  name,
  parentId,
  content = "",
  language = "plaintext",
}) => {
  const { data } = await api.post("/api/file/create-file", {
    projectId,
    name,
    parentId,
    content,
    language,
  });
  return data;
};

export const updateFile = async (id, updates) => {
  const { data } = await api.patch(`/api/file/update/${id}`, updates);
  return data;
};

export const deleteFile = async (id, projectId) => {
  const { data } = await api.delete(`/api/file/${id}`, { params: { projectId } });
  return data;
};

export const restoreDeleted = async (batchId, projectId) => {
  const { data } = await api.patch(`/api/file/restore/${batchId}`, null, { params: { projectId } });
  return data;
};

export const deleteProjectFiles = async (projectId) => {
  const { data } = await api.delete(`/api/file/project/${projectId}`);
  return data;
};

export const getFile = async (id, { projectId, signal } = {}) => {
  const { data } = await api.get(`/api/file/${id}`, { params: { projectId }, signal });
  return data;
};

export const getRawFile = async (id, projectId) => {
  const { data } = await api.get(`/api/file/${id}/raw`, {
    params: { projectId },
    responseType: "blob",
  });
  return data;
};

export const getTree = async (projectId) => {
  const { data } = await api.get(`/api/file/tree/${projectId}`);
  return data;
};

export const exportProject = async (projectId) => {
  const { data } = await api.get(`/api/file/export/${projectId}`, { timeout: 60000 });
  return data;
};

export const moveNode = async ({ id, parentId, projectId }) => {
  const { data } = await api.patch("/api/file/move", { id, parentId, projectId });
  return data;
};

export const copyNode = async ({ id, parentId, projectId }) => {
  const { data } = await api.post("/api/file/copy", { id, parentId, projectId });
  return data;
};

export const importFiles = async ({ projectId, parentId, files }) => {
  const { data } = await api.post("/api/file/import", { projectId, parentId, files });
  return data;
};
