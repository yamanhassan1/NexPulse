// Canonical credit buckets shared by the wallet and ledger models.
//
// `entitlements.js` already defines the spending order as free, included,
// promotional, purchased. The wallet stores those buckets under explicit
// balance field names so a database document is self-describing, while ledger
// entries keep the short canonical keys.
import { WALLET_BUCKETS } from "./entitlements.js"

export const LEDGER_BUCKETS = Object.freeze([...WALLET_BUCKETS, "system"])

export const SYSTEM_BUCKET = "system"

export const WALLET_BALANCE_FIELDS = Object.freeze({
  free: "freeMonthlyBalance",
  included: "subscriptionMonthlyBalance",
  promo: "promotionalBalance",
  purchased: "purchasedBalance",
})
