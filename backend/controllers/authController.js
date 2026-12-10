const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/customer");
const { AppError, asyncHandler } = require("../middleware/resilience");
const { sanitizeUser } = require("../utils/sanitize");
const {
  checkLoginAllowed,
  recordFailedLogin,
  clearLoginFailures,
} = require("../utils/loginGuard");

exports.loginUser = asyncHandler(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");

  const lock = checkLoginAllowed(email);
  if (!lock.allowed) {
    throw new AppError(
      429,
      "ACCOUNT_LOCKED",
      `Too many failed attempts. Try again in ${lock.retryAfterSec} seconds.`
    );
  }

  const user = await User.findOne({ email });
  if (!user) {
    recordFailedLogin(email);
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid credentials.");
  }

  if (user.isBlocked) {
    throw new AppError(403, "ACCOUNT_BLOCKED", "Your account is blocked. Contact support.");
  }

  if (user.role === "technician" && !user.isApproved) {
    throw new AppError(403, "TECHNICIAN_UNAPPROVED", "Technician account pending admin approval.");
  }

  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    recordFailedLogin(email);
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid credentials.");
  }

  clearLoginFailures(email);

  const token = jwt.sign(
    { id: user._id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );

  res.json({
    message: "Login successful",
    token,
    user: sanitizeUser(user),
  });
});
