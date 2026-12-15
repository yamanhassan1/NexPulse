import { useCallback, useEffect, useRef, useState } from "react"
import { motion } from "motion/react"
import {
  ArrowDown,
  Bot,
  ChevronsLeft,
  FileCode2,
  FilePlus2,
  FolderPlus,
  Lightbulb,
  MessageCircle,
  TestTube2,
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
import useAiSidebarResize, { AI_SIDEBAR_COLLAPSED, AI_SIDEBAR_MAX, AI_SIDEBAR_MIN } from "../../hooks/useAiSidebarResize"
import { getAiMode } from "./ai/modes"
import { detectAiMode } from "../../utils/aiModeDetection"
import AiComposer from "./ai/AiComposer"
import AiContextPanel from "./ai/AiContextPanel"
import AiConversation from "./ai/AiConversation"
import AiFileChangeReview from "./ai/AiFileChangeReview"
import AiHistoryPanel from "./ai/AiHistoryPanel"
import AiResizeHandle from "./ai/AiResizeHandle"
import AiSidebarHeader from "./ai/AiSidebarHeader"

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
  // null = Auto (mode inferred from the prompt); an id pins the mode.
  const [manualMode, setManualMode] = useState(null)
  const [prompt, setPrompt] = useState("")
  const [messages, setMessages] = useState([])
  const [conversations, setConversations] = useState([])
  const [conversationId, setConversationId] = useState("")
  const [conversationLoading, setConversationLoading] = useState(true)
  const [conversationPage, setConversationPage] = useState(1)
  const [hasMoreConversations, setHasMoreConversations] = useState(false)
  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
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
  const abortRef = useRef(null)
  const messagesEndRef = useRef(null)
  const scrollRef = useRef(null)
  const nearBottomRef = useRef(true)
  const [atBottom, setAtBottom] = useState(true)

  const {
    width,
    collapsed,
    expand,
    toggleCollapsed,
    dragging,
    startDrag,
    onHandleKeyDown,
    cycleWidth,
  } = useAiSidebarResize()

  const detectedMode = detectAiMode(prompt)
  const mode = manualMode ?? detectedMode
  const modeMeta = getAiMode(mode)
  const suggestedPrompts =
    mode === "ask" ? askPrompts : mode === "build" ? buildPrompts : agentPrompts
  const composerPlaceholder =
    mode === "ask"
      ? "Ask a question about your project..."
      : mode === "build"
        ? "Describe the changes you want to make..."
        : "Give the agent a task to investigate and complete..."
  const modelName = models.find((entry) => entry.id === selectedModel)?.name || "Default model"
  const recordActivity = (message, type = "info") => {
    setActivityEvents((current) => [...current.slice(-9), { message, type }])
  }

  const loadConversation = useCallback(
    async (id, signal) => {
      const conversation = await getConversation(id, projectId, { signal })
      setConversationId(conversation.id)
      setManualMode(conversation.mode)
      setSelectedModel(conversation.model || "")
      setMessages(conversation.messages)
      setProposals(
        conversation.proposals.map((proposal) => ({
          ...proposal,
          editorContextSnapshot: null,
        })),
      )
      setDeleteConfirmations({})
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
    setManualMode(null)
    setError("")
    setHistoryOpen(false)
  }

  const selectConversation = async (id) => {
    if (!id || id === conversationId) {
      setHistoryOpen(false)
      return
    }
    setConversationLoading(true)
    try {
      await loadConversation(id)
      setHistoryOpen(false)
    } catch (requestError) {
      setError(requestError.message || "Could not load this conversation.")
    } finally {
      setConversationLoading(false)
    }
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

  const renameConversationById = async (id, title) => {
    try {
      const result = await renameConversation(id, projectId, title)
      setConversations((current) =>
        current.map((item) => (item.id === result.id ? { ...item, title: result.title } : item)),
      )
      setError("")
      return true
    } catch (requestError) {
      setError(requestError.message || "Could not rename this conversation.")
      return false
    }
  }

  const removeConversationById = async (id) => {
    try {
      await deleteConversation(id, projectId)
      const remaining = conversations.filter((item) => item.id !== id)
      setConversations(remaining)
      if (id === conversationId) {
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
      }
      setError("")
      return true
    } catch (requestError) {
      setError(requestError.message || "Could not delete this conversation.")
      return false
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

  // Follow new output only while the user is already near the bottom, so
  // scrolling up to read earlier messages is never yanked away mid-stream.
  const handleScroll = () => {
    const element = scrollRef.current
    if (!element) return
    const nearBottom =
      element.scrollHeight - element.scrollTop - element.clientHeight < 120
    nearBottomRef.current = nearBottom
    setAtBottom(nearBottom)
  }

  const jumpToLatest = () => {
    const element = scrollRef.current
    nearBottomRef.current = true
    setAtBottom(true)
    if (element) {
      element.scrollTo({ top: element.scrollHeight, behavior: "smooth" })
    } else {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
    }
  }

  useEffect(() => {
    if (!nearBottomRef.current) return
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, activity, activityEvents])

  useEffect(() => () => abortRef.current?.abort(), [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const initialize = async () => {
      setConversationLoading(true)
      setManualMode(null)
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
      setError("The active file is still loading or needs a refresh. Wait for it to finish loading, then retry.")
      return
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
              const existing = current.find((entry) => entry.id === data.conversationId)
              return [
                {
                  id: data.conversationId,
                  title: existing?.title || message.slice(0, 100),
                  mode,
                  updatedAt: new Date().toISOString(),
                },
                ...current.filter((entry) => entry.id !== data.conversationId),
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
            const existing = current.find((entry) => entry.id === completedConversationId)
            const title = existing?.title === "New chat" ? message.slice(0, 100) : existing?.title || message.slice(0, 100)
            return [
              {
                id: completedConversationId,
                title,
                mode,
                updatedAt: new Date().toISOString(),
              },
              ...current.filter((entry) => entry.id !== completedConversationId),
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

  const widthStyle = collapsed
    ? AI_SIDEBAR_COLLAPSED
    : `min(${width}px, ${dualPanel ? "calc(50vw - 1.75rem)" : "calc(100vw - 3.5rem)"})`

  return (
    <motion.aside
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 12 }}
      transition={{ duration: 0.16 }}
      aria-label="AI chat sidebar"
      style={{ width: widthStyle }}
      className="absolute inset-y-0 right-0 z-50 flex h-full min-w-0 shrink-0 flex-col border-l border-line bg-panel text-graphite shadow-2xl shadow-black/20 dark:border-line-dark dark:bg-ink-900 dark:text-mist sm:relative sm:inset-auto sm:z-auto sm:shadow-none"
    >
      {!collapsed && (
        <AiResizeHandle
          width={width}
          min={AI_SIDEBAR_MIN}
          max={AI_SIDEBAR_MAX}
          dragging={dragging}
          onPointerDown={startDrag}
          onKeyDown={onHandleKeyDown}
          onDoubleClick={cycleWidth}
        />
      )}

      {collapsed ? (
        <div className="flex h-full flex-col items-center gap-2 py-3">
          <button
            type="button"
            onClick={expand}
            aria-label="Expand AI sidebar"
            title="Expand AI sidebar"
            className="rounded-md p-1.5 text-subtle transition-colors hover:bg-hover hover:text-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
          >
            <ChevronsLeft size={14} />
          </button>
          <span className="text-brand-600 dark:text-brand-300" title="NexPulse AI">
            <Bot size={16} aria-hidden="true" />
          </span>
        </div>
      ) : (
        <>
          <AiSidebarHeader
            projectName={projectName}
            onNewConversation={startNewConversation}
            onToggleHistory={() => setHistoryOpen((value) => !value)}
            historyOpen={historyOpen}
            onCycleWidth={cycleWidth}
            onCollapse={toggleCollapsed}
            onClose={onClose}
            newDisabled={sending || conversationLoading}
          />

          {historyOpen ? (
            <AiHistoryPanel
              conversations={conversations}
              activeId={conversationId}
              loading={conversationLoading}
              hasMore={hasMoreConversations}
              loadingMore={loadingMoreConversations}
              disabled={sending}
              onSelect={selectConversation}
              onNew={startNewConversation}
              onLoadMore={loadMoreConversations}
              onRename={renameConversationById}
              onDelete={removeConversationById}
            />
          ) : (
            <>
              <div className="relative flex min-h-0 flex-1 flex-col">
                <AiConversation
                  mode={mode}
                  messages={messages}
                  sending={sending}
                  suggestedPrompts={suggestedPrompts}
                  onSelectPrompt={selectPrompt}
                  onRegenerate={regenerateResponse}
                  activity={activity}
                  activityEvents={activityEvents}
                  error={error}
                  endRef={messagesEndRef}
                  scrollRef={scrollRef}
                onScroll={handleScroll}
              >
                {proposals.map((proposal) => (
                  <AiFileChangeReview
                    key={proposal.id}
                    proposal={proposal}
                    sending={sending}
                    busy={proposalBusyId !== null}
                    conflict={
                      proposal.status === "pending" && proposalBufferConflict(proposal)
                    }
                    deleteConfirmed={Boolean(deleteConfirmations[proposal.id])}
                    onDeleteConfirmChange={(checked) =>
                      setDeleteConfirmations((current) => ({
                        ...current,
                        [proposal.id]: checked,
                      }))
                    }
                    onAction={runProposalAction}
                  />
                ))}
              </AiConversation>
                {!atBottom && messages.length > 0 && (
                  <button
                    type="button"
                    onClick={jumpToLatest}
                    title="Scroll to latest message"
                    aria-label="Scroll to latest message"
                    className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full border border-line bg-panel px-2.5 py-1 text-[10px] font-medium text-graphite shadow-md shadow-black/10 transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 dark:border-line-dark dark:bg-ink-850 dark:text-mist dark:shadow-black/40 dark:hover:bg-ink-800"
                  >
                    <ArrowDown size={10} aria-hidden="true" />
                    Latest
                  </button>
                )}
              </div>

              <AiContextPanel
                projectName={projectName}
                activeFilePath={activeFilePath}
                modelName={modelName}
                modeMeta={modeMeta}
                contextReady={!activeFilePath || Boolean(editorContext)}
              />

              <AiComposer
                ref={promptRef}
                value={prompt}
                onChange={setPrompt}
                onSubmit={sendMessage}
                onStop={() => abortRef.current?.abort()}
                sending={sending}
                disabled={conversationLoading}
                mode={mode}
                manualMode={manualMode}
                detectedMode={detectedMode}
                onModeChange={setManualMode}
                placeholder={composerPlaceholder}
                models={models}
                selectedModel={selectedModel}
                onModelChange={setSelectedModel}
                activeFilePath={activeFilePath}
                projectName={projectName}
              />
            </>
          )}
        </>
      )}
    </motion.aside>
  )
}

export default AiChatSidebar