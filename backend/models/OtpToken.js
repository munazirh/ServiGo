const mongoose = require("mongoose");

const otpTokenSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    purpose: {
      type: String,
      required: true,
      enum: ["signup_verify", "password_reset"],
    },
    codeHash: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
    resendCount: {
      type: Number,
      default: 1,
    },
    resendWindowStart: {
      type: Date,
      default: () => new Date(),
    },
    lastSentAt: {
      type: Date,
      default: () => new Date(),
    },
    ipHash: {
      type: String,
      default: "",
    },
    resetTokenHash: {
      type: String,
      default: null,
    },
    resetTokenExpiresAt: {
      type: Date,
      default: null,
    },
    resetTokenConsumedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

otpTokenSchema.index({ email: 1, purpose: 1 }, { unique: true });
otpTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
otpTokenSchema.index({ ipHash: 1, lastSentAt: -1 });

module.exports = mongoose.model("OtpToken", otpTokenSchema);
