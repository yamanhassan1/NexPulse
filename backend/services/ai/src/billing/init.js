import { isDbReady } from "../config/db.js";
import { BILLING_MODELS } from "./models/index.js";
import { seedBillingDefaults } from "./seed.js";

/**
 * Builds the declared indexes on every billing model.
 *
 * `createIndexes()` adds missing indexes but does not silently drop indexes it
 * does not know about. A failure here is a deployment error: a missing unique
 * index (for example on idempotencyKey or wallet userId) would compromise
 * financial integrity, so initialization must fail loudly rather than continue.
 */
export const ensureBillingIndexes = async ({ models = BILLING_MODELS } = {}) => {
  for (const model of models) {
    await model.createIndexes();
  }
};

/**
 * Readiness gate used by the AI service startup path and by tests.
 *
 * Both the readiness probe and the seed function are injectable so failure
 * handling can be verified without a live database.
 */
export const initializeBillingDatabase = async ({
  models = BILLING_MODELS,
  seed = seedBillingDefaults,
  ready = isDbReady,
} = {}) => {
  if (!ready()) {
    throw new Error(
      "Billing database is not ready; refusing to build indexes or seed defaults.",
    );
  }

  await ensureBillingIndexes({ models });
  const seeded = await seed();

  return {
    indexedModels: models.length,
    ...seeded,
  };
};
