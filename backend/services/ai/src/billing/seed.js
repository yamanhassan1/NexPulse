import {
  BillingPlan,
  CreditPack,
  BillingTrialPolicy,
} from "./models/index.js";
import {
  PLAN_DEFAULTS,
  CREDIT_PACK_DEFAULTS,
  TRIAL_DEFAULTS,
} from "./defaults.js";

const isDuplicateKeyError = (error) => error?.code === 11000;

/**
 * Inserts a default document only when its stable slug is missing.
 *
 * `$setOnInsert` is deliberate: startup must never overwrite a value an
 * administrator has already edited. A concurrent replica starting at the same
 * time can race the upsert; the unique slug index turns that race into a
 * duplicate-key error which is safe to treat as "already seeded".
 */
const seedBySlug = async (Model, documents) => {
  const result = { inserted: 0, preserved: 0 };

  const now = new Date();

  for (const document of documents) {
    try {
      const outcome = await Model.updateOne(
        { slug: document.slug },
        { $setOnInsert: { ...document, createdAt: now, updatedAt: now } },
        {
          upsert: true,
          runValidators: true,
          setDefaultsOnInsert: true,
          // Do not bump updatedAt on existing documents during startup.
          timestamps: false,
        },
      );
      if (outcome.upsertedCount > 0) result.inserted += 1;
      else result.preserved += 1;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        result.preserved += 1;
        continue;
      }
      throw error;
    }
  }

  return result;
};

/**
 * Seeds the launch plan, credit-pack and trial-policy documents.
 *
 * Safe to call on every boot and from more than one process. It never updates
 * an existing document, never touches user balances, subscriptions, ledgers or
 * usage records, and never creates duplicate slugs.
 */
export const seedBillingDefaults = async ({
  planModel = BillingPlan,
  creditPackModel = CreditPack,
  trialPolicyModel = BillingTrialPolicy,
} = {}) => {
  const [plans, creditPacks, trialPolicies] = await Promise.all([
    seedBySlug(planModel, PLAN_DEFAULTS),
    seedBySlug(creditPackModel, CREDIT_PACK_DEFAULTS),
    seedBySlug(trialPolicyModel, [TRIAL_DEFAULTS]),
  ]);

  return { plans, creditPacks, trialPolicies };
};
