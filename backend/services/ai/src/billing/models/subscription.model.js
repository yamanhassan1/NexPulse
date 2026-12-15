import mongoose from "mongoose";

export const SUBSCRIPTION_STATUSES = [
  "trialing",
  "active",
  "past_due",
  "canceled",
  "expired",
  "incomplete",
];

export const SUBSCRIPTION_INTERVALS = ["monthly", "annual"];

export const RENEWAL_STATUSES = ["enabled", "disabled", "pending"];

const subscriptionSchema = new mongoose.Schema(
  {
    // References the Auth service's existing User `_id`; this service does not
    // define or own a second User collection.
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    planSlug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 64,
    },
    billingInterval: {
      type: String,
      enum: SUBSCRIPTION_INTERVALS,
      required: true,
      default: "monthly",
    },
    status: {
      type: String,
      enum: SUBSCRIPTION_STATUSES,
      required: true,
      default: "incomplete",
    },
    startDate: { type: Date, required: true, default: Date.now },
    currentPeriodStart: { type: Date, default: null },
    currentPeriodEnd: { type: Date, default: null },
    trialStart: { type: Date, default: null },
    trialEnd: { type: Date, default: null },
    canceledAt: { type: Date, default: null },
    renewalStatus: {
      type: String,
      enum: RENEWAL_STATUSES,
      default: "enabled",
    },
    paymentProvider: { type: String, trim: true, maxlength: 64, default: "" },
    externalSubscriptionId: { type: String, trim: true, maxlength: 255, default: "" },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

subscriptionSchema.pre("validate", function validateSubscriptionDates() {
  if (
    this.currentPeriodStart &&
    this.currentPeriodEnd &&
    this.currentPeriodEnd < this.currentPeriodStart
  ) {
    this.invalidate("currentPeriodEnd", "currentPeriodEnd must not be before currentPeriodStart");
  }
  if (this.trialStart && this.trialEnd && this.trialEnd < this.trialStart) {
    this.invalidate("trialEnd", "trialEnd must not be before trialStart");
  }
  if (this.startDate && this.canceledAt && this.canceledAt < this.startDate) {
    this.invalidate("canceledAt", "canceledAt must not be before startDate");
  }
});

// Supports entitlement lookups and the one-current-subscription-per-user query.
subscriptionSchema.index({ userId: 1, status: 1, currentPeriodEnd: -1 });
subscriptionSchema.index({ status: 1, currentPeriodEnd: 1 });
subscriptionSchema.index(
  { paymentProvider: 1, externalSubscriptionId: 1 },
  { partialFilterExpression: { externalSubscriptionId: { $gt: "" } } },
);

const BillingSubscription = mongoose.model("BillingSubscription", subscriptionSchema);

export default BillingSubscription;
