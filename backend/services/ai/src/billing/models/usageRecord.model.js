import mongoose from "mongoose";
import { isNonNegativeSafeInteger } from "../money.js";

export const AI_MODES = ["ask", "build", "agent"];

export const USAGE_SETTLEMENT_STATUSES = ["pending", "settled", "failed", "released"];

export const USAGE_REQUEST_STATUSES = ["started", "completed", "failed", "cancelled"];

const tokenField = (label) => ({
  type: Number,
  required: true,
  default: 0,
  validate: {
    validator: isNonNegativeSafeInteger,
    message: `${label} must be a non-negative safe integer`,
  },
});

const usageRecordSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      default: null,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AiConversation",
      default: null,
    },
    requestId: { type: String, required: true, trim: true, maxlength: 200 },
    turnId: { type: String, trim: true, maxlength: 200, default: "" },
    provider: { type: String, required: true, trim: true, maxlength: 64 },
    model: { type: String, required: true, trim: true, maxlength: 200 },
    mode: { type: String, required: true, enum: AI_MODES },
    inputTokens: tokenField("inputTokens"),
    outputTokens: tokenField("outputTokens"),
    cachedInputTokens: tokenField("cachedInputTokens"),
    reasoningTokens: tokenField("reasoningTokens"),
    estimated: { type: Boolean, default: false },
    providerCostMicro: {
      type: Number,
      required: true,
      default: 0,
      validate: {
        validator: isNonNegativeSafeInteger,
        message: "providerCostMicro must be a non-negative safe integer of micro-USD",
      },
    },
    retailNac: {
      type: Number,
      required: true,
      default: 0,
      validate: {
        validator: isNonNegativeSafeInteger,
        message: "retailNac must be a non-negative safe integer of NAC",
      },
    },
    pricingVersion: {
      type: Number,
      required: true,
      default: 0,
      validate: {
        validator: isNonNegativeSafeInteger,
        message: "pricingVersion must be a non-negative safe integer",
      },
    },
    reservationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BillingUsageReservation",
      default: null,
    },
    settlementStatus: {
      type: String,
      enum: USAGE_SETTLEMENT_STATUSES,
      required: true,
      default: "pending",
    },
    requestStatus: {
      type: String,
      enum: USAGE_REQUEST_STATUSES,
      required: true,
      default: "completed",
    },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

usageRecordSchema.index({ userId: 1, createdAt: -1 });
usageRecordSchema.index({ projectId: 1, createdAt: -1 });
usageRecordSchema.index({ conversationId: 1, turnId: 1 });
usageRecordSchema.index({ reservationId: 1 });

const BillingUsageRecord = mongoose.model("BillingUsageRecord", usageRecordSchema);

export default BillingUsageRecord;
