const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema({
  recipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Customer",
    required: true
  },
  title: {
    type: String,
    required: true
  },
  message: {
    type: String,
    required: true
  },
  type: {
    type: String,
    default: "info"
  },
  isRead: {
    type: Boolean,
    default: false
  },
  entity: {
    kind: {
      type: String,
      enum: ["booking", "ticket", "technician", "user", "system"],
      default: "system"
    },
    id: {
      type: String,
      default: ""
    }
  },
  deepLink: {
    type: String,
    default: ""
  },
  readAt: {
    type: Date,
    default: null
  },
  meta: {
    type: Object,
    default: {}
  }
}, { timestamps: true });

notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", notificationSchema);
