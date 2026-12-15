import mongoose from "mongoose";
import { isNonNegativeSafeInteger } from "../money.js";
import { BILLING_CONFIG_VERSION } from "../defaults.js";

const modesSchema = new mongoose.Schema(
  {
    ask: { type: Boolean, default: true },
    build: { type: Boolean, default: true },
    agent: { type: Boolean, default: true },
  },
  { _id: false },
);

const trialPolicySchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      default: "default",
      maxlength: 64,
      match: /^[a-z0-9][a-z0-9_-]*$/,
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, default: "", trim: true, maxlength: 500 },
    trialDays: {
      type: Number,
      required: true,
      validate: {
        validator: (value) => Number.isSafeInteger(value) && value >= 1 && value <= 365,
        message: "trialDays must be an integer between 1 and 365",
      },
    },
    credits: {
      type: Number,
      required: true,
      default: 0,
      validate: {
        validator: isNonNegativeSafeInteger,
        message: "credits must be a non-negative safe integer of NAC",
      },
    },
    maxModelTier: {
      type: Number,
      required: true,
      default: 0,
      validate: {
        validator: isNonNegativeSafeInteger,
        message: "maxModelTier must be a non-negative safe integer",
      },
    },
    modes: { type: modesSchema, default: () => ({}) },
    active: { type: Boolean, default: true },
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

const BillingTrialPolicy = mongoose.model("BillingTrialPolicy", trialPolicySchema);

export default BillingTrialPolicy;
