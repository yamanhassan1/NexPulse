import "dotenv/config";
import express from "express";
import { connectDb, disconnectDb, isDbReady } from "./config/db.js";
import { createErrorHandler } from "../../../shared/src/http/errorHandler.js";
import {
  assertInternalSecret,
  internalAuth,
  listenHost,
} from "../../../shared/src/http/internalAuth.js";
import {
  configureServerTimeouts,
  setupGracefulShutdown,
} from "../../../shared/src/http/gracefulShutdown.js";
import { closeRedis, isRedisReady } from "../../../shared/src/redis/redis.js";
import router from "./routes/ai.route.js";
import { initializeBillingDatabase } from "./billing/init.js";

const port = process.env.PORT || 8004;

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "512kb" }));

app.use((req, _res, next) => {
  req.requestId = req.get("x-request-id") || "";
  next();
});

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "ai",
    db: isDbReady() ? "ready" : "unavailable",
    redis: isRedisReady() ? "ready" : "unavailable",
    provider: process.env.OPENROUTER_API_KEY ? "configured" : "unavailable",
  });
});

app.get("/ready", (_req, res) => {
  const providerReady = Boolean(process.env.OPENROUTER_API_KEY);
  const ready = isDbReady() && isRedisReady() && providerReady;
  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "not_ready",
    db: isDbReady() ? "ready" : "unavailable",
    redis: isRedisReady() ? "ready" : "unavailable",
    provider: providerReady ? "configured" : "unavailable",
  });
});

// Only the gateway may talk to this service.
app.use(internalAuth);

app.use("/", router);

app.use((_req, res) => {
  res.status(404).json({ message: "Not found" });
});

app.use(createErrorHandler("ai"));

assertInternalSecret("ai");

const server = app.listen(port, listenHost(), async () => {
  console.log(`ai service running at ${listenHost()}:${port}`);

  const connected = await connectDb();
  if (!connected) return;

  try {
    const billing = await initializeBillingDatabase();
    console.log(
      `[ai] billing database ready: plans +${billing.plans.inserted}, ` +
        `packs +${billing.creditPacks.inserted}, ` +
        `trial policies +${billing.trialPolicies.inserted}`,
    );
  } catch (error) {
    console.error(`[ai] billing initialization failed: ${error.message}`);
    // Missing indexes or seed documents are not safe to run without: fail the
    // process so orchestration surfaces the deployment error instead of serving
    // billing-dependent traffic with incomplete constraints.
    process.exit(1);
  }
});

configureServerTimeouts(server, { requestTimeoutMs: 180000 });
setupGracefulShutdown({
  label: "ai",
  server,
  onShutdown: async () => {
    await Promise.allSettled([disconnectDb(), closeRedis()]);
  },
});
