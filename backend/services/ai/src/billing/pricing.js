import { assertSafeInteger, MICRO_USD_PER_CREDIT } from "./money.js"

// Default commercial knobs. Every value is overridable from the admin
// dashboard (AiPricingConfig collection); these are launch defaults only.
export const DEFAULT_PRICING_CONFIG = Object.freeze({
  // Retail = provider cost / (1 - margin).
  targetMargin: 0.55,
  // Never price below this margin, even if an admin tries.
  minimumMargin: 0.4,
  // Payment processing estimate (Stripe-like: 2.9% + 30c) used only in
  // profitability estimates, never in the retail price itself.
  paymentFeeRate: 0.029,
  paymentFeeFixedMicro: 300_000,
  // Estimated platform overhead per request (queue, storage, logs).
  infrastructureMicroPerRequest: 200,
  // Credits are always rounded up, with this floor per billable request.
  minimumCreditsPerRequest: 1,
})

const clampMargin = (margin, minimum) => {
  const value = Number(margin)
  if (!Number.isFinite(value)) return minimum
  return Math.min(0.95, Math.max(minimum, value))
}

/**
 * Provider cost for one request, in micro-USD.
 *
 * Prices are micro-USD per 1M tokens. Cached input tokens are billed at the
 * cached rate and removed from the normal input count so a token is never
 * counted twice. Reasoning tokens are billed as output when the provider
 * reports them separately.
 */
export const providerCostMicro = (usage = {}, prices = {}) => {
  const inputTokens = Math.max(0, Math.floor(Number(usage.inputTokens) || 0))
  const outputTokens = Math.max(0, Math.floor(Number(usage.outputTokens) || 0))
  const reasoningTokens = Math.max(0, Math.floor(Number(usage.reasoningTokens) || 0))
  const cachedTokens = Math.min(
    inputTokens,
    Math.max(0, Math.floor(Number(usage.cachedInputTokens) || 0)),
  )

  const inputPrice = Math.max(0, Number(prices.inputPerMTokMicro) || 0)
  const outputPrice = Math.max(0, Number(prices.outputPerMTokMicro) || 0)
  const cachedPrice = Math.max(0, Number(prices.cachedInputPerMTokMicro) || inputPrice)

  const billableInput = inputTokens - cachedTokens
  const billableOutput = outputTokens + reasoningTokens

  const cost =
    (billableInput * inputPrice) / 1_000_000 +
    (cachedTokens * cachedPrice) / 1_000_000 +
    (billableOutput * outputPrice) / 1_000_000

  return assertSafeInteger(Math.round(cost), "provider cost")
}

/**
 * Retail price and credit charge for a request.
 *
 * Retail usage price = provider cost / (1 - margin), then converted to NAC
 * (1000 micro-USD per credit, rounded up). A request that costs the provider
 * anything is never free, and a configured margin can never go below the
 * enforced minimum.
 */
export const priceRequest = ({
  usage = {},
  prices = {},
  config = DEFAULT_PRICING_CONFIG,
} = {}) => {
  const minimumMargin = config.minimumMargin ?? DEFAULT_PRICING_CONFIG.minimumMargin
  const margin = clampMargin(config.targetMargin, minimumMargin)
  const cost = providerCostMicro(usage, prices)
  const retailMicro = cost > 0 ? Math.ceil(cost / (1 - margin)) : 0
  const credits = Math.max(
    retailMicro > 0 ? config.minimumCreditsPerRequest ?? 1 : 0,
    Math.ceil(retailMicro / MICRO_USD_PER_CREDIT),
  )
  const effectiveMargin = retailMicro > 0 ? 1 - cost / retailMicro : 0

  return {
    providerCostMicro: cost,
    retailMicro,
    credits,
    marginApplied: margin,
    effectiveMargin,
    minimumMargin,
    pricesVersion: prices.version ?? null,
  }
}

/**
 * Worst-case reservation for a request before it runs: prompt tokens already
 * known plus the maximum output the model may generate.
 */
export const estimateMaxCostMicro = ({
  estimatedInputTokens = 0,
  maxOutputTokens = 4096,
  prices = {},
} = {}) => providerCostMicro(
  { inputTokens: estimatedInputTokens, outputTokens: maxOutputTokens },
  prices,
)

export const estimateCreditsFor = (options) =>
  priceRequest({ usage: {
    inputTokens: options.estimatedInputTokens,
    outputTokens: options.maxOutputTokens,
  }, prices: options.prices, config: options.config }).credits

/** Gross margin a sale of `priceMicro` at `costMicro` yields (0..1). */
export const grossMargin = (priceMicro, costMicro) => {
  assertSafeInteger(priceMicro, "price")
  assertSafeInteger(costMicro, "cost")
  if (priceMicro === 0) return 0
  return 1 - costMicro / priceMicro
}