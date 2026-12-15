import mongoose from "mongoose";
import { isNonNegativeSafeInteger, isPositiveSafeInteger } from "../money.js";
import { LEDGER_BUCKETS } from "../buckets.js";

export const LEDGER_ENTRY_TYPES = [
  "free_allocation",
  "subscription_allocation",
  "promotional_allocation",
  "credit_purchase",
  "usage_reservation",
  "usage_settlement",
  "reservation_release",
  "usage_refund",
  "administrative_adjustment",
  "credit_expiration",
  "subscription_expiration",
];

export const LEDGER_DIRECTIONS = ["credit", "debit"];

const nonNegativeInteger = {
  validator: isNonNegativeSafeInteger,
  message: "{PATH} must be a non-negative safe integer of NAC",
};

const positiveInteger = {
  validator: isPositiveSafeInteger,
  message: "{PATH} must be a positive safe integer of NAC",
};

const ledgerEntrySchema = new mongoose.Schema(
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
    transactionType: {
      type: String,
      enum: LEDGER_ENTRY_TYPES,
      required: true,
    },
    bucket: {
      type: String,
      enum: LEDGER_BUCKETS,
      required: true,
    },
    direction: {
      type: String,
      enum: LEDGER_DIRECTIONS,
      required: true,
    },
    amountNac: {
      type: Number,
      required: true,
      validate: positiveInteger,
    },
    // Balances are for the entry's bucket, not the wallet total. A transaction
    // that touches multiple buckets writes one entry per bucket.
    balanceBefore: {
      type: Number,
      required: true,
      validate: nonNegativeInteger,
    },
    balanceAfter: {
      type: Number,
      required: true,
      validate: nonNegativeInteger,
    },
    relatedReservationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BillingUsageReservation",
      default: null,
    },
    relatedUsageRecordId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BillingUsageRecord",
      default: null,
    },
    relatedPaymentReference: { type: String, trim: true, maxlength: 255, default: "" },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      minlength: 1,
      maxlength: 200,
    },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

ledgerEntrySchema.pre("validate", function validateLedgerArithmetic() {
  if (
    !isPositiveSafeInteger(this.amountNac) ||
    !isNonNegativeSafeInteger(this.balanceBefore) ||
    !isNonNegativeSafeInteger(this.balanceAfter)
  ) {
    return;
  }
  if (this.direction === "debit" && this.balanceBefore < this.amountNac) {
    this.invalidate("amountNac", "A debit cannot take a bucket balance below zero");
    return;
  }
  const expected =
    this.direction === "credit"
      ? this.balanceBefore + this.amountNac
      : this.balanceBefore - this.amountNac;
  if (expected !== this.balanceAfter) {
    this.invalidate(
      "balanceAfter",
      "balanceAfter must equal balanceBefore plus or minus amountNac",
    );
  }
});

const IMMUTABLE_MESSAGE =
  "Billing ledger entries are append-only and cannot be modified or deleted";

ledgerEntrySchema.pre("save", function rejectExistingLedgerSave() {
  if (!this.isNew) {
    throw new Error(IMMUTABLE_MESSAGE);
  }
});

for (const operation of [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findOneAndReplace",
  "replaceOne",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
]) {
  ledgerEntrySchema.pre(operation, function rejectLedgerMutation() {
    throw new Error(IMMUTABLE_MESSAGE);
  });
}

ledgerEntrySchema.pre("deleteOne", { document: true, query: false }, function rejectLedgerDocumentDelete() {
  throw new Error(IMMUTABLE_MESSAGE);
});

// Bulk writes bypass query middleware, so refuse them explicitly. Append-only
// inserts remain available through create()/insertMany().
ledgerEntrySchema.statics.bulkWrite = async function rejectLedgerBulkWrite() {
  throw new Error(IMMUTABLE_MESSAGE);
};

ledgerEntrySchema.index({ userId: 1, createdAt: -1, _id: -1 });
ledgerEntrySchema.index({ walletId: 1, createdAt: -1, _id: -1 });

const BillingLedgerEntry = mongoose.model("BillingLedgerEntry", ledgerEntrySchema);

export default BillingLedgerEntry;
