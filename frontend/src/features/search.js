import { api } from "../utils/axios";

export const searchProject = async (projectId, query, options = {}) => {
  const params = { q: query };
  if (options.caseSensitive) params.caseSensitive = "true";
  if (options.wholeWord) params.wholeWord = "true";
  if (options.regex) params.regex = "true";
  if (options.extensions?.trim()) params.extensions = options.extensions.trim();
  if (options.directory?.trim()) params.directory = options.directory.trim();
  if (options.limit) params.limit = options.limit;
  if (options.offset) params.offset = options.offset;
  const { data } = await api.get(`/api/file/search/${projectId}`, {
    params,
    timeout: 30000,
  });
  return data;
};

export const replaceInProject = async (projectId, payload) => {
  const { data } = await api.post(`/api/file/search/${projectId}/replace`, payload, {
    timeout: 60000,
  });
  return data;
};
