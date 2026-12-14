const crypto = require("node:crypto");
const express = require("express");
const jwt = require("jsonwebtoken");
const { z } = require("zod");
const authController = require("../controllers/authController");
const Customer = require("../models/Customer");
const OtpToken = require("../models/OtpToken");
const {
  authLimiter,
  otpVerifyIpLimiter,
  asyncHandler,
  AppError,
} = require("../middleware/resilience");
const { validate } = require("../middleware/validate");
const { sanitizeUser } = require("../utils/sanitize");
const {
  RESET_TOKEN_TTL_SECONDS,
  getAllowedResetRoles,
  hashOtpCode,
  hashResetToken,
  issueAndSendOtp,
  timingSafeHexEqual,
} = require("../services/otpService");
const { sendSecurityNoticeEmail } = require("../services/mailer");

const router = express.Router();

const legacyLoginSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(1, "Password is required").max(200),
});

const otpRequestSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(120),
  purpose: z.enum(["signup_verify", "password_reset"]),
});

const otpVerifySchema = z.object({
  email: z.string().trim().email("Valid email is required").max(120),
  purpose: z.enum(["signup_verify", "password_reset"]),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Please enter the 6-digit verification code"),
});

router.post(
  "/login",
  authLimiter,
  validate({ body: legacyLoginSchema }),
  authController.loginUser
);

router.post(
  "/otp/request",
  validate({ body: otpRequestSchema }),
  asyncHandler(async (req, res) => {
    const email = req.body.email.toLowerCase();
    const purpose = req.body.purpose;

    const result = await issueAndSendOtp({
      email,
      purpose,
      ip: req.ip || "unknown",
    });

    res.json({
      success: true,
      message: "If this email can receive a code, we sent one.",
      cooldownSeconds: result.cooldownSeconds,
      expiresInSeconds: result.expiresInSeconds,
    });
  })
);

router.post(
  "/otp/verify",
  otpVerifyIpLimiter,
  validate({ body: otpVerifySchema }),
  asyncHandler(async (req, res) => {
    const email = req.body.email.toLowerCase();
    const { purpose, code } = req.body;
    const now = new Date();

    const tokenDoc = await OtpToken.findOne({ email, purpose });
    if (
      !tokenDoc ||
      tokenDoc.consumedAt ||
      tokenDoc.expiresAt <= now ||
      tokenDoc.attempts >= tokenDoc.maxAttempts
    ) {
      throw new AppError(400, "INVALID_OTP", "Invalid or expired code.");
    }

    const candidateHash = hashOtpCode(email, purpose, code);
    if (!timingSafeHexEqual(tokenDoc.codeHash, candidateHash)) {
      const nextAttempts = (tokenDoc.attempts || 0) + 1;
      const shouldKill = nextAttempts >= tokenDoc.maxAttempts;
      await OtpToken.updateOne(
        { _id: tokenDoc._id, consumedAt: null },
        {
          $inc: { attempts: 1 },
          ...(shouldKill ? { $set: { consumedAt: now } } : {}),
        }
      );
      throw new AppError(400, "INVALID_OTP", "Invalid or expired code.");
    }

    if (purpose === "signup_verify") {
      const consumed = await OtpToken.findOneAndUpdate(
        {
          _id: tokenDoc._id,
          consumedAt: null,
          expiresAt: { $gt: now },
          attempts: { $lt: tokenDoc.maxAttempts },
        },
        { $set: { consumedAt: now } },
        { returnDocument: "after" }
      );
      if (!consumed) {
        throw new AppError(400, "INVALID_OTP", "Invalid or expired code.");
      }

      const user = await Customer.findOneAndUpdate(
        { email, isBlocked: { $ne: true } },
        { $set: { emailVerified: true, emailVerifiedAt: now } },
        { returnDocument: "after" }
      );

      if (!user) {
        throw new AppError(400, "INVALID_OTP", "Invalid or expired code.");
      }

      void sendSecurityNoticeEmail({
        to: user.email,
        name: user.name,
        kind: "email_verified",
      });

      const token = jwt.sign(
        { id: user._id, role: user.role, tv: user.tokenVersion || 0 },
        process.env.JWT_SECRET,
        { expiresIn: "7d" }
      );

      return res.json({
        message: "Email verified successfully",
        token,
        user: sanitizeUser({
          _id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          emailVerified: true,
        }),
      });
    }

    // password_reset
    const user = await Customer.findOne({ email })
      .select("_id role isBlocked")
      .lean();
    const allowedRoles = getAllowedResetRoles();
    if (!user || user.isBlocked || !allowedRoles.has(String(user.role || "").toLowerCase())) {
      throw new AppError(400, "INVALID_OTP", "Invalid or expired code.");
    }

    const rawResetToken = crypto.randomBytes(32).toString("hex");
    const rHash = hashResetToken(email, rawResetToken);
    const resetExp = new Date(now.getTime() + RESET_TOKEN_TTL_SECONDS * 1000);

    const consumed = await OtpToken.findOneAndUpdate(
      {
        _id: tokenDoc._id,
        consumedAt: null,
        expiresAt: { $gt: now },
        attempts: { $lt: tokenDoc.maxAttempts },
      },
      {
        $set: {
          consumedAt: now,
          resetTokenHash: rHash,
          resetTokenExpiresAt: resetExp,
          resetTokenConsumedAt: null,
        },
      },
      { returnDocument: "after" }
    );

    if (!consumed) {
      throw new AppError(400, "INVALID_OTP", "Invalid or expired code.");
    }

    return res.json({
      verified: true,
      resetToken: rawResetToken,
      expiresInSeconds: RESET_TOKEN_TTL_SECONDS,
    });
  })
);

module.exports = router;
