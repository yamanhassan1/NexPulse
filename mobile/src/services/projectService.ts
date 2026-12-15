import { apiRequest } from "./apiClient";
import type { Project } from "../types/api";

export const listProjects = (): Promise<Project[]> =>
  apiRequest<Project[]>("/api/project");

export const getStarredProjects = (): Promise<Project[]> =>
  apiRequest<Project[]>("/api/project/starred");

export const getProjectById = (projectId: string): Promise<Project> =>
  apiRequest<Project>(`/api/project/${encodeURIComponent(projectId)}`);

export const createProject = (payload: {
  name: string;
  description?: string;
}): Promise<Project> =>
  apiRequest<Project>("/api/project", {
    method: "POST",
    body: payload,
  });

export const renameProject = (projectId: string, name: string): Promise<Project> =>
  apiRequest<Project>(`/api/project/${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body: { name },
  });

// The web app calls PATCH /api/project/star/:id. The gateway also accepts
// /api/project/:id/star, but mobile keeps the canonical web path.
export const toggleProjectStar = (projectId: string): Promise<Project> =>
  apiRequest<Project>(`/api/project/star/${encodeURIComponent(projectId)}`, {
    method: "PATCH",
  });

export const deleteProject = (projectId: string): Promise<{ message: string }> =>
  apiRequest<{ message: string }>(`/api/project/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
  });
