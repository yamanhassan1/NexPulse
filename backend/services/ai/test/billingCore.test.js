import test from "node:test"
import assert from "node:assert/strict"
import {
  MICRO_USD_PER_CREDIT,
  creditsToMicro,
  microToCredits,
  usdToMicro,
} from "../src/billing/money.js"
import {
  DEFAULT_PRICING_CONFIG,
  estimateCreditsFor,
  grossMargin,
  priceRequest,
  providerCostMicro,
} from "../src/billing/pricing.js"
import {
  allocateFromBuckets,
  availableBalance,
  canUseMode,
  canUseModel,
  isSubscriptionEntitled,
  resolvePlan,
  totalBalance,
} from "../src/billing/entitlements.js"

const PRICES = {
  inputPerMTokMicro: 3_000_000, // $3 / 1M input tokens
  outputPerMTokMicro: 15_000_000, // $15 / 1M output tokens
  cachedInputPerMTokMicro: 300_000, // $0.30 / 1M cached
  version: 7,
}

test("money converts between USD and micro-USD without floats", () => {
  assert.equal(usdToMicro(0.001), 1_000)
  assert.equal(usdToMicro(19.99), 19_990_000)
  assert.equal(MICRO_USD_PER_CREDIT, 1_000)
  assert.equal(creditsToMicro(5_000), 5_000_000) // 5,000 NAC = $5 retail
  assert.equal(microToCredits(1_001), 2) // always rounds up
  assert.equal(microToCredits(0), 0)
})

test("provider cost bills input, cached and output tokens separately", () => {
  const cost = providerCostMicro(
    { inputTokens: 1_000_000, outputTokens: 100_000, cachedInputTokens: 400_000 },
    PRICES,
  )
  // 600k input at $3 (1,800,000) + 400k cached at $0.30 (120,000)
  // + 100k output at $15 (1,500,000)
  assert.equal(cost, 1_800_000 + 120_000 + 1_500_000)
})

test("cached tokens are never double-counted", () => {
  const withoutCache = providerCostMicro({ inputTokens: 1_000, outputTokens: 0 }, PRICES)
  const withCache = providerCostMicro(
    { inputTokens: 1_000, outputTokens: 0, cachedInputTokens: 1_000 },
    PRICES,
  )
  assert.equal(withoutCache, 3_000)
  assert.equal(withCache, 300)
})

test("reasoning tokens are billed as output", () => {
  const plain = providerCostMicro({ inputTokens: 0, outputTokens: 1_000 }, PRICES)
  const reasoning = providerCostMicro(
    { inputTokens: 0, outputTokens: 400, reasoningTokens: 600 },
    PRICES,
  )
  assert.equal(plain, reasoning)
})

test("retail price applies the target margin and converts to credits", () => {
  const result = priceRequest({
    usage: { inputTokens: 100_000, outputTokens: 20_000 },
    prices: PRICES,
    config: DEFAULT_PRICING_CONFIG,
  })
  // provider cost = 0.3M + 0.3M = $0.60 -> 600,000 micro
  assert.equal(result.providerCostMicro, 600_000)
  // retail = ceil(600000 / 0.45) = 1,333,334 micro
  assert.equal(result.retailMicro, Math.ceil(600_000 / 0.45))
  assert.equal(result.credits, Math.ceil(result.retailMicro / 1_000))
  assert.ok(result.effectiveMargin >= 0.54 && result.effectiveMargin <= 0.56)
  assert.equal(result.pricesVersion, 7)
})

test("a request that costs the provider is never free", () => {
  const result = priceRequest({
    usage: { inputTokens: 1, outputTokens: 0 },
    prices: PRICES,
  })
  assert.ok(result.credits >= 1)
})

test("a zero-cost request charges nothing", () => {
  const result = priceRequest({ usage: {}, prices: PRICES })
  assert.equal(result.credits, 0)
  assert.equal(result.retailMicro, 0)
})

test("margin can never fall below the enforced minimum", () => {
  const result = priceRequest({
    usage: { inputTokens: 10_000, outputTokens: 0 },
    prices: PRICES,
    config: { targetMargin: 0.05, minimumMargin: 0.4 },
  })
  assert.ok(result.marginApplied >= 0.4)
  assert.ok(result.effectiveMargin >= 0.39)
})

test("estimates reserve for the maximum output", () => {
  const estimate = estimateCreditsFor({
    estimatedInputTokens: 2_000,
    maxOutputTokens: 4_096,
    prices: PRICES,
  })
  const actualMax = priceRequest({
    usage: { inputTokens: 2_000, outputTokens: 4_096 },
    prices: PRICES,
  })
  assert.equal(estimate, actualMax.credits)
})

test("gross margin reports the fraction of price that is profit", () => {
  assert.equal(grossMargin(200, 100), 0.5)
  assert.equal(grossMargin(0, 10), 0)
})

test("wallet balances spend in the documented order", () => {
  const wallet = { free: 10, included: 50, promo: 20, purchased: 100, reserved: 0 }
  const { allocations, covered } = allocateFromBuckets(wallet, 65)
  assert.equal(covered, true)
  assert.deepEqual(allocations, { free: 10, included: 50, promo: 5 })
  assert.equal(totalBalance(wallet), 180)
})

test("allocation reports a shortfall instead of going negative", () => {
  const wallet = { free: 5, included: 0, promo: 0, purchased: 5, reserved: 0 }
  const { covered, shortfall } = allocateFromBuckets(wallet, 20)
  assert.equal(covered, false)
  assert.equal(shortfall, 10)
})

test("reserved credits reduce what is available", () => {
  const wallet = { free: 10, included: 10, promo: 0, purchased: 30, reserved: 20 }
  assert.equal(totalBalance(wallet), 50)
  assert.equal(availableBalance(wallet), 30)
})

test("free plan only unlocks free-eligible models", () => {
  const plan = { slug: "free", maxModelTier: 0 }
  const premium = { tier: 3, freeEligible: false, status: "active" }
  const freeModel = { tier: 0, freeEligible: true, status: "active" }
  assert.equal(canUseModel({ plan, model: premium }).allowed, false)
  assert.equal(canUseModel({ plan, model: freeModel }).allowed, true)
})

test("paid plans unlock models up to their tier", () => {
  const plan = { slug: "pro", maxModelTier: 2 }
  assert.equal(canUseModel({ plan, model: { tier: 2, status: "active" } }).allowed, true)
  assert.equal(canUseModel({ plan, model: { tier: 3, status: "active" } }).allowed, false)
})

test("disabled models are rejected for every plan", () => {
  const plan = { slug: "ultra", maxModelTier: 3 }
  assert.equal(canUseModel({ plan, model: { tier: 1, status: "disabled" } }).allowed, false)
})

test("modes follow the plan", () => {
  assert.equal(canUseMode({ plan: { modes: { ask: true, build: false, agent: false } }, mode: "build" }).allowed, false)
  assert.equal(canUseMode({ plan: { modes: { ask: true, build: true, agent: true } }, mode: "agent" }).allowed, true)
})

test("expired subscriptions fall back to the free plan", () => {
  const plans = [
    { slug: "free", maxModelTier: 0 },
    { slug: "pro", maxModelTier: 2 },
  ]
  const subscription = {
    planSlug: "pro",
    status: "active",
    currentPeriodEnd: new Date(Date.now() - 1000),
  }
  assert.equal(isSubscriptionEntitled(subscription), false)
  assert.equal(resolvePlan({ subscription, plans }).slug, "free")

  const live = { ...subscription, currentPeriodEnd: new Date(Date.now() + 86_400_000) }
  assert.equal(resolvePlan({ subscription: live, plans }).slug, "pro")
})