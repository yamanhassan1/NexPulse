import { useEffect, useState } from "react"
import { io } from "socket.io-client"

const SERVER_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:8000"

/**
 * Subscribes the web client to project-scoped workspace events (file changes
 * from Mobile, the terminal workspace sync or AI-applied proposals). Events
 * carry identifiers only; consumers refresh through the authorized API.
 */
export function useProjectEvents(projectId) {
  const [event, setEvent] = useState(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!projectId) return undefined
    const socket = io(SERVER_URL, {
      withCredentials: true,
      transports: ["websocket", "polling"],
      reconnectionAttempts: 5,
    })
    socket.on("connect", () => {
      socket.emit("project:subscribe", projectId, () => {})
    })
    socket.on("project:event", (payload) => {
      if (!payload || payload.projectId !== projectId) return
      setEvent(payload)
      setVersion((current) => current + 1)
    })
    return () => socket.disconnect()
  }, [projectId])

  return { event, version }
}
