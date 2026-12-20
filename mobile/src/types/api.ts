export interface User {
  _id: string;
  name: string;
  email: string;
  avatar?: string;
}

export interface Project {
  _id: string;
  name: string;
  description?: string;
  owner: string;
  isStarred?: boolean;
  starredBy?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export type FileNodeType = "folder" | "file";

export interface FileNode {
  _id: string;
  name: string;
  type: FileNodeType;
  parentId: string | null;
  projectId: string;
  extension?: string;
  language?: string;
  encoding?: "utf8" | "base64";
  size?: number;
  content?: string;
  updatedAt?: string;
  children?: FileNode[];
}

export interface FileDetail extends FileNode {
  content: string;
  path?: string;
  sourceRevision?: string;
}

/**
 * Shape returned by GET /api/ai/models. The AI service proxies OpenRouter's
 * catalogue, which reports `name` (not `label`) and `provider`/`contextLength`.
 */
export interface AiModelOption {
  id: string;
  name: string;
  provider?: string;
  contextLength?: number | null;
  /** Server-authoritative: false when chat validation would reject this ID. */
  available?: boolean;
}

export type AiMode = "ask" | "build" | "agent";

export type AiProposalStatus =
  | "pending"
  | "applying"
  | "applied"
  | "rejecting"
  | "rejected"
  | "rolling_back"
  | "rolled_back"
  | "rollback_failed"
  | "conflict"
  | "failed";

export type AiProposalOperation =
  | "create_file"
  | "create_folder"
  | "update_file"
  | "delete_file"
  | "delete_folder"
  | "restore_file"
  | "move_file";

export interface AiProposalChange {
  operation: AiProposalOperation;
  path: string;
  previousPath?: string;
  fileId?: string;
  /** Unified diff supplied by the AI service for review. */
  diff?: string;
  baseRevision?: string;
  beforeContent?: string;
  afterContent?: string;
}

export interface AiProposal {
  id: string;
  summary?: string;
  status: AiProposalStatus;
  changes: AiProposalChange[];
  expiresAt?: string;
  editorContextPath?: string;
  editorContextFileId?: string;
  editorContextRevision?: string;
}

export interface AiMessage {
  /** Locally-created messages get a client id; server messages do not. */
  id?: string;
  role: "user" | "assistant";
  content: string;
  mode?: AiMode;
  model?: string;
  turnId?: string;
  createdAt?: string;
}

export interface AiConversationSummary {
  id: string;
  title: string;
  mode: AiMode;
  model?: string;
  updatedAt?: string;
}

export interface AiConversationDetail extends AiConversationSummary {
  messages: AiMessage[];
  proposals: AiProposal[];
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  estimated?: boolean;
}

export interface ActivityEvent {
  id: string;
  kind: "project" | "file" | "ai" | "terminal";
  title: string;
  detail: string;
  timestamp: string;
  projectId?: string;
  projectName?: string;
}
