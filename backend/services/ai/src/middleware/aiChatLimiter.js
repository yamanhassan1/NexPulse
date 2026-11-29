import { createHash } from "node:crypto";
import redis, { isRedisReady } from "../../../../shared/src/redis/redis.js";
import {
  getDailyAiUsage,
  isAiBudgetExceeded,
} from "../utils/aiUsage.js";

const configuredRequestLimit = Number(process.env.AI_REQUESTS_PER_HOUR);
const MAX_REQUESTS_PER_HOUR =
  Number.isInteger(configuredRequestLimit) && configuredRequestLimit > 0
    ? configuredRequestLimit
    : 60;
const RATE_LIMIT_LUA = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("PTTL", KEYS[1])
if ttl < 0 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { count, ttl }
`;

export const aiChatLimiter = async (req, res, next) => {
  const userId = req.headers["x-user-id"];
  if (typeof userId !== "string" || !/^[a-f\d]{24}$/i.test(userId.trim())) {
    return next();
  }
  if (!isRedisReady()) {
    res.setHeader("Retry-After", "30");
    return res.status(503).json({ message: "AI usage controls are unavailable." });
  }

  const identity = createHash("sha256").update(userId.trim()).digest("hex");
  const key = `ai:requests:${identity}`;
  try {
    const [count, ttlMs] = await redis.eval(RATE_LIMIT_LUA, 1, key, "3600000");
    const retrySeconds = Math.max(1, Math.ceil(Number(ttlMs) / 1000));
    res.setHeader("RateLimit-Limit", String(MAX_REQUESTS_PER_HOUR));
    res.setHeader(
      "RateLimit-Remaining",
      String(Math.max(0, MAX_REQUESTS_PER_HOUR - Number(count))),
    );
    if (Number(count) > MAX_REQUESTS_PER_HOUR) {
      res.setHeader("Retry-After", String(retrySeconds));
      return res.status(429).json({ message: "AI request limit reached. Try again later." });
    }

    const usage = await getDailyAiUsage(userId.trim());
    if (isAiBudgetExceeded(usage)) {
      const now = new Date();
      const secondsUntilReset = Math.max(
        1,
        Math.ceil(
          (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) -
            now.getTime()) /
            1000,
        ),
      );
      res.setHeader("Retry-After", String(secondsUntilReset));
      return res.status(429).json({ message: "AI daily usage budget reached. Try again tomorrow." });
    }
    req.aiUsage = usage;
    return next();
  } catch (error) {
    console.error(`[ai-usage-limit] ${error.message}`);
    res.setHeader("Retry-After", "30");
    return res.status(503).json({ message: "AI usage controls are unavailable." });
  }
};
