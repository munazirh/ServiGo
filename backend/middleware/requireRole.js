function requireRole(...allowedRoles) {
  const allowed = new Set(allowedRoles);
  return function roleGuard(req, res, next) {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        code: "UNAUTHORIZED",
        message: "Authentication required.",
        requestId: req.id,
      });
    }
    if (!allowed.has(req.user.role)) {
      return res.status(403).json({
        success: false,
        code: "FORBIDDEN",
        message: `Access denied. Requires role: ${allowedRoles.join(" or ")}.`,
        requestId: req.id,
      });
    }
    next();
  };
}

module.exports = requireRole;
