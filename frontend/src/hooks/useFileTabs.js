import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { getFile, updateFile } from "../features/file"
import { disposeMonacoModel } from "../components/editor/editorConfig"

const SAVE_DELAY_MS = 700
const MAX_RECENTS = 12
const MAX_RESTORED_TABS = 12

const recentsKey = (projectId) => `nexpulse:recents:${projectId}`
const tabsKey = (projectId) => `nexpulse:tabs:${projectId}`
const draftKey = (projectId, fileId) => `nexpulse:draft:${projectId}:${fileId}`

const readJson = (key, fallback) => {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

const writeJson = (key, value) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage can be unavailable; recents are a convenience, not state we own */
  }
}

/** Reopens the tabs that were open last time, so a reload is not destructive. */
const readStoredSession = (projectId) => {
  const stored = readJson(tabsKey(projectId), null)
  if (!stored || !Array.isArray(stored.tabs)) return { tabs: [], activeId: null }

  const tabs = stored.tabs
    .filter((tab) => tab && typeof tab.id === "string" && typeof tab.name === "string")
    .slice(0, MAX_RESTORED_TABS)
    .map((tab) => ({ id: tab.id, name: tab.name, relPath: tab.relPath ?? tab.name }))

  const activeId = tabs.some((tab) => tab.id === stored.activeId)
    ? stored.activeId
    : tabs[0]?.id ?? null

  return { tabs, activeId }
}

const emptyBuffer = (status = "loading") => ({
  value: "",
  saved: "",
  sourceRevision: "",
  status,
  error: "",
})

/**
 * Owns everything about "which files are open": tabs, the active tab, per-file
 * buffers (so switching tabs never loses unsaved text), autosave, the recently
 * opened list, and a stack of recently closed tabs for reopen.
 */
export function useFileTabs({ projectId, pushToast }) {
  const [session, setSession] = useState(() => readStoredSession(projectId))
  const [buffers, setBuffers] = useState(() => {
    const { tabs } = readStoredSession(projectId)
    return Object.fromEntries(tabs.map((tab) => [tab.id, emptyBuffer()]))
  })
  const [recents, setRecents] = useState(() => readJson(recentsKey(projectId), []))

  const buffersRef = useRef(buffers)
  const sessionRef = useRef(session)
  const loadingRef = useRef(new Set())
  const loadAbortRef = useRef(new Map())
  const loadPromiseRef = useRef(new Map())
  const saveTimersRef = useRef(new Map())
  const closedRef = useRef([])
  const mountedRef = useRef(true)

  useEffect(() => {
    buffersRef.current = buffers
  }, [buffers])

  useEffect(() => {
    sessionRef.current = session
  }, [session])

  const getBuffer = useCallback((id) => buffersRef.current[id] ?? null, [])

  const load = useCallback(async (id) => {
    if (!id) return null
    const pendingLoad = loadPromiseRef.current.get(id)
    if (pendingLoad) return pendingLoad
    loadingRef.current.add(id)
    const controller = new AbortController()
    loadAbortRef.current.set(id, controller)

    const pending = (async () => {
      try {
        const data = await getFile(id, { projectId, signal: controller.signal })
        if (!mountedRef.current) return null
        const text = typeof data?.content === "string" ? data.content : ""
        const draft = readJson(draftKey(projectId, id), null)
        const nextBuffer = {
          value: typeof draft?.value === "string" ? draft.value : text,
          saved: text,
          sourceRevision: data?.sourceRevision || "",
          status: typeof draft?.value === "string" && draft.value !== text ? "dirty" : "ready",
          error: "",
        }
        buffersRef.current = { ...buffersRef.current, [id]: nextBuffer }
        setBuffers((current) => ({ ...current, [id]: nextBuffer }))
        return data
      } catch (error) {
        if (error?.name === "CanceledError" || error?.code === "ERR_CANCELED" || !mountedRef.current) {
          return null
        }
        console.error(`[file] ${error.message}`)
        const missing = error.response?.status === 404
        const nextBuffer = {
          value: "",
          saved: "",
          status: "error",
          error: missing
            ? "This file no longer exists."
            : "Could not open this file. Check your connection.",
        }
        buffersRef.current = { ...buffersRef.current, [id]: nextBuffer }
        setBuffers((current) => ({ ...current, [id]: nextBuffer }))
        return null
      } finally {
        loadingRef.current.delete(id)
        loadAbortRef.current.delete(id)
        loadPromiseRef.current.delete(id)
      }
    })()
    loadPromiseRef.current.set(id, pending)
    return pending
  }, [projectId])

  // Restored tabs start as "loading". Fetching happens in a promise callback,
  // so nothing is set synchronously inside the effect.
  const restoredIdsRef = useRef(session.tabs.map((tab) => tab.id))
  useEffect(() => {
    restoredIdsRef.current.forEach((id) => {
      load(id)
    })
  }, [load])

  useEffect(() => {
    writeJson(tabsKey(projectId), { tabs: session.tabs, activeId: session.activeId })
  }, [projectId, session])

  const saveNow = useCallback(
    async (id, { pruneAfterSave = false, overwrite = false } = {}) => {
      const buffer = buffersRef.current[id]
      if (!buffer || buffer.status === "loading" || (!overwrite && buffer.status === "conflict")) return
      if (buffer.value === buffer.saved) {
        if (pruneAfterSave) {
          setBuffers((current) => {
            if (!current[id]) return current
            const next = { ...current }
            delete next[id]
            return next
          })
        }
        return
      }

      const text = buffer.value
      if (mountedRef.current) {
        setBuffers((current) =>
          current[id] ? { ...current, [id]: { ...current[id], status: "saving" } } : current,
        )
      }

      try {
        const result = await updateFile(id, {
          projectId,
          content: text,
          ...(!overwrite && buffer.sourceRevision ? { baseRevision: buffer.sourceRevision } : {}),
        })
        if (!mountedRef.current) return
        setBuffers((current) => {
          if (!current[id]) return current
          const latest = current[id]
          if (pruneAfterSave && latest.value === text) {
            const next = { ...current }
            delete next[id]
            return next
          }
          return {
            ...current,
            [id]: {
              ...latest,
              saved: text,
              sourceRevision: result?.sourceRevision || latest.sourceRevision,
              // If the user kept typing during the request, stay dirty.
              status: latest.value === text ? "saved" : "dirty",
            },
          }
        })
        window.localStorage.removeItem(draftKey(projectId, id))
      } catch (error) {
        console.error(`[save] ${error.message}`)
        if (!mountedRef.current) return
        const status = error.response?.status === 409 ? "conflict" : "error"
        const message = error.response?.status === 409
          ? "This file changed after it was opened. Reload it, keep your local copy, or overwrite the server version."
          : "Could not save changes. Your local draft is preserved."
        setBuffers((current) =>
          current[id]
            ? {
                ...current,
                [id]: { ...current[id], status, error: message },
              }
            : current,
        )
        pushToast("Could not save your changes.", { variant: "error" })
      }
    },
    [projectId, pushToast],
  )

  const scheduleSave = useCallback(
    (id) => {
      const timers = saveTimersRef.current
      if (timers.has(id)) clearTimeout(timers.get(id))
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id)
          saveNow(id)
        }, SAVE_DELAY_MS),
      )
    },
    [saveNow],
  )

  // Best effort flush + request cancellation when leaving the project.
  useEffect(() => {
    mountedRef.current = true
    const timers = saveTimersRef.current
    const aborts = loadAbortRef.current
    return () => {
      mountedRef.current = false
      timers.forEach((timer) => clearTimeout(timer))
      timers.clear()
      aborts.forEach((controller) => controller.abort())
      aborts.clear()
      Object.entries(buffersRef.current).forEach(([id, buffer]) => {
        if (
          buffer.status !== "loading" &&
          buffer.status !== "error" &&
          buffer.status !== "conflict" &&
          buffer.value !== buffer.saved
        ) {
          updateFile(id, { projectId, content: buffer.value }).catch(() => {})
        }
      })
    }
  }, [projectId])

  // A reload inside the autosave window would otherwise silently drop the
  // newest keystrokes, so ask the browser to confirm while anything is dirty.
  useEffect(() => {
    const onBeforeUnload = (event) => {
      const dirty = Object.values(buffersRef.current).some(
        (buffer) =>
          buffer.status !== "loading" && buffer.status !== "error" && buffer.value !== buffer.saved,
      )
      if (!dirty) return
      event.preventDefault()
      event.returnValue = ""
    }

    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [])

  const rememberRecent = useCallback(
    (entry) => {
      setRecents((current) => {
        const next = [
          {
            id: entry.node._id,
            name: entry.node.name,
            relPath: entry.relPath,
            at: Date.now(),
          },
          ...current.filter((item) => item.id !== entry.node._id),
        ].slice(0, MAX_RECENTS)

        writeJson(recentsKey(projectId), next)
        return next
      })
    },
    [projectId],
  )

  const openFile = useCallback(
    (entry) => {
      if (!entry?.node || entry.node.type !== "file") return
      const node = entry.node

      setSession((current) => {
        const exists = current.tabs.some((tab) => tab.id === node._id)
        const tab = {
          id: node._id,
          name: node.name,
          relPath: entry.relPath,
        }
        return {
          tabs: exists ? current.tabs : [...current.tabs, tab],
          activeId: node._id,
        }
      })

      if (!buffersRef.current[node._id]) {
        setBuffers((current) =>
          current[node._id] ? current : { ...current, [node._id]: emptyBuffer() },
        )
        load(node._id)
      }

      rememberRecent(entry)
    },
    [load, rememberRecent],
  )

  const disposeClosedTabResources = useCallback(
    (tab) => {
      if (!tab) return
      const timers = saveTimersRef.current
      if (timers.has(tab.id)) {
        clearTimeout(timers.get(tab.id))
        timers.delete(tab.id)
      }
      disposeMonacoModel(projectId, tab.relPath)
      saveNow(tab.id, { pruneAfterSave: true })
    },
    [projectId, saveNow],
  )

  const closeTab = useCallback(
    (id) => {
      const target = sessionRef.current.tabs.find((tab) => tab.id === id)
      if (target) {
        disposeClosedTabResources(target)
      }

      setSession((current) => {
        const index = current.tabs.findIndex((tab) => tab.id === id)
        if (index === -1) return current
        const closed = current.tabs[index]
        closedRef.current = [...closedRef.current.slice(-19), closed]

        const tabs = current.tabs.filter((tab) => tab.id !== id)
        const activeId =
          current.activeId === id ? tabs[Math.min(index, tabs.length - 1)]?.id ?? null : current.activeId

        return { tabs, activeId }
      })
    },
    [disposeClosedTabResources],
  )

  const closeOthers = useCallback(
    (id) => {
      const dropped = sessionRef.current.tabs.filter((tab) => tab.id !== id)
      dropped.forEach(disposeClosedTabResources)

      setSession((current) => {
        const kept = current.tabs.filter((tab) => tab.id === id)
        const removed = current.tabs.filter((tab) => tab.id !== id)
        closedRef.current = [...closedRef.current.slice(-19), ...removed]
        return { tabs: kept, activeId: kept[0]?.id ?? null }
      })
    },
    [disposeClosedTabResources],
  )

  const closeAll = useCallback(() => {
    sessionRef.current.tabs.forEach(disposeClosedTabResources)

    setSession((current) => {
      closedRef.current = [...closedRef.current.slice(-19), ...current.tabs]
      return { tabs: [], activeId: null }
    })
  }, [disposeClosedTabResources])

  const activate = useCallback((id) => {
    setSession((current) => (current.tabs.some((tab) => tab.id === id) ? { ...current, activeId: id } : current))
  }, [])

  const moveTab = useCallback((fromId, toId) => {
    if (fromId === toId) return
    setSession((current) => {
      const from = current.tabs.findIndex((tab) => tab.id === fromId)
      const to = current.tabs.findIndex((tab) => tab.id === toId)
      if (from === -1 || to === -1) return current

      const tabs = [...current.tabs]
      const [moved] = tabs.splice(from, 1)
      tabs.splice(to, 0, moved)
      return { ...current, tabs }
    })
  }, [])

  const reopenClosed = useCallback(() => {
    const tab = closedRef.current.pop()
    if (!tab) return false

    setSession((current) => ({
      tabs: current.tabs.some((item) => item.id === tab.id) ? current.tabs : [...current.tabs, tab],
      activeId: tab.id,
    }))
    if (!buffersRef.current[tab.id]) {
      setBuffers((current) => (current[tab.id] ? current : { ...current, [tab.id]: emptyBuffer() }))
      load(tab.id)
    }
    return true
  }, [load])

  const updateValue = useCallback(
    (id, value) => {
      const current = buffersRef.current[id]
      if (current) {
        writeJson(draftKey(projectId, id), {
          value,
          saved: current.saved,
          sourceRevision: current.sourceRevision,
        })
      }
      setBuffers((current) => {
        const buffer = current[id]
        if (!buffer) return current
        return {
          ...current,
          [id]: {
            ...buffer,
            value,
            status: value === buffer.saved ? "ready" : "dirty",
            error: "",
          },
        }
      })
      scheduleSave(id)
    },
    [projectId, scheduleSave],
  )

  const removeDeletedFile = useCallback(
    (id) => {
      if (!id) return true
      const buffer = buffersRef.current[id]
      if (buffer && buffer.value !== buffer.saved) return false

      const target = sessionRef.current.tabs.find((tab) => tab.id === id)
      const timer = saveTimersRef.current.get(id)
      if (timer) {
        clearTimeout(timer)
        saveTimersRef.current.delete(id)
      }
      loadAbortRef.current.get(id)?.abort()
      loadAbortRef.current.delete(id)
      if (target) {
        disposeMonacoModel(projectId, target.relPath)
        closedRef.current = [...closedRef.current.slice(-19), target]
      }

      const nextBuffers = { ...buffersRef.current }
      delete nextBuffers[id]
      buffersRef.current = nextBuffers
      setBuffers(nextBuffers)
      setSession((current) => {
        const index = current.tabs.findIndex((tab) => tab.id === id)
        if (index === -1) return current
        const tabs = current.tabs.filter((tab) => tab.id !== id)
        const activeId =
          current.activeId === id ? tabs[Math.min(index, tabs.length - 1)]?.id ?? null : current.activeId
        return { tabs, activeId }
      })
      return true
    },
    [projectId],
  )

  const reloadBuffer = useCallback(
    async (id) => {
      const buffer = buffersRef.current[id]
      if (!buffer) return
      try {
        const data = await getFile(id, { projectId })
        const text = typeof data?.content === "string" ? data.content : ""
        const nextBuffer = {
          value: text,
          saved: text,
          sourceRevision: data?.sourceRevision || "",
          status: "ready",
          error: "",
        }
        buffersRef.current = { ...buffersRef.current, [id]: nextBuffer }
        setBuffers((current) => ({ ...current, [id]: nextBuffer }))
        window.localStorage.removeItem(draftKey(projectId, id))
        pushToast("File reloaded. The discarded local copy cannot be recovered.", { variant: "info" })
      } catch (error) {
        pushToast(error.response?.status === 404
          ? "This file no longer exists."
          : "Could not reload the file. Try again.", { variant: "error" })
      }
    },
    [projectId, pushToast],
  )

  const keepLocalBuffer = useCallback(
    (id) => {
      const buffer = buffersRef.current[id]
      if (!buffer) return
      const nextBuffer = { ...buffer, status: "conflict", error: "Local copy preserved. Reload, overwrite the server copy, or export it manually." }
      buffersRef.current = { ...buffersRef.current, [id]: nextBuffer }
      setBuffers((current) => ({ ...current, [id]: nextBuffer }))
      writeJson(draftKey(projectId, id), {
        value: buffer.value,
        saved: buffer.saved,
        sourceRevision: buffer.sourceRevision,
      })
    },
    [projectId],
  )

  const overwriteBuffer = useCallback(
    async (id) => {
      await saveNow(id, { overwrite: true })
    },
    [saveNow],
  )

  const syncRemoteChanges = useCallback(
    async (changes = [], contextSnapshot = null) => {
      const markConflict = (id, current, message) => {
        const timer = saveTimersRef.current.get(id)
        if (timer) {
          clearTimeout(timer)
          saveTimersRef.current.delete(id)
        }
        const nextBuffer = { ...current, status: "conflict", error: message }
        buffersRef.current = { ...buffersRef.current, [id]: nextBuffer }
        setBuffers((all) => ({ ...all, [id]: nextBuffer }))
      }

      for (const change of changes) {
        const id = change.fileId
        if (id && change.relPath) {
          setSession((current) => ({
            ...current,
            tabs: current.tabs.map((tab) =>
              tab.id === id
                ? { ...tab, name: change.name || change.relPath.split("/").at(-1), relPath: change.relPath }
                : tab,
            ),
          }))
        }
        if (change.operation === "delete_file") {
          if (!removeDeletedFile(id)) {
            markConflict(id, buffersRef.current[id], "This file was deleted while it had unsaved editor changes.")
            pushToast("The file was deleted, but its unsaved editor buffer was preserved.", {
              variant: "error",
            })
          }
          continue
        }
        if (change.operation === "create_file" && id && change.relPath) {
          const name = change.name || change.relPath.split("/").at(-1)
          if (!buffersRef.current[id]) {
            const nextBuffer = emptyBuffer()
            buffersRef.current = { ...buffersRef.current, [id]: nextBuffer }
            setBuffers((current) =>
              current[id] ? current : { ...current, [id]: nextBuffer },
            )
          }
          setSession((current) => ({
            ...current,
            tabs: current.tabs.some((tab) => tab.id === id)
              ? current.tabs.map((tab) =>
                  tab.id === id ? { ...tab, name, relPath: change.relPath } : tab,
                )
              : [...current.tabs, { id, name, relPath: change.relPath }],
            activeId: id,
          }))
          const loadedFile = await load(id)
          if (!loadedFile) {
            pushToast("The file was created, but its editor content could not be loaded. Retry opening it.", {
              variant: "error",
            })
          }
          continue
        }
        if (!id || !["update_file", "restore_file"].includes(change.operation)) continue
        if (!buffersRef.current[id]) continue

        try {
          const file = await getFile(id, { projectId })
          const current = buffersRef.current[id]
          if (!current) continue
          const matchesApprovalBuffer =
            contextSnapshot?.fileId === id && current.value === contextSnapshot.content
          if (current.value !== current.saved && !matchesApprovalBuffer) {
            markConflict(id, current, "AI changes were applied while newer local edits existed.")
            pushToast("AI changes were applied, but your newer local edits were preserved.", {
              variant: "error",
            })
            continue
          }

          const text = typeof file?.content === "string" ? file.content : ""
          const nextBuffer = {
            ...current,
            value: text,
            saved: text,
            sourceRevision: file?.sourceRevision || current.sourceRevision,
            status: "saved",
            error: "",
          }
          buffersRef.current = { ...buffersRef.current, [id]: nextBuffer }
          setBuffers((all) => ({ ...all, [id]: nextBuffer }))
        } catch (error) {
          console.error(`[ai sync] ${error.message}`)
          pushToast("AI changes were applied, but an open editor tab could not be refreshed.", {
            variant: "error",
          })
        }
      }
    },
    [projectId, pushToast, removeDeletedFile, load],
  )

  const clearRecents = useCallback(() => {
    writeJson(recentsKey(projectId), [])
    setRecents([])
  }, [projectId])

  const activeTab = useMemo(
    () => session.tabs.find((tab) => tab.id === session.activeId) ?? null,
    [session],
  )

  const activeBuffer = activeTab ? buffers[activeTab.id] ?? emptyBuffer() : null

  const dirtyIds = useMemo(
    () =>
      Object.entries(buffers)
        .filter(([, buffer]) => buffer.value !== buffer.saved && buffer.status !== "loading")
        .map(([id]) => id),
    [buffers],
  )

  return useMemo(
    () => ({
      tabs: session.tabs,
      activeId: session.activeId,
      activeTab,
      activeBuffer,
      buffers,
      dirtyIds,
      recents,
      getBuffer,
      openFile,
      closeTab,
      closeOthers,
      closeAll,
      activate,
      moveTab,
      reopenClosed,
      updateValue,
      saveNow,
      clearRecents,
      syncRemoteChanges,
      reloadBuffer,
      keepLocalBuffer,
      overwriteBuffer,
    }),
    [
      session.tabs,
      session.activeId,
      activeTab,
      activeBuffer,
      buffers,
      dirtyIds,
      recents,
      getBuffer,
      openFile,
      closeTab,
      closeOthers,
      closeAll,
      activate,
      moveTab,
      reopenClosed,
      updateValue,
      saveNow,
      clearRecents,
      syncRemoteChanges,
      reloadBuffer,
      keepLocalBuffer,
      overwriteBuffer,
    ],
  )
}
