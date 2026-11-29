import { useCallback, useEffect, useRef, useState } from "react"
import { motion } from "motion/react"
import {
  ArrowUp,
  Bot,
  Check,
  Code2,
  FileCode2,
  FilePlus2,
  FolderPlus,
  Lightbulb,
  MessageCircle,
  Pencil,
  Plus,
  Square,
  Sparkles,
  TestTube2,
  Trash2,
  X,
  Workflow,
} from "lucide-react"
import {
  approveProposal as approveAiProposal,
  chat,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  renameConversation,
  rejectProposal as rejectAiProposal,
  rollbackProposal as rollbackAiProposal,
  listModels,
} from "../../features/ai"
import AiMarkdown from "./AiMarkdown"

const askPrompts = [
  { icon: Lightbulb, label: "Explain this project", prompt: "Explain the structure of this project." },
  { icon: FileCode2, label: "Review the active file", prompt: "Review the active file and suggest improvements." },
  { icon: MessageCircle, label: "Help me debug an issue", prompt: "Help me understand and debug an issue in this project." },
]

const buildPrompts = [
  { icon: FilePlus2, label: "Create a component", prompt: "Create a reusable component for " },
  { icon: FolderPlus, label: "Scaffold a project", prompt: "Scaffold a project for " },
  { icon: TestTube2, label: "Add tests", prompt: "Create tests for the active file." },
]

const agentPrompts = [
  { icon: Workflow, label: "Plan an implementation", prompt: "Inspect the project and prepare an implementation proposal for " },
  { icon: TestTube2, label: "Plan tests and fixes", prompt: "Review the project, identify the necessary tests, and propose the changes." },
  { icon: FileCode2, label: "Trace a bug", prompt: "Trace this bug through the project and prepare a focused fix proposal: " },
]

function AiChatSidebar({
  projectId,
  projectName = "",
  activeFilePath = "",
  editorContext = null,
  dirtyFileIds = [],
  dualPanel = false,
  onProjectChange,
  onProposalActionStateChange,
  onClose,
}) {
  const [mode, setMode] = useState("ask")
  const [prompt, setPrompt] = useState("")
  const [messages, setMessages] = useState([])
  const [conversations, setConversations] = useState([])
  const [conversationId, setConversationId] = useState("")
  const [conversationLoading, setConversationLoading] = useState(true)
  const [conversationPage, setConversationPage] = useState(1)
  const [hasMoreConversations, setHasMoreConversations] = useState(false)
  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false)
  const [renamingConversation, setRenamingConversation] = useState(false)
  const [renameTitle, setRenameTitle] = useState("")
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [proposals, setProposals] = useState([])
  const [deleteConfirmations, setDeleteConfirmations] = useState({})
  const [proposalBusyId, setProposalBusyId] = useState(null)
  const [activity, setActivity] = useState("")
  const [activityEvents, setActivityEvents] = useState([])
  const [error, setError] = useState("")
  const [models, setModels] = useState([])
  const [selectedModel, setSelectedModel] = useState("")
  const [sending, setSending] = useState(false)
  const promptRef = useRef(null)
  const formRef = useRef(null)
  const abortRef = useRef(null)
  const messagesEndRef = useRef(null)
  const suggestedPrompts =
    mode === "ask" ? askPrompts : mode === "build" ? buildPrompts : agentPrompts
  const composerPlaceholder =
    mode === "ask"
      ? "Ask a question about your project..."
      : mode === "build"
        ? "Describe the changes you want to make..."
        : "Give the agent a task to investigate and complete..."
  const recordActivity = (message, type = "info") => {
    setActivityEvents((current) => [...current.slice(-9), { message, type }])
  }

  const loadConversation = useCallback(
    async (id, signal) => {
      const conversation = await getConversation(id, projectId, { signal })
      setConversationId(conversation.id)
      setMode(conversation.mode)
      setSelectedModel(conversation.model || "")
      setMessages(conversation.messages)
      setProposals(
        conversation.proposals.map((proposal) => ({
          ...proposal,
          editorContextSnapshot: null,
        })),
      )
      setDeleteConfirmations({})
      setRenamingConversation(false)
      setConfirmingDelete(false)
      setError("")
    },
    [projectId],
  )

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const result = await listModels()
        if (!active) return
        setModels(result.models || [])
      } catch (requestError) {
        if (active) setError(requestError.message || "Could not load AI models.")
      }
    }
    load()
    return () => {
      active = false
    }
  }, [projectId])

  const startNewConversation = () => {
    if (sending || conversationLoading) return
    setConversationId("")
    setMessages([])
    setProposals([])
    setDeleteConfirmations({})
    setRenamingConversation(false)
    setConfirmingDelete(false)
    setError("")
  }

  const loadMoreConversations = async () => {
    if (!hasMoreConversations || loadingMoreConversations) return
    const nextPage = conversationPage + 1
    setLoadingMoreConversations(true)
    try {
      const result = await listConversations(projectId, { page: nextPage })
      setConversations((current) => {
        const knownIds = new Set(current.map((item) => item.id))
        return [
          ...current,
          ...result.conversations.filter((item) => !knownIds.has(item.id)),
        ]
      })
      setConversationPage(result.page)
      setHasMoreConversations(result.hasMore)
    } catch (requestError) {
      setError(requestError.message || "Could not load older conversations.")
    } finally {
      setLoadingMoreConversations(false)
    }
  }

  const saveConversationRename = async () => {
    const title = renameTitle.trim()
    if (!conversationId || !title || title.length > 100) {
      setError("Conversation titles must be between 1 and 100 characters.")
      return
    }
    try {
      const result = await renameConversation(conversationId, projectId, title)
      setConversations((current) =>
        current.map((item) => (item.id === result.id ? { ...item, title: result.title } : item)),
      )
      setRenamingConversation(false)
      setError("")
    } catch (requestError) {
      setError(requestError.message || "Could not rename this conversation.")
    }
  }

  const removeConversation = async () => {
    if (!conversationId) return
    if (!confirmingDelete) {
      setConfirmingDelete(true)
      return
    }
    try {
      await deleteConversation(conversationId, projectId)
      const remaining = conversations.filter((item) => item.id !== conversationId)
      setConversations(remaining)
      setConfirmingDelete(false)
      if (remaining.length) {
        setConversationLoading(true)
        try {
          await loadConversation(remaining[0].id)
        } finally {
          setConversationLoading(false)
        }
      } else if (hasMoreConversations) {
        setConversationLoading(true)
        try {
          const result = await listConversations(projectId, { page: 1 })
          setConversations(result.conversations)
          setConversationPage(result.page)
          setHasMoreConversations(result.hasMore)
          if (result.conversations.length) {
            await loadConversation(result.conversations[0].id)
          } else {
            setConversationId("")
            setMessages([])
            setProposals([])
          }
        } finally {
          setConversationLoading(false)
        }
      } else {
        setConversationId("")
        setMessages([])
        setProposals([])
      }
      setError("")
    } catch (requestError) {
      setError(requestError.message || "Could not delete this conversation.")
    }
  }

  const proposalBufferConflict = (proposal) => {
    const snapshot = proposal.editorContextSnapshot
    const editorContextChanged =
      proposal.editorContextFileId &&
      (String(editorContext?.fileId || "") !== String(proposal.editorContextFileId) ||
        editorContext?.filePath !== proposal.editorContextPath ||
        (snapshot && editorContext?.content !== snapshot.content))
    const dirtyIds = new Set(dirtyFileIds)
    const dirtyTargetConflict = proposal.changes?.some((change) => {
      return Boolean(change.fileId && dirtyIds.has(change.fileId))
    })
    return Boolean(editorContextChanged || dirtyTargetConflict)
  }

  const runProposalAction = async (proposal, action) => {
    setError("")
    setProposalBusyId(proposal.id)
    if (action !== "reject") onProposalActionStateChange?.(true)
    setProposals((current) =>
      current.map((item) =>
        item.id === proposal.id
          ? {
              ...item,
              status:
                action === "approve"
                  ? "applying"
                  : action === "reject"
                    ? "rejecting"
                    : "rolling_back",
            }
          : item,
      ),
    )

    try {
      const request = { proposalId: proposal.id, projectId, editorContext }
      const result =
        action === "approve"
          ? await approveAiProposal({
              ...request,
              confirmDeletions: Boolean(deleteConfirmations[proposal.id]),
            })
          : action === "reject"
            ? await rejectAiProposal(request)
            : await rollbackAiProposal(request)
      setProposals((current) =>
        current.map((item) => (item.id === proposal.id ? { ...item, status: result.status } : item)),
      )
      if (result.status === "applied" || result.status === "rolled_back") {
        await onProjectChange?.({ changes: result.changes, editorContext })
      }
    } catch (requestError) {
      setError(requestError.message || `Could not ${action} this proposal.`)
      setProposals((current) =>
        current.map((item) =>
          item.id === proposal.id
            ? { ...item, status: requestError.proposalStatus || proposal.status }
            : item,
        ),
      )
    } finally {
      setProposalBusyId(null)
      if (action !== "reject") onProposalActionStateChange?.(false)
    }
  }

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, activity, activityEvents])

  useEffect(() => () => abortRef.current?.abort(), [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const initialize = async () => {
      setConversationLoading(true)
      setMode("ask")
      setMessages([])
      setProposals([])
      setConversationId("")
      try {
        const result = await listConversations(projectId, { signal: controller.signal })
        if (!active) return
        setConversations(result.conversations)
        setConversationPage(result.page)
        setHasMoreConversations(result.hasMore)
        if (result.conversations.length) {
          await loadConversation(result.conversations[0].id, controller.signal)
        }
      } catch (requestError) {
        if (active && !controller.signal.aborted) {
          setError(requestError.message || "Could not load AI conversations.")
        }
      } finally {
        if (active) setConversationLoading(false)
      }
    }
    initialize()
    return () => {
      active = false
      controller.abort()
    }
  }, [projectId, loadConversation])

  const sendMessage = async (event, overrideMessage) => {
    event?.preventDefault?.()
    const message = (overrideMessage ?? prompt).trim()
    if (!message || sending || conversationLoading || !projectId) return
    if (activeFilePath && !editorContext) {
      setError("The active file is still loading or needs a refresh. Wait for it to finish loading, then retry.");
      return;
    }

    const turnId = globalThis.crypto.randomUUID()
    const controller = new AbortController()
    abortRef.current = controller
    setPrompt("")
    setError("")
    setActivity("")
    setActivityEvents([])
    setSending(true)
    const timestamp = new Date().toISOString()
    setMessages((current) => [
      ...current,
      { role: "user", content: message, createdAt: timestamp },
      { role: "assistant", content: "", createdAt: timestamp },
    ])

    try {
      let requestConversationId = conversationId
      if (!requestConversationId) {
        const created = await createConversation(projectId, mode)
        requestConversationId = created.id
        setConversationId(created.id)
        setConversations((current) => [
          created,
          ...current.filter((item) => item.id !== created.id),
        ].slice(0, 50))
      }

      for await (const item of chat({
        projectId,
        conversationId: requestConversationId,
        turnId,
        message,
        mode,
        model: selectedModel,
        editorContext,
        signal: controller.signal,
      })) {
        const data = item.data
        if (item.event === "retry") {
          recordActivity("Connection interrupted; safely retrying this turn", "retry")
        } else if (item.event === "start") {
          if (data?.conversationId) {
            setConversationId(data.conversationId)
            setConversations((current) => {
              const existing = current.find((item) => item.id === data.conversationId)
              return [
                {
                  id: data.conversationId,
                  title: existing?.title || message.slice(0, 100),
                  mode,
                  updatedAt: new Date().toISOString(),
                },
                ...current.filter((item) => item.id !== data.conversationId),
              ].slice(0, 50)
            })
          }
          recordActivity("AI task started", "start")
        } else if (item.event === "message" && typeof data?.content === "string") {
          setMessages((current) => {
            const next = [...current]
            next[next.length - 1] = { ...next[next.length - 1], content: data.content }
            return next
          })
          setActivity("")
        } else if (item.event === "tool_start") {
          const label =
            data?.tool === "get_tree"
              ? "Exploring project files"
              : data?.tool === "get_file"
                ? "Reading a project file"
                : data?.tool === "propose_changes"
                  ? "Preparing a change proposal"
                  : "Using a project tool"
          setActivity(`Step ${data?.step || ""}: ${label}`)
          recordActivity(`Step ${data?.step || ""}: ${label}`, "tool")
        } else if (item.event === "tool_result") {
          recordActivity(data?.summary || "Project tool completed", "success")
          setActivity("")
        } else if (item.event === "tool_error") {
          recordActivity(data?.message || "A project tool failed", "error")
          setActivity("")
        } else if (item.event === "proposal_created" && data?.proposal?.id) {
          setProposals((current) => {
            const existing = current.find((proposal) => proposal.id === data.proposal.id)
            const nextProposal = {
              ...existing,
              ...data.proposal,
              editorContextSnapshot: existing?.editorContextSnapshot || editorContext,
            }
            return existing
              ? current.map((proposal) =>
                  proposal.id === data.proposal.id ? nextProposal : proposal,
                )
              : [...current, nextProposal]
          })
          setActivity("Review the proposed changes before applying them.")
          recordActivity(
            `Prepared ${data.proposal.changes?.length || 0} change(s) for review`,
            "proposal",
          )
        } else if (item.event === "done") {
          if (typeof data?.message === "string" && data.message) {
            setMessages((current) => {
              const next = [...current]
              const last = next[next.length - 1]
              if (last?.role === "assistant" && !last.content?.trim()) {
                next[next.length - 1] = { ...last, content: data.message }
              }
              return next
            })
          }
          setActivity("")
          recordActivity("AI task completed", "success")
          const completedConversationId = data?.conversationId || conversationId
          setConversations((current) => {
            const existing = current.find((item) => item.id === completedConversationId)
            const title = existing?.title === "New chat" ? message.slice(0, 100) : existing?.title || message.slice(0, 100)
            return [
              {
                id: completedConversationId,
                title,
                mode,
                updatedAt: new Date().toISOString(),
              },
              ...current.filter((item) => item.id !== completedConversationId),
            ].slice(0, 50)
          })
        } else if (item.event === "error") {
          throw new Error(data?.message || "AI request failed")
        } else if (item.event.endsWith("_created") || item.event.endsWith("_updated") || item.event.endsWith("_deleted")) {
          setActivity(item.event.replaceAll("_", " "))
          onProjectChange?.()
        }
      }
    } catch (requestError) {
      if (controller.signal.aborted || requestError.name === "AbortError") {
        recordActivity("Generation stopped", "cancelled")
      } else {
        const errorMessage = requestError.message || "Could not reach the AI service."
        setMessages((current) => {
          const next = [...current]
          const last = next[next.length - 1]
          if (last?.role === "assistant" && !last.content?.trim()) {
            next[next.length - 1] = { ...last, content: errorMessage }
          }
          return next
        })
        setError(errorMessage)
        recordActivity("AI task failed", "error")
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      setSending(false)
      setActivity("")
    }
  }

  const regenerateResponse = async () => {
    const lastUser = [...messages].reverse().find((item) => item.role === "user")
    const lastUserIndex = messages.map((item) => item.role).lastIndexOf("user")
    if (!lastUser || sending || conversationLoading || !projectId) return
    const content = typeof lastUser.content === "string" ? lastUser.content : ""
    setMessages((current) => current.slice(0, lastUserIndex + 1))
    await sendMessage({ preventDefault: () => {} }, content)
  }

  const selectPrompt = (value) => {
    setPrompt(value)
    promptRef.current?.focus()
  }

  return (
    <motion.aside
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 12 }}
      transition={{ duration: 0.16 }}
      aria-label="AI chat sidebar"
      className={`absolute inset-y-0 right-0 z-50 flex h-full w-[min(320px,calc(100vw-3.5rem))] min-w-0 shrink-0 flex-col border-l border-line bg-panel text-graphite shadow-2xl shadow-black/20 dark:border-line-dark dark:bg-ink-900 dark:text-mist max-sm:w-[min(320px,calc(100vw-3.5rem))] sm:relative sm:inset-auto sm:z-auto sm:min-w-64 sm:shadow-none ${
        dualPanel ? "max-sm:w-[calc(50vw_-_1.75rem)]" : ""
      }`}
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-line px-3 dark:border-line-dark">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-300">
            <Bot size={16} />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[12.5px] font-semibold">AI Chat</h2>
            <p className="truncate text-[10px] text-subtle dark:text-faint">Ask, build, or plan with Agent</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <select
            aria-label="AI model"
            value={selectedModel}
            onChange={(event) => setSelectedModel(event.target.value)}
            className="min-w-0 flex-1 rounded-md border border-line bg-panel px-2 py-1.5 text-[10px] text-graphite outline-none focus:border-brand-500/50 disabled:opacity-50 dark:border-line-dark dark:bg-ink-900 dark:text-mist"
          >
            {models.length ? (
              models.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.provider ? `${entry.provider} - ` : ""}{entry.name}
                </option>
              ))
            ) : (
              <option value="">Default model</option>
            )}
          </select>
          <button
            type="button"
            onClick={startNewConversation}
            disabled={sending || conversationLoading}
            aria-label="Start a new conversation"
            title="New conversation"
            className="rounded-md p-1.5 text-subtle transition-colors hover:bg-hover hover:text-graphite disabled:opacity-40 dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI chat"
            title="Close AI chat"
            className="rounded-md p-1.5 text-subtle transition-colors hover:bg-hover hover:text-graphite dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
          >
            <X size={14} />
          </button>
        </div>
      </header>

      <div className="shrink-0 px-3 pt-3">
        <div
          role="tablist"
          aria-label="AI assistant mode"
          className="grid grid-cols-3 rounded-lg bg-hover/80 p-1 dark:bg-ink-950"
        >
          {[
            { id: "ask", label: "Ask", icon: MessageCircle },
            { id: "build", label: "Build", icon: Code2 },
            { id: "agent", label: "Agent", icon: Workflow },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              onClick={() => setMode(id)}
              disabled={sending || conversationLoading}
              className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 ${
                mode === id
                  ? "bg-panel text-graphite shadow-sm dark:bg-ink-800 dark:text-mist"
                  : "text-subtle hover:text-graphite dark:text-faint dark:hover:text-mist"
              }`}
            >
              <Icon size={13} />
              {label}
            </button>
          ))}
        </div>
        {renamingConversation ? (
          <div className="mt-2 flex gap-1">
            <input
              aria-label="Conversation title"
              maxLength={100}
              value={renameTitle}
              onChange={(event) => setRenameTitle(event.target.value)}
              className="min-w-0 flex-1 rounded-md border border-line bg-panel px-2 py-1.5 text-[10px] outline-none focus:border-brand-500/50 dark:border-line-dark dark:bg-ink-900"
            />
            <button
              type="button"
              onClick={saveConversationRename}
              title="Save conversation title"
              aria-label="Save conversation title"
              className="rounded-md border border-line px-1.5 text-muted hover:bg-hover dark:border-line-dark dark:text-mist-muted dark:hover:bg-ink-800"
            >
              <Check size={12} />
            </button>
            <button
              type="button"
              onClick={() => setRenamingConversation(false)}
              title="Cancel rename"
              aria-label="Cancel rename"
              className="rounded-md border border-line px-1.5 text-muted hover:bg-hover dark:border-line-dark dark:text-mist-muted dark:hover:bg-ink-800"
            >
              <X size={12} />
            </button>
          </div>
        ) : (
          <div className="mt-2 flex gap-1">
            <select
              aria-label="AI conversation"
              value={conversationId}
              disabled={conversationLoading || sending}
              onChange={async (event) => {
                try {
                  await loadConversation(event.target.value)
                } catch (requestError) {
                  setError(requestError.message || "Could not load this conversation.")
                }
              }}
              className="min-w-0 flex-1 rounded-md border border-line bg-panel px-2 py-1.5 text-[10px] text-graphite outline-none focus:border-brand-500/50 disabled:opacity-50 dark:border-line-dark dark:bg-ink-900 dark:text-mist"
            >
              <option value="" disabled>
                {conversationLoading ? "Loading conversations..." : "New conversation"}
              </option>
              {conversations.map((conversation) => (
                <option key={conversation.id} value={conversation.id}>
                  {conversation.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!conversationId || conversationLoading || sending}
              onClick={() => {
                const current = conversations.find((item) => item.id === conversationId)
                setRenameTitle(current?.title || "")
                setRenamingConversation(true)
              }}
              title="Rename conversation"
              aria-label="Rename conversation"
              className="rounded-md border border-line px-1.5 text-muted hover:bg-hover disabled:opacity-40 dark:border-line-dark dark:text-mist-muted dark:hover:bg-ink-800"
            >
              <Pencil size={12} />
            </button>
            <button
              type="button"
              disabled={!conversationId || conversationLoading || sending}
              onClick={removeConversation}
              title={confirmingDelete ? "Confirm delete conversation" : "Delete conversation"}
              aria-label={confirmingDelete ? "Confirm delete conversation" : "Delete conversation"}
              className="rounded-md border border-line px-1.5 text-muted hover:bg-hover disabled:opacity-40 dark:border-line-dark dark:text-mist-muted dark:hover:bg-ink-800"
            >
              {confirmingDelete ? <Check size={12} /> : <Trash2 size={12} />}
            </button>
          </div>
        )}
        {confirmingDelete && conversationId && (
          <p role="alert" className="mt-1 flex items-center justify-between gap-2 text-[9px] text-red-600 dark:text-red-300">
            <span>Delete this conversation and pending proposals? Roll back applied changes first.</span>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="shrink-0 underline"
            >
              Cancel
            </button>
          </p>
        )}
        {hasMoreConversations && !renamingConversation && (
          <button
            type="button"
            onClick={loadMoreConversations}
            disabled={loadingMoreConversations || conversationLoading || sending}
            className="mt-1 text-left text-[9px] text-brand-700 hover:underline disabled:opacity-50 dark:text-brand-300"
          >
            {loadingMoreConversations ? "Loading older conversations..." : "Load older conversations"}
          </button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-4">
        {!messages.length && <div className="mb-5 flex flex-col items-center px-2 pt-5 text-center">
          <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-brand-500/15 bg-brand-500/10 text-brand-600 dark:text-brand-300">
            <Sparkles size={20} />
          </span>
          <h3 className="text-[13px] font-semibold">
            {mode === "ask"
              ? "What are you working on?"
              : mode === "build"
                ? "Build with your project"
                : "Plan and stage a task"}
          </h3>
          <p className="mt-1.5 max-w-56 text-[11px] leading-relaxed text-subtle dark:text-faint">
            {mode === "ask"
              ? "Ask about your code, explore ideas, or get help with your project."
              : mode === "build"
                ? "Generate files, add features, or scaffold a project from a prompt."
                : "The agent can inspect multiple files and prepare one proposal. You approve every change."}
          </p>
        </div>}

        {!messages.length && <>
          <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-subtle dark:text-faint">
            {mode === "ask" ? "Try asking" : mode === "build" ? "Build actions" : "Agent tasks"}
          </p>
          <div className="flex flex-col gap-1.5">
            {suggestedPrompts.map(({ icon: Icon, label, prompt: value }) => (
              <button
                key={label}
                type="button"
                onClick={() => selectPrompt(value)}
                className="flex items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-2 text-left text-[11px] text-muted transition-colors hover:border-brand-500/30 hover:bg-hover hover:text-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 dark:border-line-dark dark:bg-ink-850 dark:text-mist-muted dark:hover:bg-ink-800 dark:hover:text-mist"
              >
                <Icon size={13} className="shrink-0 text-brand-600 dark:text-brand-300" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </>}

        <div className="flex flex-col gap-3" aria-live="polite">
          {messages.map((item, index) => (
            <div
              key={`${index}-${item.role}`}
              className={`max-w-[95%] break-words rounded-xl px-3 py-2 text-[11.5px] leading-relaxed ${
                item.role === "user"
                  ? "self-end bg-brand-600 text-white"
                  : "self-start border border-line bg-panel text-graphite dark:border-line-dark dark:bg-ink-850 dark:text-mist"
              }`}
            >
              {item.role === "assistant" ? (
                <AiMarkdown content={item.content || (sending && index === messages.length - 1 ? "Thinking..." : "")} />
              ) : (
                <p className="whitespace-pre-wrap">{item.content}</p>
              )}
              {typeof item.createdAt === "string" && (
                <p
                  className={`mt-1 text-[9px] ${item.role === "user" ? "text-white/70" : "text-subtle dark:text-faint"}`}
                >
                  {new Date(item.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </p>
              )}
              {item.role === "assistant" && index === messages.length - 1 && item.content && !sending && (
                <button
                  type="button"
                  onClick={regenerateResponse}
                  className="mt-1 text-[9.5px] text-subtle transition-colors hover:text-graphite dark:text-faint dark:hover:text-mist"
                  aria-label="Regenerate response"
                >
                  Regenerate
                </button>
              )}
            </div>
          ))}
          {proposals.map((proposal) => (
            <section
              key={proposal.id}
              aria-label="AI change proposal"
              className="rounded-xl border border-brand-500/25 bg-brand-500/5 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11.5px] font-semibold">Proposed changes</h3>
                <span className="shrink-0 rounded-full bg-hover px-2 py-0.5 text-[9px] text-subtle dark:bg-ink-800 dark:text-faint">
                  {proposal.status === "pending"
                    ? "Awaiting review"
                    : proposal.status.replaceAll("_", " ")}
                </span>
              </div>
              <p className="mt-1 text-[10.5px] leading-relaxed text-muted dark:text-mist-muted">
                {proposal.summary}
              </p>
              <div className="mt-2 flex flex-col gap-1.5">
                {proposal.changes?.map((change, changeIndex) => (
                  <details key={`${proposal.id}-${changeIndex}`} className="rounded-lg bg-panel/80 p-2 dark:bg-ink-900/80">
                    <summary className="cursor-pointer break-all text-[10px] font-medium">
                      {change.operation.replaceAll("_", " ")} ·{" "}
                      {change.previousPath && change.previousPath !== change.path
                        ? `${change.previousPath} -> ${change.path}`
                        : change.path}
                    </summary>
                    <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface p-2 font-mono text-[9px] leading-relaxed text-muted dark:bg-ink-950 dark:text-mist-muted">
                      {change.diff}
                    </pre>
                  </details>
                ))}
              </div>
              {proposal.status === "pending" && (
                <>
                  {proposalBufferConflict(proposal) && (
                    <p className="mt-2 text-[9.5px] leading-relaxed text-amber-700 dark:text-amber-300">
                      The editor buffer changed or a target file has unsaved edits. Save target files, then review the proposal again before applying.
                    </p>
                  )}
                  {proposal.changes?.some((change) => change.operation === "delete_file") && (
                    <label className="mt-2 flex cursor-pointer items-start gap-2 text-[9.5px] leading-relaxed text-red-600 dark:text-red-300">
                      <input
                        type="checkbox"
                        checked={Boolean(deleteConfirmations[proposal.id])}
                        onChange={(event) =>
                          setDeleteConfirmations((current) => ({
                            ...current,
                            [proposal.id]: event.target.checked,
                          }))
                        }
                        className="mt-0.5 accent-red-500"
                      />
                      I confirm the listed file deletion{proposal.changes.filter((change) => change.operation === "delete_file").length === 1 ? "" : "s"}.
                    </label>
                  )}
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={sending || proposalBusyId !== null}
                      onClick={() => runProposalAction(proposal, "reject")}
                      className="rounded-lg border border-line px-2.5 py-1.5 text-[10px] font-medium text-muted hover:bg-hover disabled:opacity-50 dark:border-line-dark dark:text-mist-muted dark:hover:bg-ink-800"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={
                        sending ||
                        proposalBusyId !== null ||
                        proposalBufferConflict(proposal) ||
                        (proposal.changes?.some((change) => change.operation === "delete_file") &&
                          !deleteConfirmations[proposal.id])
                      }
                      onClick={() => runProposalAction(proposal, "approve")}
                      className="rounded-lg bg-brand-600 px-2.5 py-1.5 text-[10px] font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Approve & apply
                    </button>
                  </div>
                </>
              )}
              {(proposal.status === "applied" || proposal.status === "rollback_failed") && (
                <div className="mt-3 flex items-center justify-between gap-2">
                  <p className="text-[9.5px] text-green-700 dark:text-green-300">
                    {proposal.status === "applied"
                      ? "Applied. You can roll back while files remain unchanged."
                      : "Rollback needs attention; retry if no project files changed."}
                  </p>
                  <button
                    type="button"
                    disabled={sending || proposalBusyId !== null}
                    onClick={() => runProposalAction(proposal, "rollback")}
                    className="shrink-0 rounded-lg border border-line px-2.5 py-1.5 text-[10px] font-medium text-muted hover:bg-hover disabled:opacity-50 dark:border-line-dark dark:text-mist-muted dark:hover:bg-ink-800"
                  >
                    {proposal.status === "applied" ? "Roll back" : "Retry rollback"}
                  </button>
                </div>
              )}
              {proposal.status !== "pending" && proposal.status !== "applied" && (
                <p className="mt-2 text-[9.5px] text-subtle dark:text-faint">
                  Proposal status: {proposal.status.replaceAll("_", " ")}.
                </p>
              )}
              {proposal.status === "pending" && (
                <p className="mt-2 text-[9px] text-subtle dark:text-faint">
                  Nothing is written until you approve.
                </p>
              )}
            </section>
          ))}
          {activity && <p className="text-[10px] text-subtle dark:text-faint">{activity}</p>}
          {activityEvents.length > 0 && (
            <ol aria-label="AI task progress" className="mt-1 flex flex-col gap-1">
              {activityEvents.map((event, index) => (
                <li
                  key={`${index}-${event.message}`}
                  className={`text-[9px] ${
                    event.type === "error" || event.type === "cancelled"
                      ? "text-amber-700 dark:text-amber-300"
                      : "text-subtle dark:text-faint"
                  }`}
                >
                  {event.message}
                </li>
              ))}
            </ol>
          )}
          {error && <p role="alert" className="text-[10.5px] text-red-600 dark:text-red-300">{error}</p>}
          <div ref={messagesEndRef} />
        </div>
      </div>

      <div className="shrink-0 border-t border-line p-3 dark:border-line-dark">
        <div className="mb-2 flex min-w-0 items-center gap-1.5 text-[10px] text-subtle dark:text-faint">
          <FileCode2 size={12} className="shrink-0" />
          <span className="truncate" title={activeFilePath || projectName}>
            {activeFilePath || projectName || "No project context"}
          </span>
        </div>
        <form
          onSubmit={sendMessage}
          ref={formRef}
          className="rounded-xl border border-line bg-surface p-2 focus-within:border-brand-500/50 dark:border-line-dark dark:bg-ink-950"
        >
          <textarea
            ref={promptRef}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault()
                formRef.current?.requestSubmit()
              }
              if (event.key === "Escape") {
                abortRef.current?.abort()
              }
            }}
            rows={3}
            maxLength={4000}
            aria-label="Message AI assistant"
            placeholder={composerPlaceholder}
            disabled={sending || conversationLoading}
            className="max-h-32 min-h-16 w-full resize-y bg-transparent px-1 py-0.5 text-[11.5px] leading-relaxed text-graphite outline-none placeholder:text-faint dark:text-mist dark:placeholder:text-faint"
          />
          <div className="flex items-center justify-between px-0.5 pt-1">
            <span className="text-[9.5px] text-faint">
              {mode === "ask"
                ? "Read-only · project files stay unchanged"
                : "Review proposals before they change files"}
            </span>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              disabled={!sending}
              title="Stop generating"
              aria-label="Stop generating"
              className="mr-1 flex h-7 w-7 items-center justify-center rounded-lg border border-line text-muted transition-colors hover:bg-hover disabled:hidden dark:border-line-dark dark:text-mist-muted dark:hover:bg-ink-800"
            >
              <Square size={12} fill="currentColor" />
            </button>
            <button
              type="submit"
              disabled={sending || conversationLoading || !prompt.trim() || !projectId}
              title={!projectId ? "Project context is required" : "Send message"}
              aria-label="Send message"
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 text-white transition-colors hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-brand-600/35 disabled:text-white/70"
            >
              <ArrowUp size={15} />
            </button>
          </div>
        </form>
        <p className="mt-2 text-center text-[9px] text-faint">
          {conversationLoading
            ? "Loading conversations..."
            : sending
              ? "AI is working..."
              : error || "Messages are sent securely through the gateway."}
        </p>
      </div>
    </motion.aside>
  )
}

export default AiChatSidebar
