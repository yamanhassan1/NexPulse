import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { getTerminalBaseUrl } from "../constants/config";
import { getActiveSessionId } from "../services/apiClient";
import { parseProjectEvent, type ProjectEvent } from "../utils/projectEvents";
import { listProjects } from "../services/projectService";
import type { ActivityEvent, Project } from "../types/api";

interface RecentFileEntry {
  fileId: string;
  projectId: string;
  projectName: string;
  name: string;
  /** Project-relative path, used for AI editor context. */
  path?: string;
  openedAt: string;
}

export interface FileDraftEntry {
  fileId: string;
  projectId: string;
  fileName: string;
  /** Project-relative path, used for AI editor context. */
  filePath?: string;
  content: string;
  savedContent: string;
  revision?: string;
  language: string;
  updatedAt: number;
}

interface WorkspaceContextValue {
  projects: Project[];
  projectsLoading: boolean;
  projectsError: string | null;
  activeProject: Project | null;
  recentFiles: RecentFileEntry[];
  activity: ActivityEvent[];
  fileDrafts: Record<string, FileDraftEntry>;
  /** Latest cross-client workspace event and a monotonically increasing version. */
  projectEvent: ProjectEvent | null;
  projectEventVersion: number;
  refreshProjects: () => Promise<void>;
  setActiveProject: (project: Project | null) => void;
  recordRecentFile: (entry: Omit<RecentFileEntry, "openedAt">) => void;
  recordActivity: (event: Omit<ActivityEvent, "id" | "timestamp">) => void;
  setFileDraft: (draft: FileDraftEntry) => void;
  clearFileDraft: (projectId: string, fileId: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue>({
  projects: [],
  projectsLoading: false,
  projectsError: null,
  activeProject: null,
  recentFiles: [],
  activity: [],
  fileDrafts: {},
  projectEvent: null,
  projectEventVersion: 0,
  refreshProjects: async () => {},
  setActiveProject: () => {},
  recordRecentFile: () => {},
  recordActivity: () => {},
  setFileDraft: () => {},
  clearFileDraft: () => {},
});

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>([]);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [fileDrafts, setFileDrafts] = useState<Record<string, FileDraftEntry>>({});
  const [projectEvent, setProjectEvent] = useState<ProjectEvent | null>(null);
  const [projectEventVersion, setProjectEventVersion] = useState(0);

  // Live workspace synchronization for the active project. Events carry
  // identifiers only; consumers refresh from authorized gateway endpoints.
  useEffect(() => {
    const projectId = activeProject?._id;
    if (!projectId) return;
    let cancelled = false;
    let socket: Socket | null = null;

    void (async () => {
      const cookieId = await getActiveSessionId();
      if (cancelled) return;
      socket = io(getTerminalBaseUrl(), {
        path: "/socket.io",
        transports: ["websocket", "polling"],
        withCredentials: true,
        extraHeaders: cookieId ? { Cookie: `session=${cookieId}` } : undefined,
        reconnectionAttempts: 5,
      });
      socket.on("connect", () => {
        socket?.emit("project:subscribe", projectId, () => {});
      });
      socket.on("project:event", (payload) => {
        const event = parseProjectEvent(payload);
        if (!event || event.projectId !== projectId) return;
        setProjectEvent(event);
        setProjectEventVersion((version) => version + 1);
      });
    })();

    return () => {
      cancelled = true;
      socket?.disconnect();
      socket = null;
    };
  }, [activeProject?._id]);

  const setFileDraft = useCallback((draft: FileDraftEntry) => {
    const key = `${draft.projectId}:${draft.fileId}`;
    setFileDrafts((prev) => ({ ...prev, [key]: draft }));
  }, []);

  const clearFileDraft = useCallback((projectId: string, fileId: string) => {
    const key = `${projectId}:${fileId}`;
    setFileDrafts((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const recordActivity = useCallback(
    (event: Omit<ActivityEvent, "id" | "timestamp">) => {
      const next: ActivityEvent = {
        ...event,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
      };
      setActivity((prev) => [next, ...prev].slice(0, 60));
    },
    [],
  );

  const recordRecentFile = useCallback(
    (entry: Omit<RecentFileEntry, "openedAt">) => {
      const next: RecentFileEntry = {
        ...entry,
        openedAt: new Date().toISOString(),
      };
      setRecentFiles((prev) =>
        [next, ...prev.filter((item) => item.fileId !== entry.fileId)].slice(0, 12),
      );
    },
    [],
  );

  const refreshProjects = useCallback(async () => {
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const data = await listProjects();
      const sorted = Array.isArray(data)
        ? [...data].sort(
            (a, b) =>
              new Date(b.updatedAt || b.createdAt || 0).getTime() -
              new Date(a.updatedAt || a.createdAt || 0).getTime(),
          )
        : [];
      setProjects(sorted);
      setActiveProject((curr) =>
        curr ? sorted.find((p) => p._id === curr._id) ?? curr : sorted[0] ?? null,
      );
    } catch (error) {
      setProjectsError((error as Error).message || "Failed to load projects.");
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  const value = useMemo(
    () => ({
      projects,
      projectsLoading,
      projectsError,
      activeProject,
      recentFiles,
      activity,
      fileDrafts,
      projectEvent,
      projectEventVersion,
      refreshProjects,
      setActiveProject,
      recordRecentFile,
      recordActivity,
      setFileDraft,
      clearFileDraft,
    }),
    [
      projects,
      projectsLoading,
      projectsError,
      activeProject,
      recentFiles,
      activity,
      fileDrafts,
      projectEvent,
      projectEventVersion,
      refreshProjects,
      recordRecentFile,
      recordActivity,
      setFileDraft,
      clearFileDraft,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
  );
}

export const useWorkspace = () => useContext(WorkspaceContext);
