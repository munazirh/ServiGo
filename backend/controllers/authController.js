const jwt = require("jsonwebtoken");
const User = require("../models/customer");
const { AppError, asyncHandler } = require("../middleware/resilience");
const { sanitizeUser } = require("../utils/sanitize");
const {
  BCRYPT_COST,
  DUMMY_BCRYPT_HASH,
  hashPassword,
  comparePassword,
  getHashRounds,
} = require("../utils/passwordHash");
const {
  checkLoginAllowed,
  recordFailedLogin,
  clearLoginFailures,
} = require("../utils/loginGuard");

exports.loginUser = asyncHandler(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const clientIp = req.ip || "unknown";

  const lock = await checkLoginAllowed(email, clientIp);
  if (!lock.allowed) {
    res.setHeader("Retry-After", String(lock.retryAfterSec));
    throw new AppError(
      429,
      "ACCOUNT_LOCKED",
      `Too many failed attempts from this network. Try again in ${lock.retryAfterSec} seconds.`
    );
  }

  const user = await User.findOne({ email });
  if (!user) {
    await comparePassword(password, DUMMY_BCRYPT_HASH);
    await recordFailedLogin(email, clientIp);
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid credentials.");
  }

  const isMatch = await comparePassword(password, user.password);
  if (!isMatch) {
    await recordFailedLogin(email, clientIp);
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid credentials.");
  }

  if (user.isBlocked) {
    throw new AppError(403, "ACCOUNT_BLOCKED", "Your account is blocked. Contact support.");
  }

  if (user.role === "technician" && !user.isApproved) {
    throw new AppError(403, "TECHNICIAN_UNAPPROVED", "Technician account pending admin approval.");
  }

  if (user.emailVerified === false) {
    throw new AppError(
      403,
      "EMAIL_NOT_VERIFIED",
      "Please verify your email address before signing in. You can request a verification code.",
      { email: user.email, requiresEmailVerification: true }
    );
  }

  await clearLoginFailures(email, clientIp);

  // Transparently upgrade legacy bcrypt cost < 12 hashes on verified login
  try {
    if (getHashRounds(user.password) < BCRYPT_COST) {
      const upgradedHash = await hashPassword(password, BCRYPT_COST);
      await User.updateOne({ _id: user._id }, { $set: { password: upgradedHash } });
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
    message: "Login successful",
    token,
    user: sanitizeUser(user),
  });
});
