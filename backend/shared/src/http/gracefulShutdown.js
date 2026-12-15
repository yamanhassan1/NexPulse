export const configureServerTimeouts = (
  server,
  { requestTimeoutMs = 30000, headersTimeoutMs = 15000, keepAliveTimeoutMs = 65000 } = {},
) => {
  server.requestTimeout = requestTimeoutMs;
  server.headersTimeout = headersTimeoutMs;
  server.keepAliveTimeout = keepAliveTimeoutMs;
  return server;
};

export const setupGracefulShutdown = ({
  label,
  server,
  onShutdown,
  shutdownGraceMs = Number(process.env.NEXPULSE_SHUTDOWN_GRACE_MS || 10000),
  processRef = process,
}) => {
  let shuttingDown = false;

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`[${label}] Port is already in use (${error.message}). Stop the conflicting process or change PORT.`);
    } else if (error.code === "EACCES") {
      console.error(`[${label}] Permission denied binding port (${error.message}).`);
    } else {
      console.error(`[${label}] HTTP server error: ${error.message}`);
    }
    processRef.exit(1);
  });

  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[${label}] received ${signal}, shutting down gracefully...`);

    const gracePeriod = Number.isFinite(shutdownGraceMs) && shutdownGraceMs > 0
      ? shutdownGraceMs
      : 8000;
    const forceTimer = setTimeout(() => {
      console.error(`[${label}] forced shutdown after timeout`);
      processRef.exit(1);
    }, gracePeriod);
    forceTimer.unref?.();

    try {
      await new Promise((resolve) => {
        server.close(() => resolve());
      });
      if (onShutdown) {
        await onShutdown();
      }
      clearTimeout(forceTimer);
      processRef.exit(0);
    } catch (error) {
      console.error(`[${label}] error during shutdown: ${error.message}`);
      processRef.exit(1);
    }
  };

  processRef.on("SIGTERM", () => shutdown("SIGTERM"));
  processRef.on("SIGINT", () => shutdown("SIGINT"));
  if (processRef.platform === "win32") {
    processRef.on("SIGBREAK", () => shutdown("SIGBREAK"));
  }
};
