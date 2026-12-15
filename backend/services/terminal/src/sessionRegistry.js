export const createSessionRegistry = () => {
  const sessions = new Map();

  const upsert = (socketId, session) => {
    if (session) {
      sessions.set(socketId, session);
      return;
    }
    sessions.delete(socketId);
  };

  const get = (socketId) => sessions.get(socketId) || null;
  const has = (socketId) => sessions.has(socketId);
  const remove = (socketId) => sessions.delete(socketId);
  const clear = () => sessions.clear();
  const values = () => sessions.values();
  const entries = () => sessions.entries();
  const size = () => sessions.size;

  const findByProject = (projectId) =>
    [...sessions.values()]
      .filter((session) => session?.projectId === projectId)
      .map((session) => session.socketId);

  return { get, set: upsert, delete: remove, has, clear, values, entries, size, findByProject };
};