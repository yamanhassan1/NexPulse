import { api } from "../utils/axios";

const base = (projectId) => `/api/file/git/${projectId}`;

export const getGitStatus = async (projectId) => {
  const { data } = await api.get(`${base(projectId)}/status`, { timeout: 30000 });
  return data;
};

export const initGitRepo = async (projectId) => {
  const { data } = await api.post(`${base(projectId)}/init`, null, { timeout: 30000 });
  return data;
};

export const stageGitPaths = async (projectId, paths) => {
  const { data } = await api.post(`${base(projectId)}/stage`, { paths }, { timeout: 30000 });
  return data;
};

export const unstageGitPaths = async (projectId, paths) => {
  const { data } = await api.post(`${base(projectId)}/unstage`, { paths }, { timeout: 30000 });
  return data;
};

export const commitGitChanges = async (projectId, message) => {
  const { data } = await api.post(`${base(projectId)}/commit`, { message }, { timeout: 30000 });
  return data;
};

export const getGitHistory = async (projectId) => {
  const { data } = await api.get(`${base(projectId)}/history`, { timeout: 30000 });
  return data;
};

export const getGitBranches = async (projectId) => {
  const { data } = await api.get(`${base(projectId)}/branches`, { timeout: 30000 });
  return data;
};

export const createGitBranch = async (projectId, name) => {
  const { data } = await api.post(`${base(projectId)}/branches`, { name }, { timeout: 30000 });
  return data;
};

export const deleteGitBranch = async (projectId, name) => {
  const { data } = await api.delete(
    `${base(projectId)}/branches/${encodeURIComponent(name)}`,
    { timeout: 30000 },
  );
  return data;
};

export const checkoutGitBranch = async (projectId, branch) => {
  const { data } = await api.post(`${base(projectId)}/checkout`, { branch }, { timeout: 60000 });
  return data;
};

export const mergeGitBranch = async (projectId, branch) => {
  const { data } = await api.post(`${base(projectId)}/merge`, { branch }, { timeout: 60000 });
  return data;
};

export const abortGitMerge = async (projectId) => {
  const { data } = await api.post(`${base(projectId)}/merge/abort`, null, { timeout: 60000 });
  return data;
};

export const resolveGitConflict = async (projectId, filePath, strategy) => {
  const { data } = await api.post(
    `${base(projectId)}/conflicts/resolve`,
    { path: filePath, strategy },
    { timeout: 60000 },
  );
  return data;
};

export const getGitRemotes = async (projectId) => {
  const { data } = await api.get(`${base(projectId)}/remotes`, { timeout: 30000 });
  return data;
};

export const setGitRemote = async (projectId, name, url) => {
  const { data } = await api.post(`${base(projectId)}/remotes`, { name, url }, { timeout: 30000 });
  return data;
};

export const deleteGitRemote = async (projectId, name) => {
  const { data } = await api.delete(`${base(projectId)}/remotes/${encodeURIComponent(name)}`, {
    timeout: 30000,
  });
  return data;
};

export const fetchGitRemote = async (projectId, remote) => {
  const { data } = await api.post(`${base(projectId)}/fetch`, { remote }, { timeout: 120000 });
  return data;
};

export const pushGitRemote = async (projectId, remote) => {
  const { data } = await api.post(`${base(projectId)}/push`, { remote }, { timeout: 120000 });
  return data;
};

export const pullGitRemote = async (projectId, remote) => {
  const { data } = await api.post(`${base(projectId)}/pull`, { remote }, { timeout: 120000 });
  return data;
};

export const getGitDiff = async (projectId, filePath, staged) => {
  const { data } = await api.get(`${base(projectId)}/diff`, {
    params: { path: filePath, staged: staged ? "true" : "false" },
    timeout: 30000,
  });
  return data;
};
