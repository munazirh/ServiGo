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
