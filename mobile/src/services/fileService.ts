import { apiRequest } from "./apiClient";
import type { FileDetail, FileNode } from "../types/api";

export interface ExportFileEntry {
  path: string;
  content: string;
  encoding?: "utf8" | "base64";
  contentType?: string;
  size?: number;
}

export interface ExportProjectResponse {
  project: string;
  files: ExportFileEntry[];
}

export interface ImportFileEntry {
  path: string;
  content: string;
  encoding?: "utf8" | "base64";
  contentType?: string;
}

export interface ImportFilesResponse {
  created: number;
  updated: number;
  skipped: number;
  message?: string;
}

export const getFileTree = (projectId: string): Promise<FileNode[]> =>
  apiRequest<FileNode[]>(`/api/file/tree/${encodeURIComponent(projectId)}`);

export const getFileContent = (
  fileId: string,
  projectId: string,
  signal?: AbortSignal,
): Promise<FileDetail> =>
  apiRequest<FileDetail>(
    `/api/file/${encodeURIComponent(fileId)}?projectId=${encodeURIComponent(projectId)}`,
    { signal },
  );

export const getRawFileText = (
  fileId: string,
  projectId: string,
  signal?: AbortSignal,
): Promise<string> =>
  apiRequest<string>(
    `/api/file/${encodeURIComponent(fileId)}/raw?projectId=${encodeURIComponent(projectId)}`,
    { signal, responseType: "text" },
  );

export const createRootFolder = (payload: {
  projectId: string;
  projectName: string;
}): Promise<FileNode> =>
  apiRequest<FileNode>("/api/file/create-root-folder", {
    method: "POST",
    body: payload,
  });

export const createFileNode = (payload: {
  projectId: string;
  name: string;
  parentId: string;
  content?: string;
  language?: string;
  encoding?: "utf8" | "base64";
  contentType?: string;
}): Promise<FileNode> =>
  apiRequest<FileNode>("/api/file/create-file", {
    method: "POST",
    body: payload,
  });

export const createFolderNode = (payload: {
  projectId: string;
  name: string;
  parentId: string;
}): Promise<FileNode> =>
  apiRequest<FileNode>("/api/file/create-folder", {
    method: "POST",
    body: payload,
  });

export const updateFileNode = (
  fileId: string,
  payload: {
    projectId: string;
    name?: string;
    content?: string;
    language?: string;
    baseRevision?: string;
  },
): Promise<FileDetail> =>
  apiRequest<FileDetail>(`/api/file/update/${encodeURIComponent(fileId)}`, {
    method: "PATCH",
    body: payload,
  });

export const deleteFileNode = (
  fileId: string,
  projectId: string,
): Promise<{ message?: string; deletedCount?: number; batchId?: string }> =>
  apiRequest<{ message?: string; deletedCount?: number; batchId?: string }>(
    `/api/file/${encodeURIComponent(fileId)}?projectId=${encodeURIComponent(projectId)}`,
    { method: "DELETE" },
  );

export const restoreDeleted = (
  batchId: string,
  projectId: string,
): Promise<{ message?: string; restoredCount?: number }> =>
  apiRequest<{ message?: string; restoredCount?: number }>(
    `/api/file/restore/${encodeURIComponent(batchId)}?projectId=${encodeURIComponent(projectId)}`,
    { method: "PATCH" },
  );

export const deleteProjectFiles = (
  projectId: string,
): Promise<{ message?: string }> =>
  apiRequest<{ message?: string }>(
    `/api/file/project/${encodeURIComponent(projectId)}`,
    { method: "DELETE" },
  );

export const exportProject = (
  projectId: string,
): Promise<ExportProjectResponse> =>
  apiRequest<ExportProjectResponse>(
    `/api/file/export/${encodeURIComponent(projectId)}`,
    { timeoutMs: 60000 },
  );

export const moveNode = (payload: {
  id: string;
  parentId: string;
  projectId: string;
}): Promise<FileNode> =>
  apiRequest<FileNode>("/api/file/move", { method: "PATCH", body: payload });

export const copyNode = (payload: {
  id: string;
  parentId: string;
  projectId: string;
}): Promise<FileNode> =>
  apiRequest<FileNode>("/api/file/copy", { method: "POST", body: payload });

export const importFiles = (payload: {
  projectId: string;
  parentId?: string;
  files: ImportFileEntry[];
}): Promise<ImportFilesResponse> =>
  apiRequest<ImportFilesResponse>("/api/file/import", {
    method: "POST",
    body: payload,
    timeoutMs: 60000,
  });
