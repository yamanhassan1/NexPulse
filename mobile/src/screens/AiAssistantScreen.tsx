import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import { SafeAreaView } from "react-native-safe-area-context";
import { EmptyState } from "../components/EmptyState";
import { ScreenHeader } from "../components/ScreenHeader";
import { KeyboardAwareComposer } from "../components/KeyboardAwareComposer";
import { Icon } from "../components/icons";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import {
  createAiConversation,
  deleteAiConversation,
  getAiConversation,
  listAiConversations,
  listAiModels,
  renameAiConversation,
  streamAiChat,
  submitProposalAction,
  type EditorContextPayload,
} from "../services/aiService";
import { ApiError } from "../services/apiClient";
import {
  PREF_KEYS,
  readAiDefaultMode,
  readAiDefaultModel,
  readJsonPreference,
  writeJsonPreference,
  writeStringPreference,
} from "../services/preferences";
import { FONTS, ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { parseMessageSegments } from "../utils/codeUtils";
import { buildEditorContext } from "../utils/editorContext";
import { detectAiMode } from "../utils/aiModeDetection";
import type {
  AiConversationDetail,
  AiConversationSummary,
  AiMessage,
  AiMode,
  AiModelOption,
  AiProposal,
  AiProposalStatus,
  AiUsage,
} from "../types/api";

interface Props {
  projectId?: string;
  projectName?: string;
  activeFileId?: string;
}

interface AiRouteParams {
  projectId?: string;
  projectName?: string;
  activeFileId?: string;
  filePath?: string;
  fileContent?: string;
  selection?: { start: number; end: number };
  cursorOffset?: number;
}

const MODES: { id: AiMode; label: string; hint: string }[] = [
  { id: "ask", label: "Ask", hint: "Read-only answers & explanations" },
  { id: "build", label: "Build", hint: "Propose code & file edits" },
  { id: "agent", label: "Agent", hint: "Multi-step workspace tasks" },
];

const MODE_HINTS: Record<AiMode, string> = {
  ask: "Ask a question about your project...",
  build: "Describe the changes you want to make...",
  agent: "Give the agent a task to investigate and complete...",
};

// Contextual actions for the selection/file already attached to the request.
// They fill the composer (never auto-send) so the user reviews the prompt.
const QUICK_ACTIONS: {
  id: string;
  label: string;
  mode: AiMode;
  prompt: (subject: string) => string;
}[] = [
  { id: "explain", label: "Explain", mode: "ask", prompt: (subject) => `Explain ${subject}.` },
  { id: "refactor", label: "Refactor", mode: "build", prompt: (subject) => `Refactor ${subject} for clarity without changing behavior.` },
  { id: "fix", label: "Fix", mode: "build", prompt: (subject) => `Find and fix bugs in ${subject}.` },
  { id: "tests", label: "Tests", mode: "build", prompt: (subject) => `Generate tests for ${subject}.` },
  { id: "docs", label: "Docs", mode: "build", prompt: (subject) => `Add documentation to ${subject}.` },
  { id: "optimize", label: "Optimize", mode: "build", prompt: (subject) => `Optimize ${subject} for performance and readability.` },
];

const STATUS_META: Record<
  AiProposalStatus,
  { label: string; tone: "accent" | "success" | "warning" | "danger" | "muted" }
> = {
  pending: { label: "Awaiting review", tone: "accent" },
  applying: { label: "Applying...", tone: "accent" },
  applied: { label: "Applied", tone: "success" },
  rejecting: { label: "Rejecting...", tone: "muted" },
  rejected: { label: "Rejected", tone: "muted" },
  rolling_back: { label: "Rolling back...", tone: "warning" },
  rolled_back: { label: "Rolled back", tone: "muted" },
  rollback_failed: { label: "Rollback failed", tone: "danger" },
  conflict: { label: "Conflict", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
};

const OPERATION_LABEL: Record<string, string> = {
  create_file: "Create",
  create_folder: "Folder",
  update_file: "Update",
  delete_file: "Delete",
  delete_folder: "Delete",
  restore_file: "Restore",
  move_file: "Move",
};

const diffStats = (diff = ""): { added: number; removed: number } => {
  let added = 0;
  let removed = 0;
  for (const line of String(diff).split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) added += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) removed += 1;
  }
  return { added, removed };
};

const isFreeModel = (model: AiModelOption): boolean => model.id.endsWith(":free");

const isCodingModel = (model: AiModelOption): boolean =>
  /(coder|coding|codex|devstral|starcoder|swe)/i.test(`${model.id} ${model.name}`);

const isReasoningModel = (model: AiModelOption): boolean =>
  /(reason|thinking|deepseek-r1|\br1\b|\bo1\b|\bo3\b|\bo4\b|qwq)/i.test(
    `${model.id} ${model.name}`,
  );

const formatCost = (cost: number): string => {
  if (!Number.isFinite(cost) || cost <= 0) return "$0.0000";
  if (cost < 0.01) return `$${cost.toFixed(4)}`;
  return `$${cost.toFixed(3)}`;
};

type ModelFilter = "all" | "free" | "favorites" | "recents" | "coding" | "reasoning";

interface ActivityEntry {
  id: string;
  message: string;
  tone: "accent" | "success" | "danger" | "muted";
}

export function AiAssistantScreen({ projectId, projectName, activeFileId }: Props) {
  const { palette } = useTheme();
  const {
    activeProject,
    fileDrafts,
    clearFileDraft,
    refreshProjects,
    recordActivity,
  } = useWorkspace();
  const navigation = useNavigation<{
    canGoBack: () => boolean;
    goBack: () => void;
    navigate: (name: string, params?: object) => void;
  }>();
  const route = useRoute<RouteProp<Record<string, AiRouteParams>, string>>();

  const targetProjectId =
    projectId || route.params?.projectId || activeProject?._id || "";
  const targetProjectName =
    projectName || route.params?.projectName || activeProject?.name || "Workspace";
  const targetFileId = activeFileId || route.params?.activeFileId || "";
  const handleGoBack = navigation.canGoBack() ? () => navigation.goBack() : undefined;

  const [models, setModels] = useState<AiModelOption[]>([]);
  const [modelFavorites, setModelFavorites] = useState<string[]>([]);
  const [modelRecents, setModelRecents] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [manualMode, setManualMode] = useState<AiMode | null>(null);
  const [conversations, setConversations] = useState<AiConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState("");
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [proposals, setProposals] = useState<AiProposal[]>([]);
  const [usage, setUsage] = useState<AiUsage | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [contextAttached, setContextAttached] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<AiConversationSummary | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [proposalBusyId, setProposalBusyId] = useState<string | null>(null);
  const [deleteConfirmations, setDeleteConfirmations] = useState<Record<string, boolean>>({});
  const [expandedChanges, setExpandedChanges] = useState<Record<string, boolean>>({});
  const [modelSearch, setModelSearch] = useState("");
  const [modelFilter, setModelFilter] = useState<ModelFilter>("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [hasMoreConversations, setHasMoreConversations] = useState(false);
  const [conversationPage, setConversationPage] = useState(1);
  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false);

  const abortStreamRef = useRef<(() => void) | null>(null);
  const listRef = useRef<FlatList<AiMessage>>(null);

  const detectedMode = useMemo(() => detectAiMode(input), [input]);
  const mode: AiMode = manualMode ?? detectedMode;

  const activeDraft = targetFileId
    ? fileDrafts[`${targetProjectId}:${targetFileId}`]
    : undefined;
  const contextFilePath =
    route.params?.filePath || activeDraft?.filePath || "";
  const contextContent = activeDraft?.content ?? route.params?.fileContent;

  const contextLabel = useMemo(() => {
    if (route.params?.selection) return "the selected code";
    if (contextFilePath) return contextFilePath;
    return "the current code";
  }, [route.params?.selection, contextFilePath]);
  const editorContext = useMemo<EditorContextPayload | null>(
    () =>
      buildEditorContext({
        fileId: targetFileId,
        filePath: contextFilePath,
        content: contextContent,
        selection: route.params?.selection || null,
        cursorOffset: route.params?.cursorOffset ?? null,
        dirty: Boolean(activeDraft && activeDraft.content !== activeDraft.savedContent),
      }),
    [
      targetFileId,
      contextFilePath,
      contextContent,
      route.params?.selection,
      route.params?.cursorOffset,
      activeDraft,
    ],
  );

  const dirtyFileIds = useMemo(() => {
    const ids = new Set<string>();
    for (const draft of Object.values(fileDrafts)) {
      if (draft.content !== draft.savedContent) ids.add(draft.fileId);
    }
    return ids;
  }, [fileDrafts]);

  const providers = useMemo(() => {
    const set = new Set<string>();
    for (const model of models) {
      if (model.provider) set.add(model.provider);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [models]);

  const filteredModels = useMemo(() => {
    const needle = modelSearch.trim().toLowerCase();
    return models.filter((model) => {
      if (providerFilter !== "all" && model.provider !== providerFilter) return false;
      if (modelFilter === "free" && !isFreeModel(model)) return false;
      if (modelFilter === "favorites" && !modelFavorites.includes(model.id)) return false;
      if (modelFilter === "recents" && !modelRecents.includes(model.id)) return false;
      if (modelFilter === "coding" && !isCodingModel(model)) return false;
      if (modelFilter === "reasoning" && !isReasoningModel(model)) return false;
      if (!needle) return true;
      return `${model.name} ${model.id} ${model.provider || ""}`
        .toLowerCase()
        .includes(needle);
    });
  }, [models, modelSearch, modelFilter, providerFilter, modelFavorites, modelRecents]);

  const selectedModelLabel = useMemo(
    () => models.find((model) => model.id === selectedModel)?.name || "Default model",
    [models, selectedModel],
  );

  const rememberModel = useCallback((id: string) => {
    setModelRecents((current) => {
      const next = [id, ...current.filter((item) => item !== id)].slice(0, 8);
      void writeJsonPreference(PREF_KEYS.modelRecents, next);
      return next;
    });
  }, []);

  const loadConversation = useCallback(
    async (conversationId: string) => {
      const detail: AiConversationDetail = await getAiConversation(
        conversationId,
        targetProjectId,
      );
      setActiveConvId(detail.id);
      setMessages(detail.messages || []);
      setProposals(detail.proposals || []);
      setManualMode(detail.mode || null);
      if (detail.model) setSelectedModel(detail.model);
      setDeleteConfirmations({});
      setError(null);
    },
    [targetProjectId],
  );

  const loadBootstrap = useCallback(async () => {
    if (!targetProjectId) return;
    setLoading(true);
    setError(null);
    try {
      const [modelsRes, convsRes, favorites, recents, defaultModel, defaultMode] =
        await Promise.all([
          listAiModels().catch(() => ({ models: [] as AiModelOption[] })),
          listAiConversations(targetProjectId),
          readJsonPreference<string[]>(PREF_KEYS.modelFavorites, []),
          readJsonPreference<string[]>(PREF_KEYS.modelRecents, []),
          readAiDefaultModel(),
          readAiDefaultMode(),
        ]);
      setModels(modelsRes.models || []);
      setModelFavorites(Array.isArray(favorites) ? favorites : []);
      setModelRecents(Array.isArray(recents) ? recents : []);
      setSelectedModel((current) => current || defaultModel || "");
      setManualMode((current) => current ?? defaultMode ?? null);
      const convList = convsRes.conversations || [];
      setConversations(convList);
      setConversationPage(convsRes.page || 1);
      setHasMoreConversations(Boolean(convsRes.hasMore));
      if (convList.length > 0) {
        await loadConversation(convList[0].id);
      } else {
        setActiveConvId("");
        setMessages([]);
        setProposals([]);
      }
    } catch (err) {
      setError((err as Error).message || "Failed to load the AI assistant.");
    } finally {
      setLoading(false);
    }
  }, [targetProjectId, loadConversation]);

  useEffect(() => {
    void loadBootstrap();
    return () => {
      abortStreamRef.current?.();
      abortStreamRef.current = null;
    };
  }, [loadBootstrap]);

  const pushActivity = useCallback(
    (message: string, tone: ActivityEntry["tone"] = "muted") => {
      setActivity((current) => [
        ...current.slice(-9),
        { id: `${Date.now()}-${Math.random()}`, message, tone },
      ]);
    },
    [],
  );

  const handleSelectConversation = useCallback(
    async (conversation: AiConversationSummary) => {
      if (!targetProjectId || conversation.id === activeConvId) {
        setHistoryModalOpen(false);
        return;
      }
      setHistoryModalOpen(false);
      setLoading(true);
      try {
        await loadConversation(conversation.id);
      } catch (err) {
        setError((err as Error).message || "Could not load this conversation.");
      } finally {
        setLoading(false);
      }
    },
    [targetProjectId, activeConvId, loadConversation],
  );

  const handleNewConversation = useCallback(() => {
    if (streaming) return;
    setHistoryModalOpen(false);
    setActiveConvId("");
    setMessages([]);
    setProposals([]);
    setUsage(null);
    setActivity([]);
    setManualMode(null);
    setError(null);
  }, [streaming]);

  const handleLoadMoreConversations = useCallback(async () => {
    if (!hasMoreConversations || loadingMoreConversations || !targetProjectId) return;
    setLoadingMoreConversations(true);
    try {
      const result = await listAiConversations(
        targetProjectId,
        conversationPage + 1,
      );
      setConversations((current) => {
        const known = new Set(current.map((item) => item.id));
        return [
          ...current,
          ...result.conversations.filter((item) => !known.has(item.id)),
        ];
      });
      setConversationPage(result.page || conversationPage + 1);
      setHasMoreConversations(Boolean(result.hasMore));
    } catch (err) {
      setError((err as Error).message || "Could not load older conversations.");
    } finally {
      setLoadingMoreConversations(false);
    }
  }, [
    hasMoreConversations,
    loadingMoreConversations,
    targetProjectId,
    conversationPage,
  ]);

  const openRename = useCallback((conversation: AiConversationSummary) => {
    setRenameTarget(conversation);
    setRenameValue(conversation.title || "");
  }, []);

  const handleRename = useCallback(async () => {
    if (!renameTarget || !targetProjectId) return;
    const title = renameValue.trim();
    if (!title) {
      Alert.alert("Rename failed", "A conversation title is required.");
      return;
    }
    try {
      const result = await renameAiConversation(
        renameTarget.id,
        targetProjectId,
        title,
      );
      setConversations((current) =>
        current.map((item) =>
          item.id === result.id ? { ...item, title: result.title } : item,
        ),
      );
      setRenameTarget(null);
    } catch (err) {
      Alert.alert("Rename failed", (err as Error).message);
    }
  }, [renameTarget, renameValue, targetProjectId]);

  const handleDeleteConversation = useCallback(
    (conversation: AiConversationSummary) => {
      if (!targetProjectId) return;
      Alert.alert(
        "Delete Conversation",
        `Delete "${conversation.title || "Untitled conversation"}"? Applied proposals must be rolled back first.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: async () => {
              try {
                await deleteAiConversation(conversation.id, targetProjectId);
                setConversations((current) =>
                  current.filter((item) => item.id !== conversation.id),
                );
                if (activeConvId === conversation.id) {
                  setActiveConvId("");
                  setMessages([]);
                  setProposals([]);
                }
              } catch (err) {
                Alert.alert("Delete failed", (err as Error).message);
              }
            },
          },
        ],
      );
    },
    [targetProjectId, activeConvId],
  );

  const sendPrompt = useCallback(
    async (rawPrompt: string) => {
      const trimmed = rawPrompt.trim();
      if (!trimmed || !targetProjectId || streaming) return;

      setError(null);
      setUsage(null);
      setActivity([]);
      setInput("");

      let conversationId = activeConvId;
      if (!conversationId) {
        try {
          const created = await createAiConversation(targetProjectId, mode);
          conversationId = created.id;
          setActiveConvId(created.id);
          setConversations((current) => [
            {
              id: created.id,
              title: created.title,
              mode: created.mode,
              model: created.model,
              updatedAt: created.updatedAt,
            },
            ...current.filter((item) => item.id !== created.id),
          ]);
        } catch (err) {
          setError((err as Error).message || "Could not start a conversation.");
          return;
        }
      }

      const assistantId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const userMessage: AiMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: "user",
        content: trimmed,
        mode,
        createdAt: new Date().toISOString(),
      };
      const assistantMessage: AiMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        mode,
        model: selectedModel || undefined,
        createdAt: new Date().toISOString(),
      };
      setMessages((current) => [...current, userMessage, assistantMessage]);
      setStreaming(true);
      setStatusLabel("Connecting...");

      recordActivity({
        kind: "ai",
        title: `AI ${mode.toUpperCase()} prompt`,
        detail: trimmed.slice(0, 72),
        projectId: targetProjectId,
        projectName: targetProjectName,
      });

      abortStreamRef.current = streamAiChat({
        projectId: targetProjectId,
        conversationId,
        message: trimmed,
        mode,
        model: selectedModel || undefined,
        editorContext: contextAttached ? editorContext : undefined,
        onStart: (data) => {
          const nextConversationId =
            typeof data.conversationId === "string" ? data.conversationId : "";
          if (nextConversationId) {
            setActiveConvId(nextConversationId);
            setConversations((current) => {
              const existing = current.find((item) => item.id === nextConversationId);
              return [
                {
                  id: nextConversationId,
                  title: existing?.title || trimmed.slice(0, 100),
                  mode,
                  model: selectedModel || existing?.model,
                  updatedAt: new Date().toISOString(),
                },
                ...current.filter((item) => item.id !== nextConversationId),
              ];
            });
          }
          setStatusLabel("AI task started");
          pushActivity("AI task started", "accent");
        },
        onMessage: (content) => {
          setStatusLabel(null);
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId ? { ...message, content } : message,
            ),
          );
        },
        onToolStart: (data) => {
          const tool = typeof data.tool === "string" ? data.tool : "project tool";
          const label =
            tool === "get_tree"
              ? "Exploring project files"
              : tool === "get_file"
                ? "Reading a project file"
                : tool === "propose_changes"
                  ? "Preparing a change proposal"
                  : "Using a project tool";
          setStatusLabel(`Step ${data.step || ""}: ${label}`);
          pushActivity(`Step ${data.step || ""}: ${label}`, "accent");
        },
        onToolResult: (data) => {
          setStatusLabel(null);
          pushActivity(
            typeof data.summary === "string" ? data.summary : "Project tool completed",
            "success",
          );
        },
        onToolError: (data) => {
          setStatusLabel(null);
          pushActivity(
            typeof data.message === "string" ? data.message : "A project tool failed",
            "danger",
          );
        },
        onProposal: (proposal) => {
          setProposals((current) => {
            const existing = current.find((item) => item.id === proposal.id);
            return existing
              ? current.map((item) => (item.id === proposal.id ? { ...item, ...proposal } : item))
              : [...current, proposal];
          });
          setStatusLabel("Review the proposed changes before applying them.");
          pushActivity(
            `Prepared ${proposal.changes?.length || 0} change(s) for review`,
            "accent",
          );
        },
        onUsage: (nextUsage) => setUsage(nextUsage),
        onRetry: (attempt) => {
          setStatusLabel(`Connection interrupted; retrying (attempt ${attempt})...`);
          pushActivity("Connection interrupted; safely retrying this turn", "muted");
        },
        onDone: (data) => {
          setStreaming(false);
          setStatusLabel(null);
          abortStreamRef.current = null;
          if (typeof data.message === "string" && data.message) {
            setMessages((current) => {
              const existing = current.find((message) => message.id === assistantId);
              if (existing?.content?.trim()) return current;
              return current.map((message) =>
                message.id === assistantId
                  ? { ...message, content: String(data.message) }
                  : message,
              );
            });
          }
          const nextConversationId =
            typeof data.conversationId === "string" ? data.conversationId : conversationId;
          if (nextConversationId) {
            setConversations((current) => {
              const existing = current.find((item) => item.id === nextConversationId);
              return [
                {
                  id: nextConversationId,
                  title:
                    existing?.title === "New chat"
                      ? trimmed.slice(0, 100)
                      : existing?.title || trimmed.slice(0, 100),
                  mode,
                  model: selectedModel || existing?.model,
                  updatedAt: new Date().toISOString(),
                },
                ...current.filter((item) => item.id !== nextConversationId),
              ];
            });
          }
          pushActivity("AI task completed", "success");
        },
        onError: (message) => {
          setStreaming(false);
          setStatusLabel(null);
          abortStreamRef.current = null;
          setError(message);
          setMessages((current) =>
            current.map((item) =>
              item.id === assistantId && !item.content
                ? { ...item, content: message }
                : item,
            ),
          );
          pushActivity("AI task failed", "danger");
        },
        onAbort: () => {
          setStreaming(false);
          setStatusLabel(null);
          abortStreamRef.current = null;
          pushActivity("Generation stopped", "muted");
        },
      });
    },
    [
      targetProjectId,
      targetProjectName,
      streaming,
      activeConvId,
      mode,
      selectedModel,
      editorContext,
      contextAttached,
      recordActivity,
      pushActivity,
    ],
  );

  const handleStop = useCallback(() => {
    abortStreamRef.current?.();
    abortStreamRef.current = null;
    setStreaming(false);
    setStatusLabel(null);
  }, []);

  const handleRegenerate = useCallback(() => {
    if (streaming) return;
    const lastUserIndex = messages.map((item) => item.role).lastIndexOf("user");
    if (lastUserIndex < 0) return;
    const lastUser = messages[lastUserIndex];
    setMessages((current) => current.slice(0, lastUserIndex));
    void sendPrompt(lastUser.content);
  }, [messages, streaming, sendPrompt]);

  const handleCopy = useCallback(async (content: string, key: string) => {
    await Share.share({ message: content });
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1500);
  }, []);

  // Sends generated code to the active editor as an unsaved draft; the user
  // still decides whether to save it.
  const handleInsertIntoEditor = useCallback(
    (code: string) => {
      if (!targetProjectId || !targetFileId) return;
      navigation.navigate("CodeEditor", {
        projectId: targetProjectId,
        projectName: targetProjectName,
        fileId: targetFileId,
        fileName: contextFilePath?.split("/").pop() || "Untitled",
        filePath: contextFilePath,
        insertText: code,
        insertOffset: route.params?.cursorOffset ?? 0,
      });
    },
    [
      targetProjectId,
      targetProjectName,
      targetFileId,
      contextFilePath,
      navigation,
      route.params?.cursorOffset,
    ],
  );

  const selectModel = useCallback(
    async (modelId: string) => {
      setSelectedModel(modelId);
      setModelModalOpen(false);
      if (modelId) rememberModel(modelId);
      await writeStringPreference(PREF_KEYS.aiDefaultModel, modelId);
    },
    [rememberModel],
  );

  const toggleModelFavorite = useCallback(async (modelId: string) => {
    setModelFavorites((current) => {
      const next = current.includes(modelId)
        ? current.filter((item) => item !== modelId)
        : [...current, modelId];
      void writeJsonPreference(PREF_KEYS.modelFavorites, next);
      return next;
    });
  }, []);

  const proposalHasConflict = useCallback(
    (proposal: AiProposal): boolean => {
      if (proposal.status !== "pending") return false;
      const targetsDirtyFile = (proposal.changes || []).some(
        (change) => Boolean(change.fileId && dirtyFileIds.has(change.fileId)),
      );
      const editorBufferChanged =
        Boolean(proposal.editorContextFileId) &&
        proposal.editorContextFileId === targetFileId &&
        Boolean(activeDraft && activeDraft.content !== activeDraft.savedContent);
      return targetsDirtyFile || editorBufferChanged;
    },
    [dirtyFileIds, targetFileId, activeDraft],
  );

  const executeProposal = useCallback(
    async (
      proposal: AiProposal,
      action: "approve" | "reject" | "rollback",
      confirmDeletions = false,
    ) => {
      if (!targetProjectId) return;
      setProposalBusyId(proposal.id);
      try {
        const result = await submitProposalAction({
          proposalId: proposal.id,
          projectId: targetProjectId,
          action,
          confirmDeletions,
          editorContext,
        });
        setProposals((current) =>
          current.map((item) =>
            item.id === proposal.id
              ? {
                  ...item,
                  status: result.status,
                  summary: result.message || item.summary,
                }
              : item,
          ),
        );
        if (action !== "reject") {
          for (const change of proposal.changes || []) {
            if (change.fileId) clearFileDraft(targetProjectId, change.fileId);
          }
          await refreshProjects();
        }
        recordActivity({
          kind: "ai",
          title: `Proposal ${action}`,
          detail: proposal.summary || `${proposal.changes?.length || 0} change(s)`,
          projectId: targetProjectId,
          projectName: targetProjectName,
        });
        if (result.status === "conflict" || result.status === "failed" || result.status === "rollback_failed") {
          Alert.alert(
            "Proposal needs attention",
            result.message ||
              "The proposal could not be completed. Review the project state and try again.",
          );
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          setProposals((current) =>
            current.map((item) =>
              item.id === proposal.id ? { ...item, status: "conflict" } : item,
            ),
          );
          Alert.alert(
            "Revision Conflict",
            (err as Error).message ||
              "A target file changed on the server. Reload the file and create a fresh proposal.",
          );
        } else {
          Alert.alert("Proposal Error", (err as Error).message || "Action failed.");
        }
      } finally {
        setProposalBusyId(null);
      }
    },
    [
      targetProjectId,
      targetProjectName,
      editorContext,
      clearFileDraft,
      refreshProjects,
      recordActivity,
    ],
  );

  const handleProposalPress = useCallback(
    (proposal: AiProposal, action: "approve" | "reject" | "rollback") => {
      if (action === "approve") {
        const deletions = (proposal.changes || []).filter(
          (change) => change.operation === "delete_file",
        ).length;
        if (deletions > 0) {
          Alert.alert(
            "Confirm File Deletions",
            `This proposal deletes ${deletions} file${deletions === 1 ? "" : "s"}. Continue?`,
            [
              { text: "Cancel", style: "cancel" },
              {
                text: "Approve & Delete",
                style: "destructive",
                onPress: () => void executeProposal(proposal, "approve", true),
              },
            ],
          );
          return;
        }
      }
      void executeProposal(proposal, action, false);
    },
    [executeProposal],
  );

  if (!targetProjectId) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
        <ScreenHeader title="AI Assistant" onBack={handleGoBack} />
        <EmptyState
          icon="ai"
          title="Select a project first"
          description="Open a project to chat with AI, generate code, and review file proposals."
        />
      </SafeAreaView>
    );
  }

  const renderProposalCard = (proposal: AiProposal) => {
    const meta = STATUS_META[proposal.status] || STATUS_META.pending;
    const tone =
      meta.tone === "success"
        ? palette.success
        : meta.tone === "danger"
          ? palette.danger
          : meta.tone === "warning"
            ? palette.warning
            : meta.tone === "accent"
              ? palette.accent
              : palette.textMuted;
    const pending = proposal.status === "pending";
    const conflict = proposalHasConflict(proposal);
    const deletions = (proposal.changes || []).filter(
      (change) => change.operation === "delete_file",
    ).length;
    const deleteConfirmed = Boolean(deleteConfirmations[proposal.id]);

    return (
      <View
        key={proposal.id}
        style={[
          styles.proposalCard,
          { backgroundColor: palette.surface, borderColor: palette.borderStrong },
        ]}
      >
        <View style={styles.rowBetween}>
          <View style={styles.row}>
            <Icon name="gitCompare" size={ICON_SIZES.sm} color={palette.accent} />
            <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>Proposed changes</Text>
          </View>
          <View style={[styles.statusBadge, { borderColor: tone }]}>
            <Text style={[TYPOGRAPHY.micro, { color: tone }]}>{meta.label}</Text>
          </View>
        </View>

        {proposal.summary ? (
          <Text style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>
            {proposal.summary}
          </Text>
        ) : null}

        {(proposal.changes || []).map((change, index) => {
          const changeKey = `${proposal.id}:${index}`;
          const expanded = Boolean(expandedChanges[changeKey]);
          const stats = diffStats(change.diff);
          const opLabel = OPERATION_LABEL[change.operation] || change.operation;
          return (
            <View
              key={changeKey}
              style={[styles.changeBox, { backgroundColor: palette.bg, borderColor: palette.border }]}
            >
              <Pressable
                onPress={() =>
                  setExpandedChanges((current) => ({
                    ...current,
                    [changeKey]: !expanded,
                  }))
                }
                style={styles.changeHeader}
              >
                <View
                  style={[
                    styles.opBadge,
                    {
                      backgroundColor:
                        change.operation === "delete_file"
                          ? palette.danger
                          : change.operation === "create_file" ||
                              change.operation === "create_folder"
                            ? palette.success
                            : palette.accentMuted,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.micro,
                      {
                        color:
                          change.operation === "delete_file" ||
                          change.operation === "create_file" ||
                          change.operation === "create_folder"
                            ? "#fff"
                            : palette.accent,
                      },
                    ]}
                  >
                    {opLabel}
                  </Text>
                </View>
                <Text
                  numberOfLines={2}
                  style={[TYPOGRAPHY.mono, { color: palette.text, flex: 1, fontSize: 11 }]}
                >
                  {change.previousPath && change.previousPath !== change.path
                    ? `${change.previousPath} -> ${change.path}`
                    : change.path}
                </Text>
                {stats.added || stats.removed ? (
                  <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                    <Text style={{ color: palette.success }}>+{stats.added}</Text>{" "}
                    <Text style={{ color: palette.danger }}>-{stats.removed}</Text>
                  </Text>
                ) : null}
                <Icon
                  name={expanded ? "chevronUp" : "chevronDown"}
                  size={14}
                  color={palette.textSubtle}
                />
              </Pressable>
              {expanded ? (
                change.diff ? (
                  <ScrollView horizontal style={styles.diffScroll}>
                    <Text style={[TYPOGRAPHY.mono, { color: palette.textMuted, fontSize: 10 }]}>
                      {change.diff}
                    </Text>
                  </ScrollView>
                ) : (
                  <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle, padding: SPACING.sm }]}>
                    No diff available for this change.
                  </Text>
                )
              ) : null}
            </View>
          );
        })}

        {pending ? (
          <>
            {conflict ? (
              <View style={[styles.warningRow, { borderColor: palette.warning }]}>
                <Icon name="warning" size={14} color={palette.warning} />
                <Text style={[TYPOGRAPHY.micro, { color: palette.warning, flex: 1 }]}>
                  A target file has unsaved edits, or the active buffer changed. Save the file,
                  then review this proposal again.
                </Text>
              </View>
            ) : null}
            {deletions > 0 ? (
              <Pressable
                onPress={() =>
                  setDeleteConfirmations((current) => ({
                    ...current,
                    [proposal.id]: !current[proposal.id],
                  }))
                }
                style={styles.row}
              >
                <Icon
                  name={deleteConfirmed ? "checkbox" : "square"}
                  size={16}
                  color={deleteConfirmed ? palette.danger : palette.textSubtle}
                />
                <Text style={[TYPOGRAPHY.micro, { color: palette.danger, flex: 1 }]}>
                  I confirm the listed file deletion{deletions === 1 ? "" : "s"}.
                </Text>
              </Pressable>
            ) : null}
            <View style={styles.proposalActions}>
              <Pressable
                disabled={proposalBusyId === proposal.id || streaming}
                onPress={() => handleProposalPress(proposal, "reject")}
                style={[styles.proposalBtn, { borderColor: palette.border, backgroundColor: palette.bg }]}
              >
                <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>Reject</Text>
              </Pressable>
              <Pressable
                disabled={
                  proposalBusyId === proposal.id ||
                  streaming ||
                  conflict ||
                  (deletions > 0 && !deleteConfirmed)
                }
                onPress={() => handleProposalPress(proposal, "approve")}
                style={[
                  styles.proposalBtn,
                  {
                    backgroundColor: palette.accent,
                    opacity:
                      proposalBusyId === proposal.id ||
                      conflict ||
                      (deletions > 0 && !deleteConfirmed)
                        ? 0.5
                        : 1,
                  },
                ]}
              >
                {proposalBusyId === proposal.id ? (
                  <ActivityIndicator size="small" color={palette.onAccent} />
                ) : (
                  <Text style={[TYPOGRAPHY.caption, { color: palette.onAccent }]}>
                    Approve & apply
                  </Text>
                )}
              </Pressable>
            </View>
          </>
        ) : null}

        {proposal.status === "applied" || proposal.status === "rollback_failed" ? (
          <View style={styles.proposalActions}>
            {proposal.status === "rollback_failed" ? (
              <Text style={[TYPOGRAPHY.micro, { color: palette.danger, flex: 1 }]}>
                Retry if no project files changed.
              </Text>
            ) : null}
            <Pressable
              disabled={proposalBusyId === proposal.id || streaming}
              onPress={() => handleProposalPress(proposal, "rollback")}
              style={[styles.proposalBtn, { borderColor: palette.border, backgroundColor: palette.bg }]}
            >
              <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>
                {proposal.status === "applied" ? "Roll back" : "Retry rollback"}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {proposal.status === "conflict" || proposal.status === "failed" ? (
          <Text style={[TYPOGRAPHY.micro, { color: palette.danger }]}>
            {proposal.summary || "This proposal could not be applied. Create a fresh proposal."}
          </Text>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <ScreenHeader
        title="AI Assistant"
        subtitle={targetProjectName}
        onBack={handleGoBack}
        right={
          <>
            <Pressable
              onPress={() => setHistoryModalOpen(true)}
              style={[styles.headerPill, { borderColor: palette.border, backgroundColor: palette.surface }]}
              accessibilityLabel="Conversation history"
            >
              <Icon name="chats" size={ICON_SIZES.sm} color={palette.text} />
              <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>Chats</Text>
            </Pressable>
            <Pressable
              onPress={() => setModelModalOpen(true)}
              style={[styles.headerPill, { borderColor: palette.border, backgroundColor: palette.surface }]}
              accessibilityLabel="Select AI model"
            >
              <Icon name="cpu" size={ICON_SIZES.sm} color={palette.accent} />
              <Text numberOfLines={1} style={[TYPOGRAPHY.caption, { color: palette.text, maxWidth: 92 }]}>
                {selectedModelLabel}
              </Text>
            </Pressable>
          </>
        }
      />

      <View style={[styles.modeBar, { borderBottomColor: palette.border, backgroundColor: palette.bgElevated }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.modeRow}>
          <Pressable
            onPress={() => setManualMode(null)}
            style={[
              styles.modeChip,
              {
                backgroundColor: manualMode === null ? palette.accentMuted : "transparent",
                borderColor: manualMode === null ? palette.accent : palette.border,
              },
            ]}
          >
            <Icon name="zap" size={12} color={manualMode === null ? palette.accent : palette.textMuted} />
            <Text style={[TYPOGRAPHY.caption, { color: manualMode === null ? palette.accent : palette.textMuted }]}>
              Auto ({detectedMode})
            </Text>
          </Pressable>
          {MODES.map((item) => {
            const active = mode === item.id && manualMode !== null;
            return (
              <Pressable
                key={item.id}
                onPress={() => setManualMode(item.id)}
                style={[
                  styles.modeChip,
                  {
                    backgroundColor: active ? palette.accentMuted : "transparent",
                    borderColor: active ? palette.accent : palette.border,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.caption, { color: active ? palette.accent : palette.textMuted }]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        {messages.some((message) => message.role === "user") && !streaming ? (
          <Pressable onPress={handleRegenerate} style={styles.regenBtn} accessibilityLabel="Regenerate response">
            <Icon name="refresh" size={ICON_SIZES.sm} color={palette.textMuted} />
            <Text style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>Retry</Text>
          </Pressable>
        ) : null}
      </View>

      <KeyboardAwareComposer keyboardVerticalOffset={12}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={palette.accent} />
          </View>
        ) : messages.length === 0 ? (
          <EmptyState
            icon="ai"
            title={`Ready in ${mode.toUpperCase()} mode`}
            description={MODES.find((item) => item.id === mode)?.hint || "Ask anything about your workspace."}
          />
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item, index) => item.id || `${item.role}-${index}-${item.createdAt || ""}`}
            contentContainerStyle={styles.messageList}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
            renderItem={({ item, index }) => {
              const isUser = item.role === "user";
              const segments = parseMessageSegments(item.content || (streaming && index === messages.length - 1 ? "..." : ""));
              return (
                <View
                  style={[
                    styles.bubble,
                    {
                      alignSelf: isUser ? "flex-end" : "stretch",
                      backgroundColor: isUser ? palette.accent : palette.surface,
                      borderColor: isUser ? palette.accent : palette.border,
                      maxWidth: isUser ? "86%" : "100%",
                    },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <Text
                      style={[
                        TYPOGRAPHY.micro,
                        { color: isUser ? palette.onAccent : palette.textSubtle, opacity: isUser ? 0.85 : 1 },
                      ]}
                    >
                      {isUser ? "You" : item.model || "NexPulse AI"}
                      {item.createdAt
                        ? ` · ${new Date(item.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                        : ""}
                    </Text>
                    {!isUser && item.content ? (
                      <Pressable onPress={() => void handleCopy(item.content, String(index))} hitSlop={8}>
                        <Icon
                          name={copiedKey === String(index) ? "check" : "copy"}
                          size={13}
                          color={copiedKey === String(index) ? palette.success : palette.textMuted}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                  {segments.map((segment, segmentIndex) => {
                    if (segment.type === "code") {
                      const copyKey = `${index}-${segmentIndex}`;
                      return (
                        <View
                          key={copyKey}
                          style={[styles.codeBlock, { backgroundColor: palette.codeBg, borderColor: palette.border }]}
                        >
                          <View style={[styles.codeHeader, { borderBottomColor: palette.border }]}>
                            <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                              {segment.language || "code"}
                            </Text>
                            <Pressable onPress={() => void handleCopy(segment.value, copyKey)} style={styles.copyBtn}>
                              <Icon
                                name={copiedKey === copyKey ? "check" : "copy"}
                                size={13}
                                color={copiedKey === copyKey ? palette.success : palette.textMuted}
                              />
                              <Text
                                style={[
                                  TYPOGRAPHY.micro,
                                  { color: copiedKey === copyKey ? palette.success : palette.textMuted },
                                ]}
                              >
                                {copiedKey === copyKey ? "Copied" : "Copy"}
                              </Text>
                            </Pressable>
                            {targetFileId ? (
                              <Pressable
                                onPress={() => handleInsertIntoEditor(segment.value)}
                                style={styles.copyBtn}
                                accessibilityLabel="Insert code into editor"
                              >
                                <Icon name="enter" size={13} color={palette.accent} />
                                <Text style={[TYPOGRAPHY.micro, { color: palette.accent }]}>Insert</Text>
                              </Pressable>
                            ) : null}
                          </View>
                          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                            <Text selectable style={[TYPOGRAPHY.mono, { color: palette.codeText, padding: SPACING.md }]}>
                              {segment.value}
                            </Text>
                          </ScrollView>
                        </View>
                      );
                    }
                    return (
                      <Text
                        key={segmentIndex}
                        selectable
                        style={[TYPOGRAPHY.body, { color: isUser ? palette.onAccent : palette.text }]}
                      >
                        {segment.value.trim()}
                      </Text>
                    );
                  })}
                </View>
              );
            }}
            ListFooterComponent={
              proposals.length > 0 ? (
                <View style={{ gap: SPACING.sm }}>
                  {proposals.map(renderProposalCard)}
                </View>
              ) : undefined
            }
          />
        )}

        {activity.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.activityStrip}>
            {activity.map((entry) => (
              <View
                key={entry.id}
                style={[
                  styles.activityChip,
                  {
                    borderColor:
                      entry.tone === "success"
                        ? palette.success
                        : entry.tone === "danger"
                          ? palette.danger
                          : palette.border,
                    backgroundColor: palette.surface,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.micro, { color: palette.textMuted }]}>{entry.message}</Text>
              </View>
            ))}
          </ScrollView>
        ) : null}

        {statusLabel ? (
          <View style={[styles.statusBanner, { backgroundColor: palette.surfaceSubtle }]}>
            <ActivityIndicator size="small" color={palette.accent} />
            <Text style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>{statusLabel}</Text>
          </View>
        ) : null}

        {usage ? (
          <View style={[styles.usageStrip, { borderTopColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
              Usage: {usage.inputTokens} in / {usage.outputTokens} out · {formatCost(usage.costUsd)}
              {usage.estimated ? " (estimated)" : ""}
            </Text>
          </View>
        ) : null}

        {error ? (
          <View style={[styles.errorBanner, { backgroundColor: palette.surface, borderColor: palette.danger }]}>
            <Text style={[TYPOGRAPHY.caption, { color: palette.danger, flex: 1 }]}>{error}</Text>
            <Pressable onPress={() => setError(null)}>
              <Icon name="close" size={ICON_SIZES.sm} color={palette.danger} />
            </Pressable>
          </View>
        ) : null}

        {editorContext ? (
          <View
            style={[
              styles.contextRow,
              { backgroundColor: palette.bgElevated, borderTopColor: palette.border },
            ]}
          >            <Pressable
              onPress={() => setContextAttached((value) => !value)}
              accessibilityRole="switch"
              accessibilityState={{ checked: contextAttached }}
              accessibilityLabel="Toggle editor context"
              style={[
                styles.contextChip,
                {
                  borderColor: contextAttached ? palette.accent : palette.border,
                  backgroundColor: contextAttached ? palette.accentMuted : palette.surface,
                },
              ]}
            >
              <Icon
                name="fileText"
                size={12}
                color={contextAttached ? palette.accent : palette.textSubtle}
              />
              <Text
                numberOfLines={1}
                style={[
                  TYPOGRAPHY.micro,
                  { color: contextAttached ? palette.accent : palette.textSubtle, maxWidth: 200 },
                ]}
              >
                {contextFilePath || "Editor context"}
                {contextAttached ? " attached" : " off"}
              </Text>
              <Icon
                name={contextAttached ? "close" : "plus"}
                size={12}
                color={contextAttached ? palette.accent : palette.textSubtle}
              />
            </Pressable>
            <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.textSubtle, flex: 1 }]}>
              {targetProjectName}
            </Text>
          </View>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          style={[styles.quickActions, { borderTopColor: palette.border, backgroundColor: palette.bgElevated }]}
          contentContainerStyle={styles.quickActionsContent}
        >
          {QUICK_ACTIONS.map((action) => (
            <Pressable
              key={action.id}
              onPress={() => {
                setManualMode(action.mode);
                setInput(action.prompt(contextLabel));
              }}
              accessibilityLabel={`AI action: ${action.label}`}
              style={[styles.quickAction, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Text style={[TYPOGRAPHY.micro, { color: palette.textMuted }]}>{action.label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={[styles.composer, { borderTopColor: palette.border, backgroundColor: palette.bgElevated }]}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder={`${mode.toUpperCase()}: ${MODE_HINTS[mode]}`}
            placeholderTextColor={palette.textSubtle}
            multiline
            maxLength={4000}
            style={[
              styles.input,
              TYPOGRAPHY.body,
              { color: palette.text, backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          />
          {streaming ? (
            <Pressable
              onPress={handleStop}
              accessibilityLabel="Stop generation"
              style={[styles.sendBtn, { backgroundColor: palette.danger }]}
            >
              <Icon name="stop" size={ICON_SIZES.md} color="#fff" />
            </Pressable>
          ) : (
            <Pressable
              onPress={() => void sendPrompt(input)}
              disabled={!input.trim()}
              accessibilityLabel="Send prompt"
              style={[
                styles.sendBtn,
                { backgroundColor: input.trim() ? palette.accent : palette.surfaceSubtle },
              ]}
            >
              <Icon
                name="arrowUp"
                size={ICON_SIZES.md}
                color={input.trim() ? palette.onAccent : palette.textSubtle}
              />
            </Pressable>
          )}
        </View>
      </KeyboardAwareComposer>

      <Modal visible={modelModalOpen} transparent animationType="slide" onRequestClose={() => setModelModalOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setModelModalOpen(false)}>
          <View style={[styles.modalSheet, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>Select AI Model</Text>
            <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
              Models are reported by the AI service. Availability and entitlements remain server-authoritative.
            </Text>
            <View style={[styles.searchRow, { borderColor: palette.border, backgroundColor: palette.surface }]}>
              <Icon name="search" size={ICON_SIZES.sm} color={palette.textSubtle} />
              <TextInput
                value={modelSearch}
                onChangeText={setModelSearch}
                placeholder="Search models..."
                placeholderTextColor={palette.textSubtle}
                style={[TYPOGRAPHY.body, { flex: 1, color: palette.text }]}
              />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
              {(["all", "free", "favorites", "recents", "coding", "reasoning"] as ModelFilter[]).map((filter) => (
                <Pressable
                  key={filter}
                  onPress={() => setModelFilter(filter)}
                  style={[
                    styles.filterChip,
                    {
                      borderColor: modelFilter === filter ? palette.accent : palette.border,
                      backgroundColor: modelFilter === filter ? palette.accentMuted : palette.surface,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.micro,
                      { color: modelFilter === filter ? palette.accent : palette.textMuted },
                    ]}
                  >
                    {filter.charAt(0).toUpperCase() + filter.slice(1)}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            {providers.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
                {["all", ...providers].map((provider) => (
                  <Pressable
                    key={provider}
                    onPress={() => setProviderFilter(provider)}
                    style={[
                      styles.filterChip,
                      {
                        borderColor: providerFilter === provider ? palette.accent : palette.border,
                        backgroundColor: providerFilter === provider ? palette.accentMuted : palette.surface,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.micro,
                        { color: providerFilter === provider ? palette.accent : palette.textMuted },
                      ]}
                    >
                      {provider === "all" ? "All providers" : provider}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            <Pressable
              onPress={() => void selectModel("")}
              style={[
                styles.modelRow,
                {
                  borderColor: selectedModel === "" ? palette.accent : palette.border,
                  backgroundColor: selectedModel === "" ? palette.accentMuted : palette.surface,
                },
              ]}
            >
              <View style={styles.flex}>
                <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>Default model</Text>
                <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>The model the service picks</Text>
              </View>
              {selectedModel === "" ? (
                <Icon name="checkCircle" size={ICON_SIZES.md} color={palette.accent} />
              ) : null}
            </Pressable>
            <ScrollView style={{ maxHeight: 360 }}>
              {filteredModels.length === 0 ? (
                <Text style={[TYPOGRAPHY.body, { color: palette.textMuted, padding: SPACING.md }]}>
                  No models match these filters. The AI service may not have reported a catalogue.
                </Text>
              ) : (
                filteredModels.map((model) => {
                  const selected = model.id === selectedModel;
                  return (
                    <View
                      key={model.id}
                      style={[
                        styles.modelRow,
                        {
                          borderColor: selected ? palette.accent : palette.border,
                          backgroundColor: selected ? palette.accentMuted : palette.surface,
                        },
                      ]}
                    >
                      <Pressable style={styles.flex} onPress={() => void selectModel(model.id)}>
                        <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
                          {model.name}
                        </Text>
                        <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                          {model.provider || "unknown provider"}
                          {model.contextLength ? ` · ${Math.round(model.contextLength / 1000)}K context` : ""}
                          {isFreeModel(model) ? " · free tier" : ""}
                        </Text>
                      </Pressable>
                      <Pressable onPress={() => void toggleModelFavorite(model.id)} hitSlop={8}>
                        <Icon
                          name="star"
                          size={ICON_SIZES.md}
                          color={modelFavorites.includes(model.id) ? palette.warning : palette.textSubtle}
                          fill={modelFavorites.includes(model.id) ? palette.warning : "none"}
                        />
                      </Pressable>
                      {selected ? (
                        <Icon name="checkCircle" size={ICON_SIZES.md} color={palette.accent} />
                      ) : null}
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={historyModalOpen} transparent animationType="slide" onRequestClose={() => setHistoryModalOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setHistoryModalOpen(false)}>
          <View style={[styles.modalSheet, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <View style={styles.rowBetween}>
              <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>Conversations</Text>
              <Pressable onPress={handleNewConversation} style={[styles.headerPill, { borderColor: palette.accent }]}>
                <Icon name="plus" size={ICON_SIZES.sm} color={palette.accent} />
                <Text style={[TYPOGRAPHY.caption, { color: palette.accent }]}>New</Text>
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 400 }}>
              {conversations.length === 0 ? (
                <Text style={[TYPOGRAPHY.body, { color: palette.textMuted }]}>No conversations yet.</Text>
              ) : (
                conversations.map((conversation) => (
                  <View
                    key={conversation.id}
                    style={[
                      styles.modelRow,
                      {
                        borderColor: conversation.id === activeConvId ? palette.accent : palette.border,
                        backgroundColor: palette.surface,
                      },
                    ]}
                  >
                    <Pressable style={styles.flex} onPress={() => void handleSelectConversation(conversation)}>
                      <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
                        {conversation.title || "Untitled conversation"}
                      </Text>
                      <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                        {String(conversation.mode || "ask").toUpperCase()}
                      </Text>
                    </Pressable>
                    <Pressable onPress={() => openRename(conversation)} hitSlop={8}>
                      <Icon name="pencil" size={ICON_SIZES.sm} color={palette.textMuted} />
                    </Pressable>
                    <Pressable onPress={() => handleDeleteConversation(conversation)} hitSlop={8}>
                      <Icon name="trash" size={ICON_SIZES.sm} color={palette.danger} />
                    </Pressable>
                  </View>
                ))
              )}
              {hasMoreConversations ? (
                <Pressable
                  onPress={() => void handleLoadMoreConversations()}
                  disabled={loadingMoreConversations}
                  style={[styles.proposalBtn, { borderColor: palette.border, alignSelf: "center", marginTop: SPACING.sm }]}
                >
                  <Text style={[TYPOGRAPHY.caption, { color: palette.accent }]}>
                    {loadingMoreConversations ? "Loading..." : "Load older conversations"}
                  </Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>

      <Modal visible={Boolean(renameTarget)} transparent animationType="fade" onRequestClose={() => setRenameTarget(null)}>
        <View style={styles.centeredBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: palette.bgElevated, borderColor: palette.border }]}>
            <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>Rename Conversation</Text>
            <TextInput
              value={renameValue}
              onChangeText={setRenameValue}
              placeholder="Conversation title"
              placeholderTextColor={palette.textSubtle}
              maxLength={100}
              style={[
                styles.input,
                { color: palette.text, backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            />
            <View style={styles.proposalActions}>
              <Pressable
                onPress={() => setRenameTarget(null)}
                style={[styles.proposalBtn, { borderColor: palette.border, backgroundColor: palette.bg }]}
              >
                <Text style={[TYPOGRAPHY.caption, { color: palette.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleRename()}
                style={[styles.proposalBtn, { backgroundColor: palette.accent }]}
              >
                <Text style={[TYPOGRAPHY.caption, { color: palette.onAccent }]}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: SPACING.xs },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACING.sm },
  headerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  modeBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modeRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, paddingRight: SPACING.md },
  modeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  regenBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
  },
  messageList: {
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  bubble: {
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  codeBlock: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    overflow: "hidden",
    marginTop: 4,
  },
  codeHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  copyBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  proposalCard: {
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    padding: SPACING.md,
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  statusBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  changeBox: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    overflow: "hidden",
  },
  changeHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    padding: SPACING.sm,
  },
  opBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: RADIUS.sm },
  diffScroll: { maxHeight: 220, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "transparent" },
  warningRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.xs,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  proposalActions: { flexDirection: "row", gap: SPACING.sm, justifyContent: "flex-end" },
  proposalBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: "transparent",
    minWidth: 70,
    alignItems: "center",
  },
  activityStrip: { maxHeight: 34, paddingHorizontal: SPACING.lg },
  activityChip: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    marginRight: SPACING.xs,
  },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xs,
  },
  usageStrip: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.xs,
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  contextRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  contextChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: RADIUS.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: "78%",
  },
  quickActions: { borderTopWidth: StyleSheet.hairlineWidth },
  quickActionsContent: {
    gap: SPACING.xs,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 6,
  },
  quickAction: {
    borderWidth: 1,
    borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    fontFamily: FONTS.sans.regular,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    borderTopWidth: 1,
    padding: SPACING.xl,
    gap: SPACING.sm,
    maxHeight: "88%",
  },
  centeredBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    padding: SPACING.xl,
  },
  modalCard: {
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
  },
  filterRow: { flexDirection: "row", gap: SPACING.xs, paddingVertical: SPACING.xs },
  filterChip: {
    borderWidth: 1,
    borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
  },
  modelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    marginBottom: SPACING.xs,
  },
});
