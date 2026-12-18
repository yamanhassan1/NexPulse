// Publishes project-scoped change notifications after successful writes.
// Events carry identifiers only - never file content, tokens or user secrets.
import redis, { isRedisReady } from "../../../../shared/src/redis/redis.js";

export const PROJECT_EVENTS_CHANNEL = "nexpulse:project-events";

export const publishProjectEvent = (projectId, event = {}) => {
  const id = String(projectId || "");
  if (!/^[0-9a-f]{24}$/i.test(id)) return;
  if (!isRedisReady()) return;
  const payload = JSON.stringify({
    projectId: id,
    type: typeof event.type === "string" ? event.type : "file:changed",
    at: new Date().toISOString(),
  });
  // Fire-and-forget: synchronization must never fail or delay a file write.
  redis.publish(PROJECT_EVENTS_CHANNEL, payload).catch(() => {});
};
