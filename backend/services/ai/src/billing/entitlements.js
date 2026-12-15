// Pure access rules. The AI service is the only authority: the frontend may
// hide or show whatever it likes, but every request re-checks these rules
// server-side before a provider is called.

export const SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due", "canceled", "expired"]

export const FREE_PLAN_SLUG = "free"

export const isSubscriptionEntitled = (subscription, now = new Date()) => {
  if (!subscription) return false
  if (!["trialing", "active", "past_due"].includes(subscription.status)) return false
  if (subscription.currentPeriodEnd && new Date(subscription.currentPeriodEnd) < now) {
    return false
  }
  if (subscription.trialEndsAt && subscription.status === "trialing") {
    return new Date(subscription.trialEndsAt) < now
  }
  return true
}

/**
 * The plan that governs a user right now. No active subscription (or an
 * expired trial) falls back to the free plan; purchased credits never unlock
 * subscription-exclusive models on their own.
 */
export const resolvePlan = ({ subscription, plans, now = new Date() }) => {
  const free = plans.find((plan) => plan.slug === FREE_PLAN_SLUG) ?? plans[0]
  if (!isSubscriptionEntitled(subscription, now)) return free
  return plans.find((plan) => plan.slug === subscription.planSlug) ?? free
}

export const canUseModel = ({ plan, model, allowPurchasedUnlock = false }) => {
  if (!model) return { allowed: false, reason: "This model is not available." }
  if (model.status !== "active") {
    return { allowed: false, reason: "This model is currently unavailable." }
  }
  if (plan?.slug === FREE_PLAN_SLUG && !model.freeEligible && !allowPurchasedUnlock) {
    return {
      allowed: false,
      reason: "This model requires a paid plan.",
      upgrade: true,
    }
  }
  const tier = Number(model.tier) || 0
  const maxTier = Number(plan?.maxModelTier) || 0
  if (tier > maxTier) {
    return {
      allowed: false,
      reason: "Your plan does not include this model.",
      upgrade: true,
    }
  }
  return { allowed: true, reason: "" }
}

export const canUseMode = ({ plan, mode }) => {
  const modes = plan?.modes || {}
  if (mode === "ask") return { allowed: modes.ask !== false }
  if (mode === "build") return { allowed: Boolean(modes.build) }
  if (mode === "agent") return { allowed: Boolean(modes.agent) }
  return { allowed: false, reason: "Unknown AI mode." }
}

// ---- wallet buckets ------------------------------------------------------
// Spending order: free allowance, then subscription allowance, then
// promotional credits, then purchased credits (which never expire silently).
export const WALLET_BUCKETS = ["free", "included", "promo", "purchased"]

export const totalBalance = (wallet) =>
  WALLET_BUCKETS.reduce((sum, bucket) => sum + Math.max(0, Number(wallet?.[bucket]) || 0), 0)

export const availableBalance = (wallet) =>
  Math.max(0, totalBalance(wallet) - Math.max(0, Number(wallet?.reserved) || 0))

/**
 * Splits `amount` across buckets in spending order.
 * Returns { allocations, covered } where covered is false when the balance is
 * short (the caller must then reject or partially settle deliberately).
 */
export const allocateFromBuckets = (wallet, amount) => {
  let remaining = Math.max(0, Math.floor(amount))
  const allocations = {}
  for (const bucket of WALLET_BUCKETS) {
    if (remaining <= 0) break
    const balance = Math.max(0, Math.floor(Number(wallet?.[bucket]) || 0))
    const take = Math.min(balance, remaining)
    if (take > 0) {
      allocations[bucket] = take
      remaining -= take
    }
  }
  return { allocations, covered: remaining === 0, shortfall: remaining }
}