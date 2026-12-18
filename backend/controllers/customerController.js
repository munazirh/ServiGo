const Customer = require("../models/Customer");
const OtpToken = require("../models/OtpToken");
const jwt = require("jsonwebtoken");
const { AppError, asyncHandler } = require("../middleware/resilience");
const {
  BCRYPT_COST,
  DUMMY_BCRYPT_HASH,
  hashPassword,
  comparePassword,
  getHashRounds,
} = require("../utils/passwordHash");
const {
  normalizePhone,
  toLegacy10Digit,
  isValidIndianPhone,
  sanitizeUser,
} = require("../utils/sanitize");
const {
  checkLoginAllowed,
  recordFailedLogin,
  clearLoginFailures,
} = require("../utils/loginGuard");
const {
  getAllowedResetRoles,
  hashResetToken,
  issueAndSendOtp,
  timingSafeHexEqual,
  validateStrongPassword,
} = require("../services/otpService");
const { sendSecurityNoticeEmail } = require("../services/mailer");
const { forceLogoutUser } = require("../services/notify");
const { recordAudit } = require("../utils/audit");

const GENERIC_REGISTER_CONFLICT_MSG =
  "Unable to create account with these details. Please sign in or reset your password.";

// ================= REGISTER (Email Verification Required for New Signups) =================
exports.register = asyncHandler(async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const phone = normalizePhone(req.body.phone);

  if (!isValidIndianPhone(phone)) {
    throw new AppError(
      400,
      "INVALID_PHONE",
      "Phone must be 10 digits or +91 followed by 10 digits"
    );
  }

  const policyErr = validateStrongPassword(password, { email, phone });
  if (policyErr) {
    throw new AppError(400, "WEAK_PASSWORD", policyErr);
  }

  const [existingUser, hashedPassword] = await Promise.all([
    Customer.findOne({
      $or: [{ email }, { phone }, { phone: toLegacy10Digit(phone) }],
    })
      .select("_id")
      .lean(),
    hashPassword(password, BCRYPT_COST),
  ]);

  if (existingUser) {
    throw new AppError(409, "USER_EXISTS", GENERIC_REGISTER_CONFLICT_MSG);
  }

  let newUser;
  try {
    newUser = await Customer.create({
      name,
      email,
      phone,
      password: hashedPassword,
      role: "customer",
      isApproved: true,
      isBlocked: false,
      emailVerified: false,
    });
  } catch (err) {
    if (err && err.code === 11000) {
      throw new AppError(409, "USER_EXISTS", GENERIC_REGISTER_CONFLICT_MSG);
    }
    throw err;
  }

  let otpResult;
  try {
    otpResult = await issueAndSendOtp({
      email,
      purpose: "signup_verify",
      ip: req.ip || "unknown",
      targetUser: newUser,
    });
  } catch (err) {
    // Clean up unverified signup so the user is not stuck with USER_EXISTS if mail delivery failed
    await Customer.deleteOne({ _id: newUser._id }).catch(() => {});
    throw err;
  }

  res.status(201).json({
    message: "Account created. Enter the 6-digit code sent to your email to verify.",
    requiresEmailVerification: true,
    email: newUser.email,
    cooldownSeconds: otpResult.cooldownSeconds,
    expiresInSeconds: otpResult.expiresInSeconds,
  });
});

// ================= TECHNICIAN REGISTER (DISABLED PUBLIC SIGNUP) =================
exports.registerTechnician = asyncHandler(async (_req, res) => {
  res.status(403).json({
    success: false,
    code: "TECHNICIAN_SIGNUP_DISABLED",
    message:
      "Technician accounts are created only by ServiGo Admin after document verification.",
  });
});

// ================= LOGIN =================
exports.login = asyncHandler(async (req, res) => {
  const identifier = String(req.body.identifier || "").trim();
  const password = String(req.body.password || "");
  const clientIp = req.ip || "unknown";

  const normalizedIdentifier = identifier.includes("@")
    ? identifier.toLowerCase()
    : normalizePhone(identifier);

  const lock = await checkLoginAllowed(normalizedIdentifier, clientIp);
  if (!lock.allowed) {
    res.setHeader("Retry-After", String(lock.retryAfterSec));
    throw new AppError(
      429,
      "ACCOUNT_LOCKED",
      `Too many failed login attempts. Try again in ${lock.retryAfterSec} seconds.`
    );
  }

  const user = await Customer.findOne({
    $or: [
      { email: normalizedIdentifier },
      { phone: normalizedIdentifier },
      { phone: toLegacy10Digit(normalizedIdentifier) },
    ],
  });

  if (!user) {
    await comparePassword(password, DUMMY_BCRYPT_HASH);
    await recordFailedLogin(normalizedIdentifier, clientIp);
    throw new AppError(
      400,
      "INVALID_CREDENTIALS",
      "Incorrect email, mobile number, or password."
    );
  }

  const isMatch = await comparePassword(password, user.password);
  if (!isMatch) {
    await recordFailedLogin(normalizedIdentifier, clientIp);
    throw new AppError(
      400,
      "INVALID_CREDENTIALS",
      "Incorrect email, mobile number, or password."
    );
  }

  if (user.isBlocked) {
    throw new AppError(403, "ACCOUNT_BLOCKED", "Your account is blocked. Contact support.");
  }

  if (user.role === "technician" && !user.isApproved) {
    throw new AppError(403, "TECHNICIAN_UNAPPROVED", "Technician account pending admin approval");
  }

  if (user.emailVerified === false) {
    throw new AppError(
      403,
      "EMAIL_NOT_VERIFIED",
      "Please verify your email address before signing in. You can request a verification code.",
      { email: user.email, requiresEmailVerification: true }
    );
  }

  await clearLoginFailures(normalizedIdentifier, clientIp);

  // Transparently upgrade legacy cost < 12 hashes to cost-12 on verified login
  try {
    if (getHashRounds(user.password) < BCRYPT_COST) {
      const upgradedHash = await hashPassword(password, BCRYPT_COST);
      await Customer.updateOne({ _id: user._id }, { $set: { password: upgradedHash } });
    }
  } catch {
    // non-fatal
  }

  const token = jwt.sign(
    { id: user._id, role: user.role, tv: user.tokenVersion || 0 },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );

  res.json({
    message: "Signed in successfully",
    token,
    user: sanitizeUser({
      _id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
    }),
  });
});

// ================= RESET PASSWORD (Email OTP Reset Token Required) =================
exports.resetPassword = asyncHandler(async (req, res) => {
  if (req.body && req.body.phone !== undefined && !req.body.resetToken) {
    throw new AppError(
      410,
      "RESET_CONTRACT_DEPRECATED",
      "Phone-based password reset is retired. Please verify your email using the OTP flow."
    );
  }

  const email = String(req.body.email || "").trim().toLowerCase();
  const resetToken = String(req.body.resetToken || "").trim();
  const newPassword = String(req.body.newPassword || "");

  if (!email || !resetToken || !newPassword) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Email, resetToken, and newPassword are required."
    );
  }

  const user = await Customer.findOne({ email });
  if (!user) {
    throw new AppError(400, "INVALID_RESET_TOKEN", "Invalid or expired reset session.");
  }

  const allowedRoles = getAllowedResetRoles();
  if (!allowedRoles.has(String(user.role || "").toLowerCase())) {
    throw new AppError(
      403,
      "PRIVILEGED_RESET_FORBIDDEN",
      "Password reset for staff accounts requires administrator assistance."
    );
  }

  const policyErr = validateStrongPassword(newPassword, user);
  if (policyErr) {
    throw new AppError(400, "WEAK_PASSWORD", policyErr);
  }

  const expectedHash = hashResetToken(email, resetToken);
  const now = new Date();
  const tokenDoc = await OtpToken.findOne({
    email,
    purpose: "password_reset",
    resetTokenConsumedAt: null,
    resetTokenExpiresAt: { $gt: now },
  }).lean();

  if (!tokenDoc || !timingSafeHexEqual(tokenDoc.resetTokenHash, expectedHash)) {
    throw new AppError(400, "INVALID_RESET_TOKEN", "Invalid or expired reset session.");
  }

  // Enforce atomic single use of resetToken
  const consumed = await OtpToken.findOneAndUpdate(
    {
      _id: tokenDoc._id,
      resetTokenConsumedAt: null,
      resetTokenExpiresAt: { $gt: now },
    },
    { $set: { resetTokenConsumedAt: now } },
    { returnDocument: "after" }
  );

  if (!consumed) {
    throw new AppError(400, "INVALID_RESET_TOKEN", "Reset token has already been used.");
  }

  const hashedPassword = await hashPassword(newPassword, BCRYPT_COST);
  await Customer.updateOne(
    { _id: user._id },
    {
      $set: { password: hashedPassword, passwordChangedAt: now },
      $inc: { tokenVersion: 1 },
    }
  );

  await OtpToken.deleteMany({ email });

  forceLogoutUser(user._id, "Your password was reset. Please sign in again.");

  await recordAudit({
    req: {
      id: req.id,
      user: { id: String(user._id), role: user.role, name: user.name },
    },
    action: "auth.password_reset",
    entity: "user",
    entityId: user._id,
    after: { passwordChangedAt: now.toISOString() },
  });

  void sendSecurityNoticeEmail({
    to: user.email,
    name: user.name,
    kind: "password_changed",
  });

  res.json({
    message: "Password updated successfully. Please sign in with your new password.",
  });
});

exports.updateMe = asyncHandler(async (req, res) => {
  const user = await Customer.findById(req.user.id).select("-password");
  if (!user) {
    throw new AppError(401, "USER_NOT_FOUND", "Account no longer exists.");
  }

  const updates = {};
  if (typeof req.body.name === "string" && req.body.name.trim()) {
    updates.name = req.body.name.trim();
  }
  if (typeof req.body.email === "string" && req.body.email.trim()) {
    const nextEmail = req.body.email.trim().toLowerCase();
    if (nextEmail !== String(user.email || "").toLowerCase()) {
      const taken = await Customer.findOne({ _id: { $ne: user._id }, email: nextEmail })
        .select("_id")
        .lean();
      if (taken) {
        throw new AppError(409, "EMAIL_IN_USE", "This email is already linked to another account.");
      }
      updates.email = nextEmail;
    }
  }
  if (typeof req.body.phone === "string" && req.body.phone.trim()) {
    const nextPhone = normalizePhone(req.body.phone);
    if (!isValidIndianPhone(nextPhone)) {
      throw new AppError(
        400,
        "INVALID_PHONE",
        "Phone must be 10 digits or +91 followed by 10 digits"
      );
    }
    if (nextPhone !== user.phone) {
      const takenPhone = await Customer.findOne({
        _id: { $ne: user._id },
        $or: [{ phone: nextPhone }, { phone: toLegacy10Digit(nextPhone) }],
      })
        .select("_id")
        .lean();
      if (takenPhone) {
        throw new AppError(409, "PHONE_IN_USE", "This phone number is already linked to another account.");
      }
      updates.phone = nextPhone;
    }
  }

  const before = { name: user.name, email: user.email, phone: user.phone };
  Object.assign(user, updates);
  await user.save();

  await recordAudit({
    req,
    action: "customer.profile_updated",
    entity: "user",
    entityId: user._id,
    before,
    after: { name: user.name, email: user.email, phone: user.phone },
  });

  const normalizedRole =
    user.role === "technician" || user.role === "support" || user.role === "admin"
      ? user.role
      : "customer";

  res.json({
    user: sanitizeUser(user.toObject()),
    role: normalizedRole,
  });
});
