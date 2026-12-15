import mongoose from "mongoose";
import { isNonNegativeSafeInteger } from "../money.js";
import { BILLING_CONFIG_VERSION } from "../defaults.js";

const nonNegativeInteger = {
  validator: isNonNegativeSafeInteger,
  message: "{PATH} must be a non-negative safe integer",
};

const modesSchema = new mongoose.Schema(
  {
    ask: { type: Boolean, default: true },
    build: { type: Boolean, default: true },
    agent: { type: Boolean, default: false },
  },
  { _id: false },
);

const limitsSchema = new mongoose.Schema(
  {
    dailyRequests: { type: Number, default: 0, validate: nonNegativeInteger },
    agentToolCalls: { type: Number, default: 0, validate: nonNegativeInteger },
    concurrency: {
      type: Number,
      default: 1,
      validate: {
        validator: (value) => Number.isSafeInteger(value) && value >= 1,
        message: "limits.concurrency must be a positive safe integer",
      },
    },
    maxContextTokens: { type: Number, default: 0, validate: nonNegativeInteger },
  },
  { _id: false },
);

const planSchema = new mongoose.Schema(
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
    monthlyPriceMicro: {
      type: Number,
      required: true,
      default: 0,
      validate: nonNegativeInteger,
    },
    annualPriceMicro: {
      type: Number,
      required: true,
      default: 0,
      validate: nonNegativeInteger,
    },
    currency: {
      type: String,
      required: true,
      default: "USD",
      uppercase: true,
      trim: true,
      match: /^[A-Z]{3}$/,
    },
    includedCredits: {
      type: Number,
      required: true,
      default: 0,
      validate: nonNegativeInteger,
    },
    maxModelTier: {
      type: Number,
      required: true,
      default: 0,
      validate: nonNegativeInteger,
    },
    modes: { type: modesSchema, default: () => ({}) },
    limits: { type: limitsSchema, default: () => ({}) },
    features: { type: [String], default: [] },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0, validate: nonNegativeInteger },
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

planSchema.index({ active: 1, sortOrder: 1 });

const BillingPlan = mongoose.model("BillingPlan", planSchema);

export default BillingPlan;
