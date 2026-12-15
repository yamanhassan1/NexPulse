import redis from "../../../shared/src/redis/redis.js";
import { isValidObjectId } from "../../../shared/src/http/controllerHelpers.js";

const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const protect = async (req, res, next) => {
  const isSocketRequest = req.originalUrl?.startsWith("/socket.io");
  const logSocketRejection = (reason) => {
    if (isSocketRequest && process.env.NODE_ENV !== "production") {
      console.warn(
        `[socket.io-auth] requestId=${req.requestId || "unavailable"} transport=${req.query?.transport || "unknown"} status=401 reason=${reason}`,
      );
    }
  };

  try {
    const sessionId = req.cookies?.session;
    if (!sessionId || typeof sessionId !== "string") {
      logSocketRejection("missing_session_cookie");
      return res.status(401).json({ message: "unauthorized" });
    }
    if (!SESSION_ID_RE.test(sessionId)) {
      logSocketRejection("invalid_session_cookie");
      return res.status(401).json({ message: "unauthorized" });
    }

    const result = await redis.get(`session-${sessionId}`);
    if (!result) {
      logSocketRejection("session_not_found");
      return res.status(401).json({ message: "session not found" });
    }

    const parsed = JSON.parse(result);
    if (!parsed || !isValidObjectId(parsed._id)) {
      logSocketRejection("invalid_session_record");
      return res.status(401).json({ message: "session not found" });
    }

    req.user = parsed;
    next();
  } catch (error) {
    if (error instanceof SyntaxError) {
      logSocketRejection("invalid_session_record");
      return res.status(401).json({ message: "session not found" });
    }
    console.error(`[protect] requestId=${req.requestId || "unavailable"} session_store_unavailable`);
    return res.status(503).json({ message: "Session store unavailable" });
  }
};
