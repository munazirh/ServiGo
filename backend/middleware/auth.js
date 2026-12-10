const jwt = require("jsonwebtoken");
const Customer = require("../models/customer");

async function authenticateJwt(req, res, next) {
  const authHeader = req.header("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      code: "NO_TOKEN",
      message: "Authentication required. Please sign in.",
      requestId: req.id,
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      success: false,
      code: "NO_TOKEN",
      message: "Authentication token missing.",
      requestId: req.id,
    });
  }

  try {
    const verified = jwt.verify(token, process.env.JWT_SECRET);
    const user = await Customer.findById(verified.id)
      .select("_id role isBlocked isApproved name email")
      .lean();

    if (!user) {
      return res.status(401).json({
        success: false,
        code: "USER_NOT_FOUND",
        message: "Account no longer exists. Please sign in again.",
        requestId: req.id,
      });
    }

    if (user.isBlocked) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_BLOCKED",
        message: "Your account is suspended or blocked. Contact support.",
        requestId: req.id,
      });
    }

    if (user.role === "technician" && !user.isApproved) {
      return res.status(403).json({
        success: false,
        code: "TECHNICIAN_UNAPPROVED",
        message: "Technician account pending admin approval.",
        requestId: req.id,
      });
    }

    req.user = {
      id: String(user._id),
      role: user.role,
      name: user.name,
      email: user.email,
    };
    next();
  } catch (err) {
    if (err && (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError" || err.name === "NotBeforeError")) {
      return res.status(401).json({
        success: false,
        code: "INVALID_TOKEN",
        message: "Invalid or expired session token. Please sign in again.",
        requestId: req.id,
      });
    }
    return next(err);
  }
}

module.exports = authenticateJwt;
