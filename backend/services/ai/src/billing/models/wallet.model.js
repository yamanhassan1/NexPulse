import mongoose from "mongoose";
import { isNonNegativeSafeInteger } from "../money.js";

const nacField = (label) => ({
  type: Number,
  required: true,
  default: 0,
  validate: {
    validator: isNonNegativeSafeInteger,
    message: `${label} must be a non-negative safe integer of NAC`,
  },
});

export const WALLET_STATUSES = ["active", "frozen", "closed"];

const walletSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    freeMonthlyBalance: nacField("freeMonthlyBalance"),
    subscriptionMonthlyBalance: nacField("subscriptionMonthlyBalance"),
    promotionalBalance: nacField("promotionalBalance"),
    purchasedBalance: nacField("purchasedBalance"),
    // Credits held against in-flight requests; available balance subtracts it.
    reservedBalance: nacField("reservedBalance"),
    lastMonthlyAllocationAt: { type: Date, default: null },
    creditUnit: {
      type: String,
      enum: ["NAC"],
      required: true,
      default: "NAC",
    },
    currency: {
      type: String,
      required: true,
      default: "USD",
      uppercase: true,
      trim: true,
      match: /^[A-Z]{3}$/,
    },
    status: {
      type: String,
      enum: WALLET_STATUSES,
      required: true,
      default: "active",
    },
    version: {
      type: Number,
      required: true,
      default: 0,
      validate: {
        validator: isNonNegativeSafeInteger,
        message: "version must be a non-negative safe integer",
      },
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

walletSchema.virtual("totalBalance").get(function totalBalance() {
  return (
    this.freeMonthlyBalance +
    this.subscriptionMonthlyBalance +
    this.promotionalBalance +
    this.purchasedBalance
  );
});

walletSchema.virtual("availableBalance").get(function availableBalance() {
  return Math.max(0, this.totalBalance - this.reservedBalance);
});

walletSchema.pre("validate", function validateReservedBalance() {
  const total =
    (Number(this.freeMonthlyBalance) || 0) +
    (Number(this.subscriptionMonthlyBalance) || 0) +
    (Number(this.promotionalBalance) || 0) +
    (Number(this.purchasedBalance) || 0);
  if (this.reservedBalance > total) {
    this.invalidate(
      "reservedBalance",
      "reservedBalance must not exceed the total wallet balance",
    );
  }
});

const BillingWallet = mongoose.model("BillingWallet", walletSchema);

export default BillingWallet;
