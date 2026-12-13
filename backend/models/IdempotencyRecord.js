const mongoose = require("mongoose");

const idempotencyRecordSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
    },
    key: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    requestHash: {
      type: String,
      required: true,
    },
    statusCode: {
      type: Number,
      default: 201,
    },
    responseBody: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

idempotencyRecordSchema.index({ user: 1, key: 1 }, { unique: true });
idempotencyRecordSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("IdempotencyRecord", idempotencyRecordSchema);
