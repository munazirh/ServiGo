const mongoose = require("mongoose");
const { maskAadhaar, normalizePhone } = require("../utils/sanitize");

const customerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    phone: {
      type: String,
      required: false,
      match: [
        /^(\+91\d{10}|\d{10})$/,
        "Phone must be 10 digits or +91 followed by 10 digits",
      ],
    },

    password: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      // Kept "user" for backward compatibility with existing DB records.
      enum: ["user", "customer", "technician", "support", "admin"],
      default: "customer",
    },
    // Additive verification & token revocation fields (existing records missing emailVerified are grandfathered)
    emailVerified: {
      type: Boolean,
    },
    emailVerifiedAt: {
      type: Date,
      default: null,
    },
    passwordChangedAt: {
      type: Date,
      default: null,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    // Admin can block abusive users/providers.
    isBlocked: {
      type: Boolean,
      default: false,
    },
    // Technician accounts require admin approval.
    isApproved: {
      type: Boolean,
      default: true,
    },
    // Technician profile metadata (optional for customer/admin).
    technicianProfile: {
      skills: [
        {
          type: String,
        },
      ],
      city: {
        type: String,
        default: "",
      },
      experienceYears: {
        type: Number,
        default: 0,
      },
      aadhaarNumber: {
        type: String,
        default: "",
        set: (v) => maskAadhaar(v),
      },
      panNumber: {
        type: String,
        default: "",
      },
      idProofUrl: {
        type: String,
        default: "",
      },
      idProofPublicId: {
        type: String,
        default: "",
      },
      skillCertificateUrl: {
        type: String,
        default: "",
      },
      skillCertificatePublicId: {
        type: String,
        default: "",
      },
      documentsVerified: {
        type: Boolean,
        default: false,
      },
      verificationNotes: {
        type: String,
        default: "",
      },
      availability: {
        type: Object,
        default: {
          monday: true,
          tuesday: true,
          wednesday: true,
          thursday: true,
          friday: true,
          saturday: false,
          sunday: false,
        },
      },
    },
  },
  { timestamps: true }
);

customerSchema.pre("validate", function () {
  if (this.phone !== undefined && this.phone !== null) {
    const normalized = normalizePhone(this.phone);
    this.phone = normalized || undefined;
  }
});

customerSchema.pre("findOneAndUpdate", function () {
  const update = this.getUpdate();
  if (!update || typeof update !== "object") return;
  if (typeof update.phone === "string") {
    update.phone = normalizePhone(update.phone) || undefined;
  }
  if (update.$set && typeof update.$set.phone === "string") {
    update.$set.phone = normalizePhone(update.$set.phone) || undefined;
  }
});

customerSchema.index({ phone: 1 }, { unique: true, sparse: true });
customerSchema.index({ role: 1, isApproved: 1, isBlocked: 1, createdAt: -1 });
customerSchema.index({ "technicianProfile.city": 1, role: 1 });
customerSchema.index({ createdAt: -1 });

module.exports = mongoose.model("Customer", customerSchema);
