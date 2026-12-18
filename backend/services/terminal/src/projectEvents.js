// Project event relay helpers. Events are identifier-only notifications
// published by backend services on the Redis channel below.
export const PROJECT_EVENTS_CHANNEL = "nexpulse:project-events";

export const projectRoom = (projectId) => `project:${String(projectId || "")}`;

export const parseProjectEvent = (message) => {
  try {
    const event = JSON.parse(String(message));
    const projectId = typeof event?.projectId === "string" ? event.projectId : "";
    if (!/^[0-9a-f]{24}$/i.test(projectId)) return null;
    return {
      projectId,
      type: typeof event.type === "string" ? event.type : "file:changed",
      at: typeof event.at === "string" ? event.at : "",
    };
  } catch {
    return null;
  }
};
