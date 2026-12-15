import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import {
  BillingPlan,
  CreditPack,
  BillingSubscription,
  BillingWallet,
  BillingLedgerEntry,
  BillingUsageReservation,
  BillingUsageRecord,
  BillingTrialPolicy,
} from "../src/billing/models/index.js";
import {
  PLAN_DEFAULTS,
  CREDIT_PACK_DEFAULTS,
  TRIAL_DEFAULTS,
} from "../src/billing/defaults.js";
import { initializeBillingDatabase } from "../src/billing/init.js";

const userId = new mongoose.Types.ObjectId();
const walletId = new mongoose.Types.ObjectId();
const projectId = new mongoose.Types.ObjectId();
const conversationId = new mongoose.Types.ObjectId();

const planDocument = (overrides = {}) => ({
  ...PLAN_DEFAULTS[1],
  slug: "test-plan",
  name: "Test plan",
  ...overrides,
});

const packDocument = (overrides = {}) => ({
  ...CREDIT_PACK_DEFAULTS[0],
  slug: "test-pack",
  name: "Test pack",
  ...overrides,
});

const walletDocument = (overrides = {}) => ({
  userId,
  freeMonthlyBalance: 100,
  subscriptionMonthlyBalance: 200,
  promotionalBalance: 50,
  purchasedBalance: 25,
  ...overrides,
});

const ledgerDocument = (overrides = {}) => ({
  userId,
  walletId,
  transactionType: "credit_purchase",
  bucket: "purchased",
  direction: "credit",
  amountNac: 100,
  balanceBefore: 25,
  balanceAfter: 125,
  idempotencyKey: `ledger-${new mongoose.Types.ObjectId()}`,
  ...overrides,
});

test("plan requirements, integer prices, modes and limits are validated", async () => {
  const plan = new BillingPlan(planDocument());
  await plan.validate();
  assert.equal(plan.currency, "USD");
  assert.equal(plan.configVersion, 1);
  assert.equal(plan.limits.concurrency, 2);

  await assert.rejects(
    new BillingPlan(planDocument({ monthlyPriceMicro: 9.999 })).validate(),
    /monthlyPriceMicro/,
  );
  await assert.rejects(
    new BillingPlan(planDocument({ includedCredits: -1 })).validate(),
    /includedCredits/,
  );
  await assert.rejects(
    new BillingPlan(planDocument({ slug: "Not Valid" })).validate(),
    /slug/,
  );
  await assert.rejects(
    new BillingPlan(planDocument({ currency: "US" })).validate(),
    /currency/,
  );
  await assert.rejects(
    new BillingPlan(planDocument({ limits: { concurrency: 0 } })).validate(),
    /concurrency/,
  );
  await assert.rejects(
    new BillingPlan(planDocument({ configVersion: 0 })).validate(),
    /configVersion/,
  );
});

test("credit-pack price, NAC quantity and optional purchase limits are validated", async () => {
  const pack = new CreditPack(packDocument());
  await pack.validate();
  assert.equal(pack.nac, 4_990);
  assert.equal(pack.purchaseLimits.minPerPurchase, 1);

  await assert.rejects(
    new CreditPack(packDocument({ priceMicro: 4_990.5 })).validate(),
    /priceMicro/,
  );
  await assert.rejects(
    new CreditPack(packDocument({ nac: 0 })).validate(),
    /nac/,
  );
  await assert.rejects(
    new CreditPack(
      packDocument({
        purchaseLimits: { minPerPurchase: 5, maxPerPurchase: 3, maxPerUser: 0, periodDays: 0 },
      }),
    ).validate(),
    /maxPerPurchase/,
  );
});

test("subscription references the auth user and validates lifecycle fields", async () => {
  assert.equal(BillingSubscription.schema.path("userId").options.ref, "User");

  const subscription = new BillingSubscription({
    userId,
    planSlug: "pro",
    billingInterval: "annual",
    status: "active",
    startDate: new Date("2026-01-01T00:00:00Z"),
    currentPeriodStart: new Date("2026-01-01T00:00:00Z"),
    currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
    trialStart: new Date("2025-12-25T00:00:00Z"),
    trialEnd: new Date("2026-01-01T00:00:00Z"),
    renewalStatus: "enabled",
  });
  await subscription.validate();

  await assert.rejects(
    new BillingSubscription({ planSlug: "pro" }).validate(),
    /userId/,
  );
  await assert.rejects(
    new BillingSubscription({ userId, planSlug: "pro", status: "suspended" }).validate(),
    /status/,
  );
  await assert.rejects(
    new BillingSubscription({ userId, planSlug: "pro", billingInterval: "weekly" }).validate(),
    /billingInterval/,
  );
  await assert.rejects(
    new BillingSubscription({
      userId,
      planSlug: "pro",
      currentPeriodStart: new Date("2026-02-01T00:00:00Z"),
      currentPeriodEnd: new Date("2026-01-01T00:00:00Z"),
    }).validate(),
    /currentPeriodEnd/,
  );
});

test("wallet balances are integer NAC only and expose total/available balances", async () => {
  const wallet = new BillingWallet(walletDocument({ reservedBalance: 30 }));
  await wallet.validate();
  assert.equal(wallet.totalBalance, 375);
  assert.equal(wallet.availableBalance, 345);
  assert.equal(wallet.creditUnit, "NAC");

  await assert.rejects(
    new BillingWallet(walletDocument({ purchasedBalance: 1.5 })).validate(),
    /purchasedBalance/,
  );
  await assert.rejects(
    new BillingWallet(walletDocument({ promotionalBalance: -1 })).validate(),
    /promotionalBalance/,
  );
  await assert.rejects(
    new BillingWallet(walletDocument({ freeMonthlyBalance: Number.NaN })).validate(),
    /freeMonthlyBalance/,
  );
  await assert.rejects(
    new BillingWallet(walletDocument({ reservedBalance: 376 })).validate(),
    /reservedBalance/,
  );
  await assert.rejects(
    new BillingWallet(walletDocument({ status: "paused" })).validate(),
    /status/,
  );
});

test("ledger validates credit/debit arithmetic before anything is written", async () => {
  const credit = new BillingLedgerEntry(ledgerDocument());
  await credit.validate();

  const debit = new BillingLedgerEntry(
    ledgerDocument({
      transactionType: "usage_settlement",
      bucket: "free",
      direction: "debit",
      amountNac: 20,
      balanceBefore: 100,
      balanceAfter: 80,
    }),
  );
  await debit.validate();

  await assert.rejects(
    new BillingLedgerEntry(ledgerDocument({ balanceAfter: 124 })).validate(),
    /balanceAfter/,
  );
  await assert.rejects(
    new BillingLedgerEntry(
      ledgerDocument({
        direction: "debit",
        amountNac: 500,
        balanceBefore: 100,
        balanceAfter: 0,
      }),
    ).validate(),
    /below zero/,
  );
  await assert.rejects(
    new BillingLedgerEntry(ledgerDocument({ amountNac: 0 })).validate(),
    /amountNac/,
  );
  await assert.rejects(
    new BillingLedgerEntry(ledgerDocument({ bucket: "unknown" })).validate(),
    /bucket/,
  );
});

test("reservation status, amounts and bucket breakdown are validated", async () => {
  const reservation = new BillingUsageReservation({
    userId,
    walletId,
    requestId: "request-1",
    turnId: "turn-1",
    idempotencyKey: "reserve-request-1",
    reservedNac: 12,
    bucketAllocations: [
      { bucket: "free", amountNac: 2 },
      { bucket: "included", amountNac: 10 },
    ],
    pricingVersion: 3,
    model: "deepseek/deepseek-chat",
    provider: "deepseek",
    expiresAt: new Date(Date.now() + 60_000),
  });
  await reservation.validate();
  assert.equal(reservation.status, "reserved");

  await assert.rejects(
    new BillingUsageReservation({
      ...reservation.toObject(),
      _id: undefined,
      status: "captured",
      idempotencyKey: "reserve-invalid-status",
    }).validate(),
    /status/,
  );
  await assert.rejects(
    new BillingUsageReservation({
      ...reservation.toObject(),
      _id: undefined,
      idempotencyKey: "reserve-over-settled",
      settledNac: 13,
    }).validate(),
    /settledNac/,
  );
  await assert.rejects(
    new BillingUsageReservation({
      ...reservation.toObject(),
      _id: undefined,
      idempotencyKey: "reserve-bad-allocation",
      bucketAllocations: [{ bucket: "free", amountNac: 2 }],
    }).validate(),
    /bucketAllocations/,
  );
});

test("usage records reject invalid tokens, modes, costs and negative NAC", async () => {
  const record = new BillingUsageRecord({
    userId,
    projectId,
    conversationId,
    requestId: "request-2",
    turnId: "turn-2",
    provider: "deepseek",
    model: "deepseek/deepseek-chat",
    mode: "agent",
    inputTokens: 1200,
    outputTokens: 300,
    cachedInputTokens: 100,
    reasoningTokens: 50,
    estimated: false,
    providerCostMicro: 1_250,
    retailNac: 3,
    pricingVersion: 4,
  });
  await record.validate();
  assert.equal(record.settlementStatus, "pending");

  await assert.rejects(
    new BillingUsageRecord({
      userId,
      requestId: "request-3",
      provider: "p",
      model: "m",
      mode: "ask",
      inputTokens: -1,
    }).validate(),
    /inputTokens/,
  );
  await assert.rejects(
    new BillingUsageRecord({
      userId,
      requestId: "request-4",
      provider: "p",
      model: "m",
      mode: "chat",
    }).validate(),
    /mode/,
  );
  await assert.rejects(
    new BillingUsageRecord({
      userId,
      requestId: "request-5",
      provider: "p",
      model: "m",
      mode: "ask",
      providerCostMicro: 1.5,
    }).validate(),
    /providerCostMicro/,
  );
  await assert.rejects(
    new BillingUsageRecord({
      userId,
      requestId: "request-6",
      provider: "p",
      model: "m",
      mode: "ask",
      retailNac: -3,
    }).validate(),
    /retailNac/,
  );
});

test("trial policy seeds seven days and 500 NAC and validates its bounds", async () => {
  const policy = new BillingTrialPolicy(TRIAL_DEFAULTS);
  await policy.validate();
  assert.equal(policy.trialDays, 7);
  assert.equal(policy.credits, 500);
  assert.equal(policy.maxModelTier, 2);

  await assert.rejects(
    new BillingTrialPolicy({ ...TRIAL_DEFAULTS, trialDays: 0 }).validate(),
    /trialDays/,
  );
  await assert.rejects(
    new BillingTrialPolicy({ ...TRIAL_DEFAULTS, credits: 12.5 }).validate(),
    /credits/,
  );
});

test("billing initialization refuses to run before the database is ready", async () => {
  await assert.rejects(
    initializeBillingDatabase({ ready: () => false }),
    /not ready/,
  );
});

test("billing initialization surfaces index and seed failures", async () => {
  await assert.rejects(
    initializeBillingDatabase({
      ready: () => true,
      models: [{ createIndexes: async () => { throw new Error("index build failed"); } }],
      seed: async () => ({ plans: {}, creditPacks: {}, trialPolicies: {} }),
    }),
    /index build failed/,
  );

  await assert.rejects(
    initializeBillingDatabase({
      ready: () => true,
      models: [{ createIndexes: async () => undefined }],
      seed: async () => { throw new Error("seed failed"); },
    }),
    /seed failed/,
  );
});
