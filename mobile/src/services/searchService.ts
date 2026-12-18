// Project-wide search client. The gateway authorizes the request and the file
// service enforces project ownership before scanning anything.
import { apiRequest } from "./apiClient";

export interface ProjectSearchMatch {
  fileId: string;
  path: string;
  language: string;
  line: number;
  column: number;
  text: string;
  match: string;
}

export interface ProjectSearchResponse {
  results: ProjectSearchMatch[];
  total: number;
  truncated: boolean;
  scannedFiles: number;
  limit: number;
  offset: number;
}

export interface ProjectSearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
  extensions?: string;
  directory?: string;
  limit?: number;
  offset?: number;
}

export interface ProjectReplacePayload extends ProjectSearchOptions {
  q: string;
  replacement: string;
  mode: "one" | "all";
  fileId?: string;
  line?: number;
  column?: number;
  matchText?: string;
}

export interface ProjectReplaceResponse {
  replaced: number;
  files: { fileId: string; path?: string; replacements: number }[];
  truncated?: boolean;
}

export const searchProjectFiles = async (
  projectId: string,
  query: string,
  options: ProjectSearchOptions = {},
): Promise<ProjectSearchResponse> => {
  const params = new URLSearchParams({ q: query });
  if (options.caseSensitive) params.set("caseSensitive", "true");
  if (options.wholeWord) params.set("wholeWord", "true");
  if (options.regex) params.set("regex", "true");
  if (options.extensions?.trim()) params.set("extensions", options.extensions.trim());
  if (options.directory?.trim()) params.set("directory", options.directory.trim());
  if (options.limit) params.set("limit", String(options.limit));
  if (options.offset) params.set("offset", String(options.offset));
  return apiRequest<ProjectSearchResponse>(
    `/api/file/search/${projectId}?${params.toString()}`,
  );
};

export const replaceInProject = (
  projectId: string,
  payload: ProjectReplacePayload,
): Promise<ProjectReplaceResponse> =>
  apiRequest<ProjectReplaceResponse>(`/api/file/search/${projectId}/replace`, {
    method: "POST",
    body: payload,
  });
