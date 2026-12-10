const authenticateJwt = require("./auth");
const requireRole = require("./requireRole");

const onlyAdmin = requireRole("admin");

module.exports = function adminMiddleware(req, res, next) {
  if (req.user) {
    return onlyAdmin(req, res, next);
  }
  authenticateJwt(req, res, (err) => {
    if (err) return next(err);
    return onlyAdmin(req, res, next);
  });
};
