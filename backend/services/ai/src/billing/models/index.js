import BillingPlan from "./plan.model.js";
import CreditPack from "./creditPack.model.js";
import BillingSubscription from "./subscription.model.js";
import BillingWallet from "./wallet.model.js";
import BillingLedgerEntry from "./ledgerEntry.model.js";
import BillingUsageReservation from "./usageReservation.model.js";
import BillingUsageRecord from "./usageRecord.model.js";
import BillingTrialPolicy from "./trialPolicy.model.js";

export {
  BillingPlan,
  CreditPack,
  BillingSubscription,
  BillingWallet,
  BillingLedgerEntry,
  BillingUsageReservation,
  BillingUsageRecord,
  BillingTrialPolicy,
};

// Importing this index registers every billing model on the default Mongoose
// connection, and gives initialization one authoritative list to index.
export const BILLING_MODELS = Object.freeze([
  BillingPlan,
  CreditPack,
  BillingSubscription,
  BillingWallet,
  BillingLedgerEntry,
  BillingUsageReservation,
  BillingUsageRecord,
  BillingTrialPolicy,
]);
