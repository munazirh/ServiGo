const mongoose = require("mongoose");

const bookingSchema = new mongoose.Schema(
  {
    // Customer who placed the booking.
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
    },
    // Linked service for price/category reference.
    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      required: true,
    },
    // Assigned technician/provider.
    technician: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
    },
    // Snapshot fields let us keep historic data even if service changes later.
    serviceName: {
      type: String,
      required: true,
    },
    category: {
      type: String,
      required: true,
    },
    location: {
      type: String,
      required: true,
      trim: true,
    },
    address: {
      fullName: { type: String, default: "" },
      phone: { type: String, default: "" },
      addressLine1: { type: String, default: "" },
      addressLine2: { type: String, default: "" },
      landmark: { type: String, default: "" },
      city: { type: String, default: "" },
      state: { type: String, default: "" },
      pincode: { type: String, default: "" },
      googleMapsLink: { type: String, default: "" },
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
    },
    date: {
      type: String,
      required: true,
    },
    time: {
      type: String,
      required: false,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentMethod: {
      type: String,
      enum: ["upi", "card", "netbanking", "wallet", "emi", "paylater", "cash"],
      default: "upi",
    },
    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "failed"],
      default: "pending",
    },
    paymentVerifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      default: null,
    },
    paymentVerifiedAt: {
      type: Date,
      default: null,
    },
    paymentVerificationMethod: {
      type: String,
      enum: ["none", "cash_collected", "staff_verified", "razorpay"],
      default: "none",
    },
    razorpayOrderId: { type: String, trim: true, default: "" },
    razorpayPaymentId: { type: String, trim: true, default: "" },
    razorpayMethod: { type: String, trim: true, default: "" },
    paymentNote: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    paymentReference: {
      type: String,
      trim: true,
      maxlength: 40,
      default: "",
    },
    charges: {
      type: [
        {
          chargeId: { type: String, required: true, trim: true },
          type: {
            type: String,
            enum: ["base_service", "extra_service", "part", "custom", "discount", "adjustment"],
            required: true,
          },
          name: { type: String, required: true, trim: true, maxlength: 140 },
          serviceId: { type: mongoose.Schema.Types.ObjectId, ref: "Service", default: null },
          productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", default: null },
          snapshotPricePaise: { type: Number, default: 0 },
          amountPaise: { type: Number, required: true },
          reason: { type: String, trim: true, maxlength: 300, default: "" },
          photoUrl: { type: String, trim: true, maxlength: 500, default: "" },
          addedBy: {
            userId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
            role: { type: String, default: "system" },
            name: { type: String, default: "" },
          },
          status: {
            type: String,
            enum: ["applied", "pending_customer_approval", "declined", "removed"],
            default: "applied",
          },
          customerResponse: {
            at: { type: Date, default: null },
            decision: { type: String, enum: ["", "approved", "declined"], default: "" },
            note: { type: String, trim: true, maxlength: 300, default: "" },
          },
          createdAt: { type: Date, default: Date.now },
          updatedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    totals: {
      basePaise: { type: Number, default: 0 },
      extrasPaise: { type: Number, default: 0 },
      discountsPaise: { type: Number, default: 0 },
      payablePaise: { type: Number, default: 0 },
      paidPaise: { type: Number, default: 0 },
      pendingPaise: { type: Number, default: 0 },
      duePaise: { type: Number, default: 0 },
      overpaidPaise: { type: Number, default: 0 },
      refundedPaise: { type: Number, default: 0 },
    },
    paymentState: {
      type: String,
      enum: ["unpaid", "partially_paid", "paid", "on_hold", "overpaid", "refund_pending", "refunded"],
      default: "unpaid",
    },
    dueVersion: {
      type: Number,
      default: 1,
      min: 1,
    },
    finalAmountConfirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      default: null,
    },
    finalAmountConfirmedAt: {
      type: Date,
      default: null,
    },
    cancelReason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    refundReason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    status: {
      type: String,
      enum: ["pending", "assigned", "completed", "cancelled"],
      default: "pending",
    },
    technicianAction: {
      type: String,
      enum: ["none", "accepted", "rejected"],
      default: "none",
    },
    declineReason: {
      type: String,
      trim: true,
      maxlength: 240,
      default: "",
    },
    rating: {
      type: Number,
      min: 1,
      max: 5,
    },
    review: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    internalNotes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
  },
  { timestamps: true }
);

bookingSchema.index({ status: 1, createdAt: -1 });
bookingSchema.index({ status: 1, paymentStatus: 1, paymentVerifiedAt: 1, createdAt: -1 });
bookingSchema.index({ technician: 1, status: 1, createdAt: -1 });
bookingSchema.index({ user: 1, createdAt: -1 });
bookingSchema.index({ date: 1, status: 1 });
bookingSchema.index({ category: 1, createdAt: -1 });
bookingSchema.index({ paymentStatus: 1, createdAt: -1 });
bookingSchema.index({ createdAt: -1 });

module.exports = mongoose.model("Booking", bookingSchema);
