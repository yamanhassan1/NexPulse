export const createTerminalSessionTimers = ({
  idleTimeoutMs,
  reconnectGraceMs,
  idleWarningMs = 5 * 60 * 1000,
  onIdle,
  onIdleWarning = () => {},
  onDisconnectExpired,
  now = Date.now,
  schedule = setTimeout,
  cancel = clearTimeout,
}) => {
  const touch = (session) => {
    if (session.terminating) return;
    session.lastActivityAt = now();
    cancel(session.idleTimer);
    cancel(session.idleWarningTimer);
    const warningDelay = Math.max(0, idleTimeoutMs - idleWarningMs);
    if (warningDelay > 0) {
      session.idleWarningTimer = schedule(() => {
        session.idleWarningTimer = null;
        if (!session.terminating) onIdleWarning(session);
      }, warningDelay);
      session.idleWarningTimer.unref?.();
    }
    session.idleTimer = schedule(() => {
      session.idleTimer = null;
      if (!session.terminating) onIdle(session);
    }, idleTimeoutMs);
    session.idleTimer.unref?.();
  };

  const disconnect = (session) => {
    cancel(session.idleTimer);
    cancel(session.idleWarningTimer);
    session.idleTimer = null;
    session.idleWarningTimer = null;
    session.disconnectedAt = now();
    cancel(session.disconnectTimer);
    const disconnectedAt = session.disconnectedAt;
    session.disconnectTimer = schedule(() => {
      session.disconnectTimer = null;
      if (!session.terminating && session.disconnectedAt === disconnectedAt) {
        onDisconnectExpired(session);
      }
    }, reconnectGraceMs);
    session.disconnectTimer.unref?.();
  };

  const resume = (session) => {
    if (session.terminating) return false;
    if (session.disconnectedAt !== null) {
      if (now() - session.disconnectedAt > reconnectGraceMs) return false;
      cancel(session.disconnectTimer);
      session.disconnectTimer = null;
      session.disconnectedAt = null;
    }
    touch(session);
    return true;
  };

  const clear = (session) => {
    cancel(session.idleTimer);
    cancel(session.idleWarningTimer);
    cancel(session.disconnectTimer);
    session.idleTimer = null;
    session.idleWarningTimer = null;
    session.disconnectTimer = null;
    session.disconnectedAt = null;
  };

  return { touch, disconnect, resume, clear };
};