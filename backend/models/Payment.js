const mongoose = require("mongoose");

const PAYMENT_STATUSES = [
  "created",
  "pending",
  "verifying",
  "on_hold",
  "succeeded",
  "failed",
  "cancelled",
  "superseded",
  "refund_pending",
  "refunded",
  "partially_refunded",
];

const PAYMENT_METHODS = ["online_upi", "online_other", "cash", "manual"];
const PAYMENT_PURPOSES = ["prepaid", "visit_due", "extra_due", "manual"];

const ALLOWED_PAYMENT_TRANSITIONS = {
  created: new Set(["pending", "verifying", "on_hold", "succeeded", "failed", "cancelled", "superseded"]),
  pending: new Set(["verifying", "on_hold", "succeeded", "failed", "cancelled", "superseded"]),
  verifying: new Set(["on_hold", "succeeded", "failed", "superseded"]),
  on_hold: new Set(["verifying", "succeeded", "failed", "cancelled", "refund_pending"]),
  succeeded: new Set(["refund_pending", "partially_refunded", "refunded"]),
  failed: new Set(["succeeded"]),
  cancelled: new Set(["succeeded"]),
  superseded: new Set(["succeeded"]),
  refund_pending: new Set(["partially_refunded", "refunded"]),
  partially_refunded: new Set(["refund_pending", "partially_refunded", "refunded"]),
  refunded: new Set([]),
};

function canTransitionPayment(fromStatus, toStatus) {
  if (fromStatus === toStatus) return false;
  const set = ALLOWED_PAYMENT_TRANSITIONS[fromStatus];
  return Boolean(set && set.has(toStatus));
}

const paymentSchema = new mongoose.Schema(
  {
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
    },
    collectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      default: null,
    },
    collectedByRole: {
      type: String,
      enum: ["", "customer", "technician", "admin", "support", "system"],
      default: "customer",
    },
    purpose: {
      type: String,
      enum: PAYMENT_PURPOSES,
      default: "visit_due",
    },
    method: {
      type: String,
      enum: PAYMENT_METHODS,
      required: true,
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: "amountPaise must be an integer",
      },
    },
    currency: {
      type: String,
      default: "INR",
      enum: ["INR"],
    },
    status: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: "created",
    },
    needsReview: {
      type: Boolean,
      default: false,
    },
    dueVersion: {
      type: Number,
      default: 1,
    },
    razorpay: {
      orderId: { type: String, trim: true, default: undefined },
      paymentId: { type: String, trim: true, default: undefined },
      qrId: { type: String, trim: true, default: undefined },
      qrImageUrl: { type: String, trim: true, default: "" },
      signatureVerified: { type: Boolean, default: false },
      method: { type: String, trim: true, default: "" },
      vpaMasked: { type: String, trim: true, default: "" },
      amountReceivedPaise: { type: Number, default: 0 },
    },
    cash: {
      confirmedByCustomer: { type: Boolean, default: false },
      confirmedAt: { type: Date, default: null },
      disputedAt: { type: Date, default: null },
      confirmCodeHash: { type: String, default: "" },
      confirmCodePlainForCustomer: { type: String, default: "" },
      confirmCodeExpiresAt: { type: Date, default: null },
      technicianNote: { type: String, trim: true, maxlength: 300, default: "" },
      adminDecisionReason: { type: String, trim: true, maxlength: 300, default: "" },
    },
    payLinkTokenHash: { type: String, trim: true, default: undefined },
    payLinkExpiresAt: { type: Date, default: null },
    failureReason: { type: String, trim: true, maxlength: 300, default: "" },
    note: { type: String, trim: true, maxlength: 300, default: "" },
    idempotencyKey: { type: String, trim: true, default: undefined },
    expiresAt: { type: Date, default: null },
    reconcileAttempts: { type: Number, default: 0 },
    lastReconciledAt: { type: Date, default: null },
    reconcileLeaseUntil: { type: Date, default: null },
    history: {
      type: [
        {
          from: { type: String, default: "" },
          to: { type: String, required: true },
          at: { type: Date, default: Date.now },
          actorId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
          actorRole: { type: String, default: "system" },
          note: { type: String, trim: true, maxlength: 300, default: "" },
        },
      ],
      default: [],
    },
    refunds: {
      type: [
        {
          amountPaise: { type: Number, required: true, min: 1 },
          razorpayRefundId: { type: String, trim: true, default: "" },
          reason: { type: String, required: true, trim: true, maxlength: 300 },
          method: { type: String, enum: ["razorpay", "cash", "manual"], default: "razorpay" },
          by: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
          status: { type: String, enum: ["pending", "processed", "failed"], default: "processed" },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

paymentSchema.index({ booking: 1, createdAt: -1 });
paymentSchema.index({ "razorpay.orderId": 1 }, { unique: true, sparse: true });
paymentSchema.index({ "razorpay.paymentId": 1 }, { unique: true, sparse: true });
paymentSchema.index({ status: 1, updatedAt: 1 });
paymentSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
paymentSchema.index({ needsReview: 1, status: 1, updatedAt: -1 });
paymentSchema.index({ collectedBy: 1, method: 1, status: 1 });
paymentSchema.index({ payLinkTokenHash: 1 }, { sparse: true });

const Payment = mongoose.model("Payment", paymentSchema);

module.exports = {
  Payment,
  PAYMENT_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_PURPOSES,
  ALLOWED_PAYMENT_TRANSITIONS,
  canTransitionPayment,
};
