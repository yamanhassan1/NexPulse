// Money is stored as integer micro-USD (1 USD = 1_000_000) so no billing math
// ever touches floating point. NexPulse AI Credits (NAC) are the retail unit:
// 1 NAC = $0.001 of retail AI usage, i.e. 1000 micro-USD.

export const MICRO_USD_PER_USD = 1_000_000
export const MICRO_USD_PER_CREDIT = 1_000
export const CREDITS_PER_USD = MICRO_USD_PER_USD / MICRO_USD_PER_CREDIT

const MAX_SAFE = Number.MAX_SAFE_INTEGER

export const isNonNegativeSafeInteger = (value) =>
  Number.isSafeInteger(value) && value >= 0 && value <= MAX_SAFE

export const isPositiveSafeInteger = (value) =>
  Number.isSafeInteger(value) && value > 0 && value <= MAX_SAFE

export const assertSafeInteger = (value, label = "amount") => {
  if (!isNonNegativeSafeInteger(value)) {
    throw new Error(`${label} must be a non-negative safe integer of micro-USD`)
  }
  return value
}

export const usdToMicro = (usd) => {
  const value = Number(usd)
  if (!Number.isFinite(value) || value < 0) {
    throw new Error("USD amount must be a non-negative finite number")
  }
  return Math.round(value * MICRO_USD_PER_USD)
}

export const microToUsd = (micro) => assertSafeInteger(micro) / MICRO_USD_PER_USD

export const formatMicroUsd = (micro) => `$${microToUsd(micro).toFixed(4)}`

export const creditsToMicro = (credits) => {
  assertSafeInteger(credits, "credits")
  return credits * MICRO_USD_PER_CREDIT
}

export const microToCredits = (micro, { round = "ceil" } = {}) => {
  assertSafeInteger(micro)
  if (micro === 0) return 0
  const exact = micro / MICRO_USD_PER_CREDIT
  return round === "floor" ? Math.floor(exact) : Math.ceil(exact)
}

export const formatCredits = (credits) => {
  const value = Number(credits) || 0
  return value.toLocaleString()
}