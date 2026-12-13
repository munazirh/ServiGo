const mongoose = require("mongoose");

const loginAttemptSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
    },
    count: {
      type: Number,
      default: 0,
    },
    nextAllowedAt: {
      type: Date,
      default: () => new Date(0),
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

loginAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("LoginAttempt", loginAttemptSchema);
