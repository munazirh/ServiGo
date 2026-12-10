const Customer = require("../models/customer");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { AppError, asyncHandler } = require("../middleware/resilience");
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

// ================= REGISTER =================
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

  const existingUser = await Customer.findOne({
    $or: [{ email }, { phone }, { phone: toLegacy10Digit(phone) }],
  }).lean();

  if (existingUser) {
    throw new AppError(409, "USER_EXISTS", "User already exists");
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const newUser = await Customer.create({
    name,
    email,
    phone,
    password: hashedPassword,
    role: "customer",
    isApproved: true,
    isBlocked: false,
  });

  const token = jwt.sign(
    { id: newUser._id, role: newUser.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );

  res.status(201).json({
    message: "Account created successfully",
    token,
    user: {
      _id: newUser._id,
      name: newUser.name,
      email: newUser.email,
      phone: newUser.phone,
      role: newUser.role,
    },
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

  const normalizedIdentifier = identifier.includes("@")
    ? identifier.toLowerCase()
    : normalizePhone(identifier);

  const lock = checkLoginAllowed(normalizedIdentifier);
  if (!lock.allowed) {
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
    recordFailedLogin(normalizedIdentifier);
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

  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    recordFailedLogin(normalizedIdentifier);
    throw new AppError(
      400,
      "INVALID_CREDENTIALS",
      "Incorrect email, mobile number, or password."
    );
  }

  clearLoginFailures(normalizedIdentifier);

  const token = jwt.sign(
    { id: user._id, role: user.role },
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

// ================= RESET PASSWORD =================
exports.resetPassword = asyncHandler(async (req, res) => {
  const newPassword = String(req.body.newPassword || "");
  const phone = normalizePhone(req.body.phone);

  if (!isValidIndianPhone(phone)) {
    throw new AppError(
      400,
      "INVALID_PHONE",
      "Phone must be 10 digits or +91 followed by 10 digits"
    );
  }

  const user = await Customer.findOne({
    $or: [{ phone }, { phone: toLegacy10Digit(phone) }],
  });

  if (!user) {
    throw new AppError(404, "USER_NOT_FOUND", "User not found");
  }

  // Prevent unauthenticated privilege account takeover on privileged roles
  if (["admin", "support", "technician"].includes(user.role)) {
    throw new AppError(
      403,
      "PRIVILEGED_RESET_FORBIDDEN",
      "Password reset for staff and technician accounts requires administrator verification."
    );
  }

  user.password = await bcrypt.hash(newPassword, 10);
  await user.save();

  res.json({ message: "Password updated successfully" });
});
