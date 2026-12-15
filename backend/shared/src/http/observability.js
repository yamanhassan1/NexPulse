const SENSITIVE_HEADERS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-internal-secret",
]);

export const sanitizeLogFields = (fields = {}) => {
  const sanitized = {};
  for (const [key, value] of Object.entries(fields)) {
    const normalizedKey = key.toLowerCase();
    if (SENSITIVE_HEADERS.has(normalizedKey) || /token|secret|password|cookie/i.test(normalizedKey)) {
      sanitized[key] = "[redacted]";
    } else if (typeof value === "string") {
      sanitized[key] = value.slice(0, 512);
    } else if (typeof value === "number" || typeof value === "boolean") {
      sanitized[key] = value;
    }
  }
  return sanitized;
};

export const structuredLog = (level, event, fields = {}) => {
  const record = {
    level,
    event,
    timestamp: new Date().toISOString(),
    ...sanitizeLogFields(fields),
  };
  const line = JSON.stringify(record);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
};

export const createObservabilityMiddleware = ({ service }) => (req, res, next) => {
  const startedAt = process.hrtime.bigint();
  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    structuredLog("info", "http_request", {
      service,
      requestId: req.requestId || req.get("x-request-id") || "",
      method: req.method,
      route: req.route?.path || req.path,
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    });
  });
  next();
};
