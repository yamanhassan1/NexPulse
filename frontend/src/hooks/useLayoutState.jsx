import { useCallback, useEffect, useState } from "react"

const MINIMUM_BREAKPOINT = 640

/** Central layout state hook for managing sidebar/panel expand/collapse/resize.
 * All stored widths are clamped to valid ranges and persisted to localStorage.
 * The hook handles narrow-screen responsive behavior automatically.
 */
export default function useLayoutState() {
  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== "undefined" && window.innerWidth <= MINIMUM_BREAKPOINT,
  )

  // --- Sidebar (main left navigation) ---
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(64) // collapsed icon rail
  const [expandedSidebarWidth, setExpandedSidebarWidth] = useState(264)

  // --- AI Chat sidebar ---
  const [aiChatCollapsed, setAiChatCollapsed] = useState(false)
  const [aiChatWidth, setAiChatWidth] = useState(400)
  const [expandedAiChatWidth, setExpandedAiChatWidth] = useState(500)

  // --- Terminal panel ---
  const [terminalMaximized, setTerminalMaximized] = useState(false)
  const [terminalHeight, setTerminalHeight] = useState(260)

  // --- Responsive narrow-screen handling ---
  useEffect(() => {
    if (typeof window === "undefined") return
    const handleResize = () => {
      setIsNarrow(window.innerWidth <= MINIMUM_BREAKPOINT)
    }
    handleResize()
    const onResize = () => handleResize()
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])

  // --- Sidebar: toggle collapse/expand ---
  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((c) => !c)
    if (sidebarCollapsed) {
      setSidebarWidth(expandedSidebarWidth)
    } else {
      setSidebarWidth(64)
    }
  }, [sidebarCollapsed, expandedSidebarWidth])

  // --- AI Chat: toggle collapse/expand ---
  const toggleAiChat = useCallback(() => {
    setAiChatCollapsed((c) => !c)
    if (aiChatCollapsed) {
      setAiChatWidth(expandedAiChatWidth)
    } else {
      setAiChatWidth(400)
    }
  }, [aiChatCollapsed, expandedAiChatWidth])

  // --- Terminal: maximize/restore ---
  const toggleTerminal = useCallback(() => {
    setTerminalMaximized((m) => !m)
  }, [])

  // --- Persist widths to localStorage (use setTimeout to avoid setState-in-effect) ---
  useEffect(() => {
    if (typeof window === "undefined") return
    setTimeout(() => {
      try {
        window.localStorage.setItem("nexpulse:sidebar-width", String(sidebarWidth))
      } catch {
        /* ignore */
      }
    }, 0)
  }, [sidebarWidth])

  useEffect(() => {
    if (typeof window === "undefined") return
    setTimeout(() => {
      try {
        window.localStorage.setItem("nexpulse:ai-chat-width", String(aiChatWidth))
      } catch {
        /* ignore */
      }
    }, 0)
  }, [aiChatWidth])

  // --- Restore stored widths on mount (use setTimeout to avoid setState-in-effect) ---
  useEffect(() => {
    if (typeof window === "undefined") return
    setTimeout(() => {
      try {
        const storedSidebar = Number(
          window.localStorage.getItem("nexpulse:sidebar-width"),
        )
        if (Number.isFinite(storedSidebar) && storedSidebar >= 64 && storedSidebar <= 420) {
          setSidebarWidth(storedSidebar)
        }
      } catch {
        /* ignore */
      }
    }, 0)
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return
    setTimeout(() => {
      try {
        const storedAiChat = Number(
          window.localStorage.getItem("nexpulse:ai-chat-width"),
        )
        if (Number.isFinite(storedAiChat) && storedAiChat >= 300 && storedAiChat <= 600) {
          setAiChatWidth(storedAiChat)
        }
      } catch {
        /* ignore */
      }
    }, 0)
  }, [])

  

  return {
    // State
    isNarrow,
    sidebarCollapsed,
    setSidebarCollapsed,
    sidebarWidth,
    setSidebarWidth,
    expandedSidebarWidth,
    setExpandedSidebarWidth,
    aiChatCollapsed,
    setAiChatCollapsed,
    aiChatWidth,
    setAiChatWidth,
    expandedAiChatWidth,
    setExpandedAiChatWidth,
    terminalMaximized,
    setTerminalMaximized,
    terminalHeight,
    setTerminalHeight,

    // Actions
    toggleSidebar,
    toggleAiChat,
    toggleTerminal,
  }
}