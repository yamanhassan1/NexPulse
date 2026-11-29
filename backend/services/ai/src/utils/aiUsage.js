import { createHash } from "node:crypto";
import redis, { isRedisReady } from "../../../../shared/src/redis/redis.js";

const positiveNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const AI_DAILY_TOKEN_LIMIT = positiveNumber(
  process.env.AI_DAILY_TOKEN_LIMIT,
  250000,
);
export const AI_DAILY_COST_LIMIT_USD = positiveNumber(
  process.env.AI_DAILY_COST_LIMIT_USD,
  1,
);
const INPUT_COST_PER_1K_USD = positiveNumber(
  process.env.AI_INPUT_COST_PER_1K_USD,
  0.00014,
);
const OUTPUT_COST_PER_1K_USD = positiveNumber(
  process.env.AI_OUTPUT_COST_PER_1K_USD,
  0.00028,
);

const usageKeys = (userId) => {
  const day = new Date().toISOString().slice(0, 10);
  const userHash = createHash("sha256").update(String(userId)).digest("hex");
  const prefix = `ai:usage:${day}:${userHash}`;
  return [`${prefix}:tokens`, `${prefix}:cost`];
};

const millisecondsUntilUtcReset = () => {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime();
};

export const getDailyAiUsage = async (userId) => {
  if (!isRedisReady()) throw new Error("AI usage store is unavailable.");
  const [tokens, cost] = await redis.mget(...usageKeys(userId));
  return {
    tokens: Number(tokens) || 0,
    costUsd: Number(cost) || 0,
  };
};

export const calculateAiCost = ({ inputTokens = 0, outputTokens = 0 }) =>
  (inputTokens * INPUT_COST_PER_1K_USD + outputTokens * OUTPUT_COST_PER_1K_USD) / 1000;

export const isAiBudgetExceeded = (usage) =>
  usage.tokens >= AI_DAILY_TOKEN_LIMIT || usage.costUsd >= AI_DAILY_COST_LIMIT_USD;

const RECORD_USAGE_LUA = `
local tokens = redis.call("INCRBY", KEYS[1], ARGV[1])
local cost = redis.call("INCRBYFLOAT", KEYS[2], ARGV[2])
redis.call("PEXPIRE", KEYS[1], ARGV[3])
redis.call("PEXPIRE", KEYS[2], ARGV[3])
return { tokens, cost }
`;

export const recordAiUsage = async (userId, usage) => {
  if (!isRedisReady()) throw new Error("AI usage store is unavailable.");
  const inputTokens = Math.max(0, Math.floor(usage.inputTokens || 0));
  const outputTokens = Math.max(0, Math.floor(usage.outputTokens || 0));
  const tokens = inputTokens + outputTokens;
  if (!tokens) return getDailyAiUsage(userId);
  const [totalTokens, totalCost] = await redis.eval(
    RECORD_USAGE_LUA,
    2,
    ...usageKeys(userId),
    String(tokens),
    calculateAiCost({ inputTokens, outputTokens }).toFixed(8),
    String(millisecondsUntilUtcReset()),
  );
  return {
    tokens: Number(totalTokens) || 0,
    costUsd: Number(totalCost) || 0,
  };
};

export const aiUsageConfig = {
  dailyTokenLimit: AI_DAILY_TOKEN_LIMIT,
  dailyCostLimitUsd: AI_DAILY_COST_LIMIT_USD,
};
