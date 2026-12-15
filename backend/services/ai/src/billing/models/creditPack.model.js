import mongoose from "mongoose";
import { isNonNegativeSafeInteger, isPositiveSafeInteger } from "../money.js";
import { BILLING_CONFIG_VERSION } from "../defaults.js";

const nonNegativeInteger = {
  validator: isNonNegativeSafeInteger,
  message: "{PATH} must be a non-negative safe integer",
};

const positiveInteger = {
  validator: isPositiveSafeInteger,
  message: "{PATH} must be a positive safe integer",
};

const purchaseLimitsSchema = new mongoose.Schema(
  {
    // 0 means unlimited for the max fields; minPerPurchase defaults to one.
    minPerPurchase: {
      type: Number,
      default: 1,
      validate: {
        validator: (value) => Number.isSafeInteger(value) && value >= 1,
        message: "purchaseLimits.minPerPurchase must be a positive safe integer",
      },
    },
    maxPerPurchase: { type: Number, default: 0, validate: nonNegativeInteger },
    maxPerUser: { type: Number, default: 0, validate: nonNegativeInteger },
    periodDays: { type: Number, default: 0, validate: nonNegativeInteger },
  },
  { _id: false },
);

const creditPackSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      minlength: 2,
      maxlength: 64,
      match: /^[a-z0-9][a-z0-9_-]*$/,
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, default: "", trim: true, maxlength: 500 },
    priceMicro: {
      type: Number,
      required: true,
      validate: positiveInteger,
    },
    nac: {
      type: Number,
      required: true,
      validate: positiveInteger,
    },
    currency: {
      type: String,
      required: true,
      default: "USD",
      uppercase: true,
      trim: true,
      match: /^[A-Z]{3}$/,
    },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0, validate: nonNegativeInteger },
    purchaseLimits: { type: purchaseLimitsSchema, default: () => ({}) },
    configVersion: {
      type: Number,
      required: true,
      default: BILLING_CONFIG_VERSION,
      validate: {
        validator: (value) => Number.isSafeInteger(value) && value >= 1,
        message: "configVersion must be a positive safe integer",
      },
    },
  },
  { timestamps: true },
);

creditPackSchema.pre("validate", function validatePurchaseLimits() {
  const limits = this.purchaseLimits;
  if (!limits) return;
  if (limits.maxPerPurchase > 0 && limits.maxPerPurchase < limits.minPerPurchase) {
    this.invalidate(
      "purchaseLimits.maxPerPurchase",
      "maxPerPurchase must be 0 (unlimited) or at least minPerPurchase",
    );
  }
  if (limits.maxPerUser > 0 && limits.maxPerUser < limits.minPerPurchase) {
    this.invalidate(
      "purchaseLimits.maxPerUser",
      "maxPerUser must be 0 (unlimited) or at least minPerPurchase",
    );
  }
});

creditPackSchema.index({ active: 1, sortOrder: 1 });

const CreditPack = mongoose.model("CreditPack", creditPackSchema);

export default CreditPack;
