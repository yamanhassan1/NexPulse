import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import mongoose from "mongoose";
import {
  BILLING_MODELS,
  BillingPlan,
  CreditPack,
  BillingSubscription,
  BillingWallet,
  BillingLedgerEntry,
  BillingUsageReservation,
  BillingUsageRecord,
  BillingTrialPolicy,
} from "../src/billing/models/index.js";
import { ensureBillingIndexes } from "../src/billing/init.js";
import { seedBillingDefaults } from "../src/billing/seed.js";
import { PLAN_DEFAULTS, CREDIT_PACK_DEFAULTS } from "../src/billing/defaults.js";

const TEST_URI =
  process.env.BILLING_TEST_MONGODB_URI ||
  `mongodb://127.0.0.1:27017/nexpulse_billing_test_${process.pid}`;

const databaseName = (() => {
  try {
    return new URL(TEST_URI).pathname.replace(/^\//, "");
  } catch {
    return "";
  }
})();

if (!/test/i.test(databaseName)) {
  throw new Error(
    "Refusing to run billing persistence tests against a database name that does not contain 'test'.",
  );
}

let mongoReady = false;
let skipReason = false;

try {
  await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 3000 });
  await mongoose.connection.dropDatabase();
  mongoReady = true;
} catch (error) {
  skipReason = `MongoDB test database is unavailable at ${TEST_URI}: ${error.message}`;
  await mongoose.disconnect().catch(() => {});
}

const dbTest = (name, run) => test(name, { skip: mongoReady ? false : skipReason }, run);

const userId = new mongoose.Types.ObjectId();
const walletId = new mongoose.Types.ObjectId();

before(async () => {
  if (!mongoReady) return;
  await ensureBillingIndexes();
});

beforeEach(async () => {
  if (!mongoReady) return;
  // Use the native collection so the ledger's deliberate immutability hooks do
  // not block test cleanup. Indexes survive deleteMany.
  await Promise.all(BILLING_MODELS.map((model) => model.collection.deleteMany({})));
});

after(async () => {
  if (!mongoReady) return;
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

dbTest("plan and credit-pack slugs are unique", async () => {
  const plan = {
    ...PLAN_DEFAULTS[1],
    slug: "unique-plan",
    name: "Unique plan",
  };
  await BillingPlan.create(plan);

  let duplicatePlanError;
  try {
    await BillingPlan.create({ ...plan });
  } catch (error) {
    duplicatePlanError = error;
  }
  assert.equal(duplicatePlanError?.code, 11000);

  const pack = {
    ...CREDIT_PACK_DEFAULTS[0],
    slug: "unique-pack",
    name: "Unique pack",
  };
  await CreditPack.create(pack);

  let duplicatePackError;
  try {
    await CreditPack.create({ ...pack });
  } catch (error) {
    duplicatePackError = error;
  }
  assert.equal(duplicatePackError?.code, 11000);
});

dbTest("subscriptions persist references to the auth user id", async () => {
  const subscription = await BillingSubscription.create({
    userId,
    planSlug: "pro",
    billingInterval: "monthly",
    status: "active",
    startDate: new Date("2026-01-01T00:00:00Z"),
    currentPeriodStart: new Date("2026-01-01T00:00:00Z"),
    currentPeriodEnd: new Date("2026-02-01T00:00:00Z"),
    paymentProvider: "pending",
    externalSubscriptionId: "sub_test_1",
  });

  const stored = await BillingSubscription.findById(subscription._id).lean();
  assert.equal(String(stored.userId), String(userId));
  assert.equal(stored.planSlug, "pro");
  assert.equal(stored.status, "active");
  assert.equal(BillingSubscription.schema.path("userId").options.ref, "User");
});

dbTest("a user can have only one wallet", async () => {
  await BillingWallet.create({
    userId,
    freeMonthlyBalance: 10,
    subscriptionMonthlyBalance: 20,
    promotionalBalance: 0,
    purchasedBalance: 5,
  });

  let duplicateWalletError;
  try {
    await BillingWallet.create({ userId, freeMonthlyBalance: 1 });
  } catch (error) {
    duplicateWalletError = error;
  }
  assert.equal(duplicateWalletError?.code, 11000);

  const indexes = await BillingWallet.collection.indexes();
  assert.ok(
    indexes.some((index) => index.key.userId === 1 && index.unique === true),
    "wallet userId must have a unique index",
  );
});

dbTest("wallet balances reject negative and fractional values at the database boundary", async () => {
  await assert.rejects(
    BillingWallet.create({ userId, freeMonthlyBalance: -1 }),
    /freeMonthlyBalance/,
  );
  await assert.rejects(
    BillingWallet.create({ userId, purchasedBalance: 1.5 }),
    /purchasedBalance/,
  );

  const valid = await BillingWallet.create({
    userId,
    freeMonthlyBalance: 5,
    subscriptionMonthlyBalance: 0,
    promotionalBalance: 0,
    purchasedBalance: 5,
    reservedBalance: 4,
  });
  assert.equal(valid.totalBalance, 10);
  assert.equal(valid.availableBalance, 6);
});

dbTest("ledger entries are stored append-only and block updates and deletes", async () => {
  const entry = await BillingLedgerEntry.create({
    userId,
    walletId,
    transactionType: "credit_purchase",
    bucket: "purchased",
    direction: "credit",
    amountNac: 100,
    balanceBefore: 0,
    balanceAfter: 100,
    idempotencyKey: `ledger-${new mongoose.Types.ObjectId()}`,
    description: "Test purchase",
  });

  await assert.rejects(
    BillingLedgerEntry.updateOne({ _id: entry._id }, { $set: { amountNac: 1 } }),
    /append-only/,
  );
  await assert.rejects(
    BillingLedgerEntry.deleteOne({ _id: entry._id }),
    /append-only/,
  );
  await assert.rejects(
    BillingLedgerEntry.deleteMany({}),
    /append-only/,
  );
  await assert.rejects(
    BillingLedgerEntry.bulkWrite([
      { updateOne: { filter: { _id: entry._id }, update: { $set: { amountNac: 1 } } } },
    ]),
    /append-only/,
  );

  const stored = await BillingLedgerEntry.findById(entry._id);
  assert.equal(stored.amountNac, 100);

  stored.description = "mutated";
  await assert.rejects(stored.save(), /append-only/);
  await assert.rejects(stored.deleteOne(), /append-only/);
});

dbTest("ledger idempotency keys are unique", async () => {
  const payload = {
    userId,
    walletId,
    transactionType: "usage_reservation",
    bucket: "free",
    direction: "debit",
    amountNac: 2,
    balanceBefore: 10,
    balanceAfter: 8,
    idempotencyKey: "same-reservation-key",
  };
  await BillingLedgerEntry.create(payload);

  let duplicateError;
  try {
    await BillingLedgerEntry.create({ ...payload });
  } catch (error) {
    duplicateError = error;
  }
  assert.equal(duplicateError?.code, 11000);
});

dbTest("reservation idempotency keys and statuses are enforced", async () => {
  const payload = {
    userId,
    walletId,
    requestId: "request-persist-1",
    turnId: "turn-persist-1",
    idempotencyKey: "reserve-persist-1",
    reservedNac: 10,
    bucketAllocations: [{ bucket: "free", amountNac: 10 }],
    pricingVersion: 1,
    model: "deepseek/deepseek-chat",
    provider: "deepseek",
    expiresAt: new Date(Date.now() + 60_000),
  };
  const reservation = await BillingUsageReservation.create(payload);
  assert.equal(reservation.status, "reserved");

  let duplicateError;
  try {
    await BillingUsageReservation.create({ ...payload });
  } catch (error) {
    duplicateError = error;
  }
  assert.equal(duplicateError?.code, 11000);

  await assert.rejects(
    BillingUsageReservation.create({
      ...payload,
      requestId: "request-persist-2",
      idempotencyKey: "reserve-persist-2",
      status: "captured",
    }),
    /status/,
  );
});

dbTest("usage records persist auditable integer token and cost fields", async () => {
  const record = await BillingUsageRecord.create({
    userId,
    projectId: new mongoose.Types.ObjectId(),
    conversationId: new mongoose.Types.ObjectId(),
    requestId: "request-usage-1",
    turnId: "turn-usage-1",
    provider: "deepseek",
    model: "deepseek/deepseek-chat",
    mode: "build",
    inputTokens: 4000,
    outputTokens: 1000,
    cachedInputTokens: 500,
    reasoningTokens: 120,
    estimated: true,
    providerCostMicro: 2500,
    retailNac: 6,
    pricingVersion: 2,
    settlementStatus: "settled",
    requestStatus: "completed",
  });

  const stored = await BillingUsageRecord.findById(record._id).lean();
  assert.equal(stored.providerCostMicro, 2500);
  assert.equal(stored.retailNac, 6);
  assert.equal(stored.estimated, true);

  await assert.rejects(
    BillingUsageRecord.create({
      userId,
      requestId: "request-usage-2",
      provider: "deepseek",
      model: "deepseek/deepseek-chat",
      mode: "ask",
      providerCostMicro: 1.5,
    }),
    /providerCostMicro/,
  );
});

dbTest("repeated seeding inserts each default once", async () => {
  const first = await seedBillingDefaults();
  assert.deepEqual(first, {
    plans: { inserted: 4, preserved: 0 },
    creditPacks: { inserted: 5, preserved: 0 },
    trialPolicies: { inserted: 1, preserved: 0 },
  });

  const second = await seedBillingDefaults();
  assert.deepEqual(second, {
    plans: { inserted: 0, preserved: 4 },
    creditPacks: { inserted: 0, preserved: 5 },
    trialPolicies: { inserted: 0, preserved: 1 },
  });

  assert.equal(await BillingPlan.countDocuments({}), 4);
  assert.equal(await CreditPack.countDocuments({}), 5);
  assert.equal(await BillingTrialPolicy.countDocuments({}), 1);
});

dbTest("seeding restores only missing documents and preserves admin edits", async () => {
  await seedBillingDefaults();

  await BillingPlan.updateOne(
    { slug: "pro" },
    { $set: { name: "Admin Pro", configVersion: 9, monthlyPriceMicro: 24_990_000 } },
  );
  await BillingPlan.deleteOne({ slug: "starter" });

  const untouchedBefore = await BillingPlan.findOne({ slug: "ultra" }).lean();
  const result = await seedBillingDefaults();
  assert.deepEqual(result.plans, { inserted: 1, preserved: 3 });

  const untouchedAfter = await BillingPlan.findOne({ slug: "ultra" }).lean();
  assert.equal(
    untouchedAfter.updatedAt.getTime(),
    untouchedBefore.updatedAt.getTime(),
    "startup seeding must not touch timestamps on existing documents",
  );

  const pro = await BillingPlan.findOne({ slug: "pro" }).lean();
  assert.equal(pro.name, "Admin Pro");
  assert.equal(pro.configVersion, 9);
  assert.equal(pro.monthlyPriceMicro, 24_990_000);

  const starter = await BillingPlan.findOne({ slug: "starter" }).lean();
  assert.equal(starter.name, "Starter");
  assert.equal(await BillingPlan.countDocuments({}), 4);
});

dbTest("seeded plans, packs and trial policy carry the documented defaults", async () => {
  await seedBillingDefaults();

  const plans = await BillingPlan.find({}).sort({ sortOrder: 1 }).lean();
  assert.deepEqual(
    plans.map((plan) => ({
      slug: plan.slug,
      monthly: plan.monthlyPriceMicro,
      annual: plan.annualPriceMicro,
      credits: plan.includedCredits,
    })),
    [
      { slug: "free", monthly: 0, annual: 0, credits: 100 },
      { slug: "starter", monthly: 9_990_000, annual: 99_900_000, credits: 4_000 },
      { slug: "pro", monthly: 19_990_000, annual: 199_900_000, credits: 10_000 },
      { slug: "ultra", monthly: 39_990_000, annual: 399_900_000, credits: 20_000 },
    ],
  );

  const packs = await CreditPack.find({}).sort({ sortOrder: 1 }).lean();
  assert.deepEqual(
    packs.map((pack) => ({ slug: pack.slug, price: pack.priceMicro, nac: pack.nac })),
    [
      { slug: "mini", price: 4_990_000, nac: 4_990 },
      { slug: "developer", price: 9_990_000, nac: 9_990 },
      { slug: "pro", price: 19_990_000, nac: 19_990 },
      { slug: "power", price: 49_990_000, nac: 49_990 },
      { slug: "studio", price: 99_990_000, nac: 99_990 },
    ],
  );

  const trial = await BillingTrialPolicy.findOne({ slug: "default" }).lean();
  assert.equal(trial.trialDays, 7);
  assert.equal(trial.credits, 500);
  assert.equal(trial.maxModelTier, 2);
  assert.equal(trial.modes.agent, true);
});

dbTest("required unique indexes exist for financial idempotency", async () => {
  const ledgerIndexes = await BillingLedgerEntry.collection.indexes();
  assert.ok(
    ledgerIndexes.some((index) => index.key.idempotencyKey === 1 && index.unique === true),
    "ledger idempotencyKey must be unique",
  );

  const reservationIndexes = await BillingUsageReservation.collection.indexes();
  assert.ok(
    reservationIndexes.some(
      (index) => index.key.idempotencyKey === 1 && index.unique === true,
    ),
    "reservation idempotencyKey must be unique",
  );
  assert.ok(
    reservationIndexes.some(
      (index) => index.key.status === 1 && index.key.expiresAt === 1,
    ),
    "reservations need a status+expiresAt index for expiration sweeps",
  );
});
