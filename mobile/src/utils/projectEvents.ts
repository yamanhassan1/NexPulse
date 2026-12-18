// Cross-client workspace event helpers (pure, unit-testable).

export interface ProjectEvent {
  projectId: string;
  type: string;
  at?: string;
}

export const parseProjectEvent = (raw: unknown): ProjectEvent | null => {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const projectId = typeof value.projectId === "string" ? value.projectId : "";
  if (!/^[0-9a-f]{24}$/i.test(projectId)) return null;
  return {
    projectId,
    type: typeof value.type === "string" ? value.type : "file:changed",
    at: typeof value.at === "string" ? value.at : "",
  };
};

export type RemoteChangeAction = "ignore" | "reload" | "conflict";

/**
 * Decides what an open editor should do after a remote change notification:
 * reload when clean, warn (never overwrite) when there are unsaved edits.
 */
export const remoteChangeAction = ({
  serverRevision,
  localRevision,
  dirty,
}: {
  serverRevision?: string | null;
  localRevision?: string | null;
  dirty: boolean;
}): RemoteChangeAction => {
  if (!serverRevision || !localRevision || serverRevision === localRevision) {
    return "ignore";
  }
  return dirty ? "conflict" : "reload";
};
