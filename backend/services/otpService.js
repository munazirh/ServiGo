const crypto = require("node:crypto");
const OtpToken = require("../models/OtpToken");
const LoginAttempt = require("../models/LoginAttempt");
const Customer = require("../models/Customer");
const { AppError } = require("../middleware/resilience");
const { hashIp } = require("../utils/loginGuard");
const { isEmailProviderConfigured, sendOtpEmail } = require("./mailer");

const OTP_TTL_SECONDS = 600; // 10 minutes
const OTP_COOLDOWN_SECONDS = 60;
const MAX_EMAIL_SENDS_PER_HOUR = 5;
const MAX_IP_SENDS_PER_HOUR = 20;
const MAX_VERIFY_ATTEMPTS = 5;
const RESET_TOKEN_TTL_SECONDS = 600; // 10 minutes

const COMMON_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "password",
  "password1",
  "password123",
  "qwerty123",
  "abc12345",
  "servigo123",
  "admin123",
  "welcome1",
  "welcome123",
  "letmein1",
  "iloveyou",
  "11111111",
  "00000000",
]);

function getOtpSecret() {
  const configured = String(process.env.OTP_SECRET || "").trim();
  if (configured.length >= 32) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new AppError(500, "SERVER_CONFIG_ERROR", "OTP_SECRET is not configured properly.");
  }
  const jwtFallback = String(process.env.JWT_SECRET || "local_dev_only_otp_secret_32_characters_minimum");
  return crypto.createHash("sha256").update(`dev-otp:${jwtFallback}`).digest("hex");
}

function getAllowedResetRoles() {
  const raw = String(process.env.OTP_RESET_ALLOWED_ROLES || "customer,technician");
  const roles = new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  // Support legacy "user" role seamlessly when "customer" is allowed
  if (roles.has("customer")) roles.add("user");
  // Hard defense-in-depth: admin and support never allow unauthenticated public OTP reset
  roles.delete("admin");
  roles.delete("support");
  return roles;
}

function generateSixDigitCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

function hashOtpCode(email, purpose, code) {
  return crypto
    .createHmac("sha256", getOtpSecret())
    .update(`${email.toLowerCase()}|${purpose}|${String(code).trim()}`)
    .digest("hex");
}

function hashResetToken(email, token) {
  return crypto
    .createHmac("sha256", getOtpSecret())
    .update(`reset|${email.toLowerCase()}|${String(token).trim()}`)
    .digest("hex");
}

function timingSafeHexEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

async function checkAndIncrementOtpSendLimits({ email, purpose, ip }) {
  const now = Date.now();
  const ipH = hashIp(ip);
  const ipKey = `otp-send-ip:${ipH}`;
  const emailKey = `otp-send-email:${email.toLowerCase()}|${purpose}`;
  const hourEnd = new Date(now + 60 * 60 * 1000);

  const [ipDoc, emailDoc] = await Promise.all([
    LoginAttempt.findOne({ key: ipKey }).lean(),
    LoginAttempt.findOne({ key: emailKey }).lean(),
  ]);

  if (ipDoc && ipDoc.nextAllowedAt && new Date(ipDoc.nextAllowedAt).getTime() > now) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((new Date(ipDoc.nextAllowedAt).getTime() - now) / 1000)
    );
    return { ok: false, retryAfterSec, code: "OTP_IP_RATE_LIMITED" };
  }

  if (ipDoc && ipDoc.count >= MAX_IP_SENDS_PER_HOUR && new Date(ipDoc.expiresAt).getTime() > now) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((new Date(ipDoc.expiresAt).getTime() - now) / 1000)
    );
    return { ok: false, retryAfterSec, code: "OTP_IP_RATE_LIMITED" };
  }

  if (emailDoc) {
    const lastSentMs = emailDoc.updatedAt ? new Date(emailDoc.updatedAt).getTime() : 0;
    const elapsedSec = Math.floor((now - lastSentMs) / 1000);
    if (lastSentMs > 0 && elapsedSec < OTP_COOLDOWN_SECONDS) {
      return {
        ok: false,
        retryAfterSec: Math.max(1, OTP_COOLDOWN_SECONDS - elapsedSec),
        code: "OTP_COOLDOWN",
      };
    }
    if (
      emailDoc.count >= MAX_EMAIL_SENDS_PER_HOUR &&
      new Date(emailDoc.expiresAt).getTime() > now
    ) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((new Date(emailDoc.expiresAt).getTime() - now) / 1000)
      );
      return { ok: false, retryAfterSec, code: "OTP_HOURLY_LIMIT" };
    }
  }

  const nextIpCount =
    ipDoc && new Date(ipDoc.expiresAt).getTime() > now ? ipDoc.count + 1 : 1;
  const nextIpExp =
    ipDoc && new Date(ipDoc.expiresAt).getTime() > now ? ipDoc.expiresAt : hourEnd;

  const nextEmailCount =
    emailDoc && new Date(emailDoc.expiresAt).getTime() > now ? emailDoc.count + 1 : 1;
  const nextEmailExp =
    emailDoc && new Date(emailDoc.expiresAt).getTime() > now ? emailDoc.expiresAt : hourEnd;

  await Promise.all([
    LoginAttempt.findOneAndUpdate(
      { key: ipKey },
      { $set: { count: nextIpCount, expiresAt: nextIpExp, nextAllowedAt: new Date(0) } },
      { upsert: true }
    ),
    LoginAttempt.findOneAndUpdate(
      { key: emailKey },
      {
        $set: {
          count: nextEmailCount,
          expiresAt: nextEmailExp,
          nextAllowedAt: new Date(now + OTP_COOLDOWN_SECONDS * 1000),
          updatedAt: new Date(now),
        },
      },
      { upsert: true }
    ),
  ]);

  return { ok: true };
}

async function issueAndSendOtp({ email, purpose, ip, targetUser = null }) {
  const cleanEmail = String(email || "").trim().toLowerCase();

  if (process.env.NODE_ENV === "production" && !isEmailProviderConfigured()) {
    throw new AppError(
      503,
      "EMAIL_NOT_CONFIGURED",
      "Email verification is currently unavailable. Please contact support."
    );
  }

  const limitCheck = await checkAndIncrementOtpSendLimits({
    email: cleanEmail,
    purpose,
    ip,
  });

  if (!limitCheck.ok) {
    const err = new AppError(
      429,
      limitCheck.code,
      `Please wait ${limitCheck.retryAfterSec}s before requesting another code.`,
      { retryAfterSec: limitCheck.retryAfterSec }
    );
    err.retryAfterSec = limitCheck.retryAfterSec;
    throw err;
  }

  const user =
    targetUser ||
    (await Customer.findOne({ email: cleanEmail })
      .select("_id name role email isBlocked emailVerified")
      .lean());

  const allowedResetRoles = getAllowedResetRoles();
  const isEligible =
    Boolean(user && !user.isBlocked) &&
    (purpose === "signup_verify"
      ? user.emailVerified === false
      : allowedResetRoles.has(String(user.role || "").toLowerCase()));

  // Perform equivalent crypto work even for ineligible/unknown emails to minimize timing side channels
  const code = generateSixDigitCode();
  const candidateHash = hashOtpCode(cleanEmail, purpose, code);

  if (!isEligible) {
    return {
      sent: false,
      cooldownSeconds: OTP_COOLDOWN_SECONDS,
      expiresInSeconds: OTP_TTL_SECONDS,
    };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + OTP_TTL_SECONDS * 1000);
  const ipH = hashIp(ip);

  const tokenDoc = await OtpToken.findOneAndUpdate(
    { email: cleanEmail, purpose },
    {
      $set: {
        codeHash: candidateHash,
        expiresAt,
        attempts: 0,
        maxAttempts: MAX_VERIFY_ATTEMPTS,
        consumedAt: null,
        lastSentAt: now,
        ipHash: ipH,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        resetTokenConsumedAt: null,
      },
      $inc: { resendCount: 1 },
    },
    { upsert: true, returnDocument: "after" }
  );

  try {
    await sendOtpEmail({
      to: cleanEmail,
      name: user.name,
      code,
      purpose,
    });
  } catch (err) {
    // Void the just-created OTP token if email delivery failed
    await OtpToken.deleteOne({ _id: tokenDoc._id }).catch(() => {});
    throw err;
  }

  return {
    sent: true,
    cooldownSeconds: OTP_COOLDOWN_SECONDS,
    expiresInSeconds: OTP_TTL_SECONDS,
  };
}

function validateStrongPassword(password, user = {}) {
  const pwd = String(password || "");
  if (pwd.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (pwd.length > 128) {
    return "Password must be 128 characters or fewer.";
  }
  const lower = pwd.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) {
    return "This password is too common. Please choose a stronger password.";
  }
  const email = String(user.email || "").toLowerCase();
  const localPart = email.split("@")[0] || "";
  if (email && (lower === email || (localPart.length >= 4 && lower === localPart))) {
    return "Password cannot match your email address.";
  }
  const phoneDigits = String(user.phone || "").replace(/\D/g, "").slice(-10);
  if (phoneDigits && pwd.replace(/\D/g, "") === phoneDigits) {
    return "Password cannot match your mobile number.";
  }
  return null;
}

module.exports = {
  OTP_TTL_SECONDS,
  OTP_COOLDOWN_SECONDS,
  MAX_VERIFY_ATTEMPTS,
  RESET_TOKEN_TTL_SECONDS,
  getAllowedResetRoles,
  hashOtpCode,
  hashResetToken,
  timingSafeHexEqual,
  issueAndSendOtp,
  validateStrongPassword,
};
