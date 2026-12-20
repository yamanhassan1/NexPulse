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
import { useNavigation, useRoute } from "@react-navigation/native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import { EmptyState } from "../components/EmptyState";
import { ScreenHeader } from "../components/ScreenHeader";
import { KeyboardAwareComposer } from "../components/KeyboardAwareComposer";
import { BottomSheet } from "../components/BottomSheet";
import { AiCodeBlock } from "../components/AiCodeBlock";
import { AiMarkdown } from "../components/AiMarkdown";
import { NexPulseMark } from "../components/NexPulseLogo";
import { Icon, type IconName } from "../components/icons";
import { useKeyboardVisible } from "../hooks/useKeyboardVisible";
import { relativeTime } from "../utils/relativeTime";
import { useTheme } from "../contexts/ThemeContext";
import { useWorkspace } from "../contexts/WorkspaceContext";
import type { TabNavigation, TabRoute } from "../navigation/types";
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
import {
  cleanAiErrorMessage,
  findModel,
  isModelAvailable,
  mergeDoneContent,
} from "../utils/aiWorkspace";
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

// ── Constants ────────────────────────────────────────────────────────────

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

const MODE_ICONS: Record<AiMode, IconName> = {
  ask: "chats",
  build: "code",
  agent: "bot",
};

const STARTER_PROMPTS = [
  "Explain this project's architecture",
  "Find and fix a bug in this file",
  "Refactor the selected code for readability",
  "Generate unit tests for the selected function",
];

// Quick actions supported by the current workflow
const QUICK_ACTIONS = [
  { id: "explain", label: "Explain", mode: "ask" as const, prompt: (subject: string) => `Explain ${subject}.` },
  { id: "fix", label: "Fix", mode: "build" as const, prompt: (subject: string) => `Find and fix bugs in ${subject}.` },
  { id: "refactor", label: "Refactor", mode: "build" as const, prompt: (subject: string) => `Refactor ${subject} for clarity without changing behavior.` },
  { id: "tests", label: "Tests", mode: "build" as const, prompt: (subject: string) => `Generate tests for ${subject}.` },
  { id: "docs", label: "Docs", mode: "build" as const, prompt: (subject: string) => `Add documentation to ${subject}.` },
  { id: "optimize", label: "Optimize", mode: "build" as const, prompt: (subject: string) => `Optimize ${subject} for performance and readability.` },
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
  failed: { label: "Failed", tone: "danger" },
  conflict: { label: "Conflict", tone: "warning" },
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

type ModelFilter = "all" | "free" | "favorites" | "recents" | "coding" | "reasoning";

const diffStats = (diff = ""): { added: number; removed: number } => {
  let added = 0;
  let removed = 0;
  for (const line of String(diff).split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) added += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) removed += 1;
  }
  return { added, removed };
};

// ── UI Helpers ──────────────────────────────────────────────────────────

type ActivityEntry = {
  id: string;
  message: string;
  tone: "accent" | "success" | "danger" | "muted";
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

// ── Main Component ──────────────────────────────────────────────────────

interface Props {
  projectId?: string;
  projectName?: string;
  activeFileId?: string;
}

export function AiAssistantScreen({ projectId, projectName, activeFileId }: Props) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const {
    activeProject,
    fileDrafts,
    clearFileDraft,
    refreshProjects,
    recordActivity,
  } = useWorkspace();
  const navigation = useNavigation<TabNavigation<"AITab">>();
  const route = useRoute<TabRoute<"AITab">>();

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
  const [composerFocused, setComposerFocused] = useState(false);
  const [contextAttached, setContextAttached] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [renameTarget, setRenameTarget] = useState<AiConversationSummary | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [proposalBusyId, setProposalBusyId] = useState<string | null>(null);
  const [deleteConfirmations, setDeleteConfirmations] = useState<Record<string, boolean>>({});
  const [expandedChanges, setExpandedChanges] = useState<Record<string, boolean>>({});
  const [modelSearch, setModelSearch] = useState("");
  const [modelFilter, setModelFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [hasMoreConversations, setHasMoreConversations] = useState(false);
  const [conversationPage, setConversationPage] = useState(1);
  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false);

  const abortStreamRef = useRef<(() => void) | null>(null);
  const listRef = useRef<FlatList<AiMessage>>(null);
  const [atBottom, setAtBottom] = useState(true);

  // ── Scroll to latest message ──────────────────────────────────────────

  const scrollToLatest = useCallback((animated = true) => {
    setAtBottom(true);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated }));
    });
  }, []);

  // ── Detect mode from input ────────────────────────────────────────────

  const detectedMode = useMemo(() => detectAiMode(input), [input]);
  const mode: AiMode = manualMode ?? detectedMode;

  // ── Draft/file context ────────────────────────────────────────────────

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

  // ── Models ────────────────────────────────────────────────────────────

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

  // ── Conversation loading ──────────────────────────────────────────────

  const loadConversation = useCallback(
    async (conversationId: string) => {
      const detail: AiConversationDetail = await getAiConversation(
        conversationId,
        targetProjectId,
      );
      setActiveConvId(detail.id);
      setMessages(detail.messages || []);
      scrollToLatest(false);
      setProposals(detail.proposals || []);
      setManualMode(detail.mode || null);
      if (detail.model) setSelectedModel(detail.model);
      setDeleteConfirmations({});
      setError(null);
    },
    [targetProjectId, scrollToLatest],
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

  // ── Activity management ───────────────────────────────────────────────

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

  // ── Send prompt ───────────────────────────────────────────────────────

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
      scrollToLatest();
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
          const empty = Boolean(data.empty);
          const doneMessage = typeof data.message === "string" ? data.message : "";
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId
                ? {
                    ...message,
                    content: mergeDoneContent({
                      existing: message.content,
                      doneMessage,
                      empty,
                    }),
                  }
                : message,
            ),
          );
          if (empty) pushActivity("Empty response from the model", "muted");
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
          const clean = cleanAiErrorMessage(message);
          setError(clean);
          setMessages((current) =>
            current.map((item) =>
              item.id === assistantId && !item.content
                ? { ...item, content: clean }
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
      scrollToLatest,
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
    try {
      await Clipboard.setStringAsync(content);
    } catch {
      await Share.share({ message: content });
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1500);
  }, []);

  // ── Insert code into editor ───────────────────────────────────────────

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

  // ── Model selection ────────────────────────────────────────────────────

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

  // ── Proposal conflict detection ───────────────────────────────────────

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

  // ── Execute proposal ──────────────────────────────────────────────────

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

  // ── Render proposal card ──────────────────────────────────────────────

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
                  style={[
                    TYPOGRAPHY.mono,
                    { color: palette.text, flex: 1, fontSize: 11 },
                  ]}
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
                  <ScrollView horizontal style={[styles.diffScroll, { borderTopColor: palette.separator, backgroundColor: palette.surfaceSubtle }]}>
                    <View style={styles.diffBody}>
                      {change.diff.split("\n").map((diffLine, lineIdx) => {
                        const isAdd = diffLine.startsWith("+") && !diffLine.startsWith("+++");
                        const isDel = diffLine.startsWith("-") && !diffLine.startsWith("---");
                        const isHunk = diffLine.startsWith("@@");
                        const bg = isAdd
                          ? "rgba(34, 197, 94, 0.14)"
                          : isDel
                            ? "rgba(239, 68, 68, 0.14)"
                            : isHunk
                              ? palette.accentSoft
                              : "transparent";
                        const fg = isAdd
                          ? palette.success
                          : isDel
                            ? palette.danger
                            : isHunk
                              ? palette.accent
                              : palette.textMuted;
                        return (
                          <Text
                            key={lineIdx}
                            selectable
                            style={[
                              TYPOGRAPHY.monoSm,
                              styles.diffLine,
                              { color: fg, backgroundColor: bg },
                            ]}
                          >
                            {diffLine || " "}
                          </Text>
                        );
                      })}
                    </View>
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
                style={[styles.proposalBtn, { borderColor: palette.danger, backgroundColor: palette.bg }]}
              >
                <Text style={[TYPOGRAPHY.caption, { color: palette.danger }]}>Reject</Text>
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
              style={[styles.proposalBtn, { borderColor: palette.warning, backgroundColor: palette.bg }]}
            >
              <Text style={[TYPOGRAPHY.caption, { color: palette.warning }]}>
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

  // ── Render empty state ────────────────────────────────────────────────

  const renderEmptyState = () => {
    const modeLabel = MODES.find((item) => item.id === mode);
    return (
      <ScrollView contentContainerStyle={styles.aiEmpty}>
        <View
          style={[
            styles.aiEmptyMark,
            { backgroundColor: palette.surface, borderColor: palette.borderSubtle },
          ]}
        >
          <NexPulseMark size={34} />
        </View>
        <Text style={[TYPOGRAPHY.title, { color: palette.text, marginTop: SPACING.md }]}>
          How can I help build?
        </Text>
        <Text
          style={[
            TYPOGRAPHY.body,
            { color: palette.textMuted, textAlign: "center", marginTop: 4, maxWidth: 280 },
          ]}
        >
          {modeLabel ? `${modeLabel.label}: ${modeLabel.hint}` : "Ask anything about your workspace."}
        </Text>
        <View style={styles.aiSuggestions}>
          {STARTER_PROMPTS.map((prompt) => (
            <Pressable
              key={prompt}
              onPress={() => setInput(prompt)}
              accessibilityRole="button"
              accessibilityLabel={`Use prompt: ${prompt}`}
              style={({ pressed }) => [
                styles.aiSuggestion,
                {
                  borderColor: palette.borderSubtle,
                  backgroundColor: pressed ? palette.surfacePressed : palette.surface,
                },
              ]}
            >
              <Icon name="ai" size={14} color={palette.accent} />
              <Text style={[TYPOGRAPHY.label, { color: palette.text, flex: 1 }]}>
                {prompt}
              </Text>
              <Icon name="chevronRight" size={14} color={palette.textSubtle} />
            </Pressable>
          ))}
        </View>
      </ScrollView>
    );
  };

  // ── Render conversation messages ────────────────────────────────────────

  const renderMessage = useCallback(
    (item: AiMessage, index: number) => {
      const isUser = item.role === "user";
      const isActiveStream = !isUser && streaming && index === messages.length - 1;
      const isEmptyStream = isActiveStream && !item.content.trim();
      const segments = parseMessageSegments(item.content || "");

      return (
        <View
          key={item.id || `${item.role}-${index}`}
          style={[
            styles.bubble,
            isUser
              ? {
                  alignSelf: "flex-end",
                  backgroundColor: palette.accentSoft,
                  borderColor: palette.borderSubtle,
                  borderLeftWidth: 2,
                  borderLeftColor: palette.accent,
                  maxWidth: "88%",
                }
              : {
                  alignSelf: "stretch",
                  backgroundColor: "transparent",
                  borderColor: "transparent",
                  paddingHorizontal: 0,
                  paddingTop: 2,
                  paddingBottom: SPACING.sm,
                  borderBottomWidth: index < messages.length - 1 ? StyleSheet.hairlineWidth : 0,
                  borderBottomColor: palette.separator,
                },
          ]}
        >
          <View style={styles.rowBetween}>
            <View style={styles.row}>
              {!isUser ? <NexPulseMark size={14} /> : null}
              <Text style={[
                TYPOGRAPHY.micro,
                {
                  color: isUser ? palette.accent : palette.textSubtle,
                },
              ]}>
                {isUser ? "You" : item.model || "NexPulse AI"}
                {item.createdAt
                  ? ` · ${new Date(item.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                  : ""}
              </Text>
            </View>
            {!isUser && item.content && !isActiveStream ? (
              <Pressable
                onPress={() => void handleCopy(item.content, String(index))}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Copy response"
                style={({ pressed }) => [
                  styles.copyIconBtn,
                  { backgroundColor: pressed ? palette.surfacePressed : "transparent" },
                ]}
              >
                <Icon
                  name={copiedKey === String(index) ? "check" : "copy"}
                  size={13}
                  color={copiedKey === String(index) ? palette.success : palette.textMuted}
                />
              </Pressable>
            ) : null}
            {isActiveStream ? (
              <ActivityIndicator size="small" color={palette.accent} />
            ) : null}
          </View>
          {isEmptyStream ? (
            <View style={styles.thinkingRow}>
              <Text style={[TYPOGRAPHY.caption, { color: palette.textSubtle }]}>
                {statusLabel || "Thinking..."}
              </Text>
            </View>
          ) : (
            segments.map((segment, segmentIndex) => {
              if (segment.type === "code") {
                return (
                  <AiCodeBlock
                    key={`${index}-${segmentIndex}`}
                    code={segment.value}
                    language={segment.language || "text"}
                    onInsert={targetFileId ? handleInsertIntoEditor : undefined}
                  />
                );
              }
              const trimmed = segment.value.trim();
              if (!trimmed) return null;
              return isUser ? (
                <Text
                  key={segmentIndex}
                  selectable
                  style={[TYPOGRAPHY.body, { color: palette.text, lineHeight: 21 }]}
                >
                  {trimmed}
                </Text>
              ) : (
                <AiMarkdown key={segmentIndex} content={trimmed} />
              );
            })
          )}
        </View>
      );
    },
    [streaming, messages, statusLabel, targetFileId, handleInsertIntoEditor, handleCopy, copiedKey, palette],
  );

  // ── Render tool activity strip ────────────────────────────────────────

  const renderActivityStrip = useCallback(() => {
    if (activity.length === 0) return null;
    return (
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
    );
  }, [activity, palette]);

  // ── Render status banner ──────────────────────────────────────────────

  const renderStatusBanner = useCallback(() => {
    if (!statusLabel) return null;
    return (
      <View style={[styles.statusBanner, { backgroundColor: palette.surfaceSubtle }]}>
        <ActivityIndicator size="small" color={palette.accent} />
        <Text style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>{statusLabel}</Text>
      </View>
    );
  }, [statusLabel, palette]);

  // ── Render usage strip ────────────────────────────────────────────────

  const renderUsageStrip = useCallback(() => {
    if (!usage) return null;
    return (
      <View style={[styles.usageStrip, { borderTopColor: palette.border }]}>
        <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
          Usage: {usage.inputTokens} in / {usage.outputTokens} out · {formatCost(usage.costUsd || 0)}
          {usage.estimated ? " (estimated)" : ""}
        </Text>
      </View>
    );
  }, [usage, palette, formatCost]);

  // ── Render error banner ───────────────────────────────────────────────

  const renderErrorBanner = useCallback(() => {
    if (!error) return null;
    return (
      <View style={[styles.errorBanner, { backgroundColor: palette.surface, borderColor: palette.danger }]}>
        <Text style={[TYPOGRAPHY.caption, { color: palette.danger, flex: 1 }]}>{error}</Text>
        <Pressable onPress={() => setError(null)}>
          <Icon name="close" size={ICON_SIZES.sm} color={palette.danger} />
        </Pressable>
      </View>
    );
  }, [error, palette]);

  // ── Render context row ────────────────────────────────────────────────

  const renderContextRow = useCallback(() => {
    if (!editorContext) return null;
    return (
      <View
        style={[
          styles.contextRow,
          { backgroundColor: palette.bgElevated, borderTopColor: palette.border },
        ]}
      >
        <Pressable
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
    );
  }, [editorContext, contextAttached, contextFilePath, targetProjectName, palette]);

  // ── Render quick actions ──────────────────────────────────────────────

  const renderQuickActions = useCallback(() => {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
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
    );
  }, [contextLabel, palette]);

  // ── Render model chip ─────────────────────────────────────────────────

  const renderModelChip = useCallback(() => {
    return (
      <Pressable
        onPress={() => setModelModalOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Select AI model"
        style={({ pressed }) => [
          styles.modelChip,
          {
            borderColor: palette.borderSubtle,
            backgroundColor: pressed ? palette.surfacePressed : palette.surface,
          },
        ]}
      >
        <Icon name="cpu" size={12} color={palette.accent} />
        <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.text, maxWidth: 112 }]}>
          {selectedModelLabel}
        </Text>
        <Icon name="chevronDown" size={11} color={palette.textSubtle} />
      </Pressable>
    );
  }, [selectedModelLabel, palette]);

  // ── Render mode bar ───────────────────────────────────────────────────

  const renderModeBar = useCallback(() => {
    return (
      <View style={[styles.modeBar, { borderBottomColor: palette.separator, backgroundColor: palette.surfaceSubtle }]}>
        {/* Wrapping row: every mode stays visible on narrow screens. */}
        <View style={styles.modeWrap}>
          <Pressable
            onPress={() => setManualMode(null)}
            style={({ pressed }) => [
              styles.modeChip,
              {
                backgroundColor:
                  manualMode === null
                    ? palette.accentMuted
                    : pressed
                      ? palette.surfacePressed
                      : "transparent",
                borderColor: manualMode === null ? palette.accent : palette.borderSubtle,
              },
            ]}
          >
            <Icon name="zap" size={12} color={manualMode === null ? palette.accent : palette.textMuted} />
            <Text style={[TYPOGRAPHY.caption, { color: manualMode === null ? palette.accent : palette.textMuted }]}>
              {manualMode === null ? `Auto · ${detectedMode.charAt(0).toUpperCase()}${detectedMode.slice(1)}` : "Auto"}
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
                <Icon
                  name={MODE_ICONS[item.id]}
                  size={12}
                  color={active ? palette.accent : palette.textMuted}
                />
                <Text style={[TYPOGRAPHY.caption, { color: active ? palette.accent : palette.textMuted }]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {messages.some((message) => message.role === "user") && !streaming ? (
          <Pressable onPress={handleRegenerate} style={styles.regenBtn} accessibilityLabel="Regenerate response">
            <Icon name="refresh" size={ICON_SIZES.sm} color={palette.textMuted} />
            <Text style={[TYPOGRAPHY.caption, { color: palette.textMuted }]}>Retry</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }, [manualMode, mode, detectedMode, streaming, handleRegenerate, palette]);

  // ── Render sheet close button (model modal) ───────────────────────────

  const renderModelModalContent = useCallback(() => {
    return (
      <View>
        <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
          Models are reported by the AI service. Availability and entitlements remain server-authoritative.
        </Text>
        {selectedModel && !isModelAvailable(findModel(models, selectedModel)) ? (
          <Text style={[TYPOGRAPHY.micro, { color: palette.warning }]}>
            The selected model is no longer available. Choose another model before sending.
          </Text>
        ) : null}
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
        <FlatList
          data={filteredModels}
          keyExtractor={(model) => model.id}
          style={{ maxHeight: 360, flexGrow: 0 }}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={12}
          windowSize={7}
          ListEmptyComponent={
            <Text style={[TYPOGRAPHY.body, { color: palette.textMuted, padding: SPACING.md }]}>
              No models match these filters. The AI service may not have reported a catalogue.
            </Text>
          }
          renderItem={({ item: model }) => {
            const selected = model.id === selectedModel;
            const available = isModelAvailable(model);
            return (
              <View
                style={[
                  styles.modelRow,
                  {
                    borderColor: selected ? palette.accent : palette.border,
                    backgroundColor: selected ? palette.accentMuted : palette.surface,
                    opacity: available ? 1 : 0.55,
                  },
                ]}
              >
                <Pressable
                  style={styles.flex}
                  disabled={!available}
                  accessibilityState={{ disabled: !available }}
                  onPress={() => void selectModel(model.id)}
                >
                  <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
                    {model.name}
                  </Text>
                  <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: available ? palette.textSubtle : palette.warning }]}>
                    {model.provider || "unknown provider"}
                    {model.contextLength ? ` · ${Math.round(model.contextLength / 1000)}K context` : ""}
                    {isFreeModel(model) ? " · free tier" : ""}
                    {available ? "" : " · unavailable"}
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
                  <Icon name="checkCircle" size={ICON_SIZES.md} color={available ? palette.accent : palette.warning} />
                ) : null}
              </View>
            );
          }}
        />
      </View>
    );
  }, [modelSearch, modelFilter, modelFavorites, modelRecents, providers, palette, selectedModel, selectModel, toggleModelFavorite, filteredModels, models]);

  // ── Render history modal content ──────────────────────────────────────

  const renderHistoryModalContent = useCallback(() => {
    return (
      <>
      <View style={styles.rowBetween}>
        <View
          style={[
            styles.flex,
            styles.historySearch,
            { borderColor: palette.border, backgroundColor: palette.surface },
          ]}
        >
          <Icon name="search" size={ICON_SIZES.sm} color={palette.textSubtle} />
          <TextInput
            value={historySearch}
            onChangeText={setHistorySearch}
            placeholder="Search conversations..."
            placeholderTextColor={palette.textSubtle}
            style={[TYPOGRAPHY.body, styles.flex, { color: palette.text }]}
          />
        </View>
        <Pressable onPress={handleNewConversation} style={[styles.headerPill, { borderColor: palette.accent }]}>
          <Icon name="plus" size={ICON_SIZES.sm} color={palette.accent} />
          <Text style={[TYPOGRAPHY.caption, { color: palette.accent }]}>New</Text>
        </Pressable>
      </View>
      <ScrollView style={{ maxHeight: 400 }}>
        {conversations.length === 0 ? (
          <Text style={[TYPOGRAPHY.body, { color: palette.textMuted }]}>No conversations yet.</Text>
        ) : (
          conversations
            .filter(
              (conversation) =>
                !historySearch.trim() ||
                (conversation.title || "Untitled conversation")
                  .toLowerCase()
                  .includes(historySearch.trim().toLowerCase()),
            )
            .map((conversation) => (
              <View
                key={conversation.id}
                style={[
                  styles.modelRow,
                  {
                    borderColor: conversation.id === activeConvId ? palette.accent : palette.border,
                    backgroundColor: conversation.id === activeConvId ? palette.accentMuted : palette.surface,
                  },
                ]}
              >
                <Pressable style={styles.flex} onPress={() => void handleSelectConversation(conversation)}>
                  <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
                    {conversation.title || "Untitled conversation"}
                  </Text>
                  <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                    {String(conversation.mode || "ask").toUpperCase()}
                    {conversation.updatedAt ? ` · ${relativeTime(conversation.updatedAt)}` : ""}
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
      </>
    );
  }, [conversations, historySearch, activeConvId, handleSelectConversation, handleNewConversation, openRename, handleDeleteConversation, hasMoreConversations, loadingMoreConversations, relativeTime, palette]);

  // ── Render sheet: model ───────────────────────────────────────────────

  const modelSheet = (
    <BottomSheet
      visible={modelModalOpen}
      onClose={() => setModelModalOpen(false)}
      title="Select AI Model"
    >
      {renderModelModalContent()}
    </BottomSheet>
  );

  // ── Render sheet: history ─────────────────────────────────────────────

  const historySheet = (
    <BottomSheet
      visible={historyModalOpen}
      onClose={() => setHistoryModalOpen(false)}
      title="Conversations"
    >
      {renderHistoryModalContent()}
    </BottomSheet>
  );

  // ── Main return ───────────────────────────────────────────────────────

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

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      {/* ── Workspace header ── */}
      <View
        style={[
          styles.aiHeader,
          { backgroundColor: palette.bgElevated, borderBottomColor: palette.border },
        ]}
      >
        {handleGoBack ? (
          <Pressable onPress={handleGoBack} hitSlop={10} accessibilityLabel="Go back">
            <Icon name="chevronLeft" size={ICON_SIZES.lg} color={palette.text} />
          </Pressable>
        ) : null}
        <View style={styles.aiTitle}>
          <Text numberOfLines={1} style={[TYPOGRAPHY.bodySemibold, { color: palette.text }]}>
            NexPulse AI
          </Text>
          <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
            {activeConvId ? targetProjectName : `${targetProjectName} · new chat`}
          </Text>
        </View>
        <Pressable
          onPress={() => setHistoryModalOpen(true)}
          hitSlop={8}
          accessibilityLabel="Conversation history"
          style={styles.headerIcon}
        >
          <Icon name="chats" size={ICON_SIZES.md} color={palette.text} />
        </Pressable>
        <Pressable
          onPress={() => {
            if (!streaming) handleNewConversation();
          }}
          disabled={streaming}
          hitSlop={8}
          accessibilityLabel="New conversation"
          style={styles.headerIcon}
        >
          <Icon
            name="plus"
            size={ICON_SIZES.md}
            color={streaming ? palette.textSubtle : palette.text}
          />
        </Pressable>
        {renderModelChip()}
      </View>

      {/* ── Mode bar ── */}
      {renderModeBar()}

      {/* ── Conversation timeline + composer ── */}
      <KeyboardAwareComposer keyboardVerticalOffset={12}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={palette.accent} />
          </View>
        ) : messages.length === 0 ? (
          renderEmptyState()
        ) : (
          <View style={styles.flex}>
            <FlatList
              ref={listRef}
              data={messages}
              keyExtractor={(item, index) => item.id || `${item.role}-${index}-${item.createdAt || ""}`}
              contentContainerStyle={styles.messageList}
              onScroll={(event) => {
                const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
                setAtBottom(
                  contentOffset.y + layoutMeasurement.height >= contentSize.height - 32,
                );
              }}
              scrollEventThrottle={16}
              onContentSizeChange={() => {
                if (atBottom) listRef.current?.scrollToEnd({ animated: true });
              }}
              renderItem={({ item, index }) => renderMessage(item, index)}
              ListFooterComponent={
                proposals.length > 0 ? (
                  <View style={{ gap: SPACING.sm }}>
                    {proposals.map(renderProposalCard)}
                  </View>
                ) : undefined
              }
            />
            {!atBottom ? (
              <Pressable
                onPress={() => scrollToLatest()}
                accessibilityRole="button"
                accessibilityLabel="Scroll to latest message"
                style={[
                  styles.scrollLatest,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Icon name="arrowDown" size={ICON_SIZES.sm} color={palette.text} />
              </Pressable>
            ) : null}
          </View>
        )}

        {/* ── Activity strip ── */}
        {renderActivityStrip()}

        {/* ── Status banner ── */}
        {renderStatusBanner()}

        {/* ── Usage strip ── */}
        {renderUsageStrip()}

        {/* ── Error banner ── */}
        {renderErrorBanner()}

        {/* ── Context row ── */}
        {renderContextRow()}

        {/* ── Quick actions ── */}
        {renderQuickActions()}

        {/* ── Composer ── */}
        <View
          style={[
            styles.composer,
            {
              borderTopColor: palette.separator,
              backgroundColor: palette.surfaceSubtle,
              paddingBottom: keyboardVisible ? SPACING.sm : Math.max(insets.bottom, SPACING.sm),
            },
          ]}
        >
          <TextInput
            value={input}
            onChangeText={setInput}
            onFocus={() => setComposerFocused(true)}
            onBlur={() => setComposerFocused(false)}
            placeholder={MODE_HINTS[mode]}
            placeholderTextColor={palette.textSubtle}
            multiline
            maxLength={4000}
            style={[
              styles.input,
              TYPOGRAPHY.body,
              {
                color: palette.text,
                backgroundColor: palette.surface,
                borderColor: composerFocused ? palette.accent : palette.borderSubtle,
              },
            ]}
          />
          {streaming ? (
            <Pressable
              onPress={handleStop}
              accessibilityRole="button"
              accessibilityLabel="Stop generation"
              style={({ pressed }) => [
                styles.sendBtn,
                { backgroundColor: palette.danger, opacity: pressed ? 0.85 : 1 },
              ]}
            >
              <Icon name="stop" size={ICON_SIZES.md} color="#fff" />
            </Pressable>
          ) : (
            <Pressable
              onPress={() => void sendPrompt(input)}
              disabled={!input.trim()}
              accessibilityRole="button"
              accessibilityLabel="Send prompt"
              style={({ pressed }) => [
                styles.sendBtn,
                {
                  backgroundColor: input.trim()
                    ? pressed
                      ? palette.accentHover
                      : palette.accent
                    : palette.surface,
                  borderWidth: input.trim() ? 0 : StyleSheet.hairlineWidth,
                  borderColor: palette.borderSubtle,
                },
              ]}
            >
              <Icon
                name="arrowUp"
                size={ICON_SIZES.md}
                color={input.trim() ? palette.onAccent : palette.textDisabled}
              />
            </Pressable>
          )}
        </View>
      </KeyboardAwareComposer>

      {historySheet}
      {modelSheet}

      {renameTarget ? (
        <Modal
          visible
          transparent
          animationType="fade"
          onRequestClose={() => setRenameTarget(null)}
        >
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
      ) : null}
    </SafeAreaView>
  );
}

// ── Styles ──────────────────────────────────────────────────────────────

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
  aiHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
    minHeight: 50,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  aiTitle: {
    flex: 1,
    gap: 1,
  },
  aiMark: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  headerIcon: { padding: 6, borderRadius: RADIUS.sm },
  historySearch: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.sm,
    minHeight: 38,
  },
  modelChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 8,
    paddingVertical: 5,
    maxWidth: 162,
  },
  modeBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modeWrap: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  modeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    minHeight: 28,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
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
  aiEmpty: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: SPACING.xl,
  },
  aiEmptyMark: {
    width: 64,
    height: 64,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  aiSuggestions: {
    alignSelf: "stretch",
    gap: SPACING.sm,
    marginTop: SPACING.xl,
  },
  aiSuggestion: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    minHeight: 44,
  },
  scrollLatest: {
    position: "absolute",
    right: SPACING.lg,
    bottom: SPACING.md,
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  bubble: {
    borderRadius: RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    gap: 6,
  },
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
  diffScroll: { maxHeight: 240, borderTopWidth: StyleSheet.hairlineWidth },
  diffBody: { paddingVertical: 4, minWidth: "100%" },
  diffLine: { fontSize: 11.5, lineHeight: 17, paddingHorizontal: SPACING.sm },
  copyIconBtn: { padding: 4, borderRadius: RADIUS.xs },
  thinkingRow: { paddingVertical: 4 },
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
  activityStrip: { maxHeight: 34, paddingHorizontal: SPACING.lg, flexGrow: 0 },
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
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  contextRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  contextChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: "78%",
  },
  quickActions: { borderTopWidth: StyleSheet.hairlineWidth, flexGrow: 0, maxHeight: 38 },
  quickActionsContent: {
    gap: 6,
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
  },
  quickAction: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    borderRadius: RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.md,
    paddingVertical: 9,
    fontFamily: FONTS.sans.regular,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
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