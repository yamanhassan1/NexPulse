import mongoose from "mongoose";
import { isNonNegativeSafeInteger } from "../money.js";
import { WALLET_BUCKETS } from "../entitlements.js";

export const RESERVATION_STATUSES = ["reserved", "settled", "released", "refunded", "expired"];

const nacField = (label) => ({
  type: Number,
  required: true,
  default: 0,
  validate: {
    validator: isNonNegativeSafeInteger,
    message: `${label} must be a non-negative safe integer of NAC`,
  },
});

const bucketAllocationSchema = new mongoose.Schema(
  {
    bucket: { type: String, enum: WALLET_BUCKETS, required: true },
    amountNac: {
      type: Number,
      required: true,
      validate: {
        validator: isNonNegativeSafeInteger,
        message: "allocations.amountNac must be a non-negative safe integer of NAC",
      },
    },
  },
  { _id: false },
);

const usageReservationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    walletId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BillingWallet",
      required: true,
    },
    requestId: { type: String, required: true, trim: true, maxlength: 200 },
    turnId: { type: String, trim: true, maxlength: 200, default: "" },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      minlength: 1,
      maxlength: 200,
    },
    reservedNac: {
      type: Number,
      required: true,
      validate: {
        validator: (value) => Number.isSafeInteger(value) && value >= 0,
        message: "reservedNac must be a non-negative safe integer of NAC",
      },
    },
    settledNac: nacField("settledNac"),
    status: {
      type: String,
      enum: RESERVATION_STATUSES,
      required: true,
      default: "reserved",
    },
    bucketAllocations: { type: [bucketAllocationSchema], default: [] },
    pricingVersion: {
      type: Number,
      required: true,
      default: 0,
      validate: {
        validator: isNonNegativeSafeInteger,
        message: "pricingVersion must be a non-negative safe integer",
      },
    },
    model: { type: String, trim: true, maxlength: 200, default: "" },
    provider: { type: String, trim: true, maxlength: 64, default: "" },
    expiresAt: { type: Date, required: true },
    settledAt: { type: Date, default: null },
    releasedAt: { type: Date, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

usageReservationSchema.pre("validate", function validateReservationAmounts() {
  if (this.settledNac > this.reservedNac) {
    this.invalidate("settledNac", "settledNac must not exceed reservedNac");
  }
  if (Array.isArray(this.bucketAllocations) && this.bucketAllocations.length > 0) {
    const total = this.bucketAllocations.reduce(
      (sum, allocation) => sum + (Number(allocation.amountNac) || 0),
      0,
    );
    if (total !== this.reservedNac) {
      this.invalidate(
        "bucketAllocations",
        "bucketAllocations amounts must sum to reservedNac",
      );
    }
  }
});

usageReservationSchema.index({ userId: 1, createdAt: -1 });
usageReservationSchema.index({ walletId: 1, status: 1 });
usageReservationSchema.index({ status: 1, expiresAt: 1 });
usageReservationSchema.index({ requestId: 1, turnId: 1 });

const BillingUsageReservation = mongoose.model(
  "BillingUsageReservation",
  usageReservationSchema,
);

export default BillingUsageReservation;
