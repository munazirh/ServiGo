const express = require("express");
const { z } = require("zod");
const customerController = require("../controllers/customerController");
const auth = require("../middleware/auth");
const { authLimiter, resetLimiter, asyncHandler } = require("../middleware/resilience");
const { validate, indianPhoneSchema } = require("../middleware/validate");

const router = express.Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(80),
  email: z.string().trim().email("Valid email is required").max(120),
  phone: indianPhoneSchema,
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3, "Email or phone is required").max(120),
  password: z.string().min(1, "Password is required").max(128),
});

const resetSchema = z.object({
  phone: indianPhoneSchema,
  newPassword: z.string().min(6, "New password must be at least 6 characters").max(128),
});

router.post("/customer/register", authLimiter, validate({ body: registerSchema }), customerController.register);
router.post("/technician/register", customerController.registerTechnician);
router.post("/customer/login", authLimiter, validate({ body: loginSchema }), customerController.login);
router.post("/customer/reset-password", resetLimiter, validate({ body: resetSchema }), customerController.resetPassword);

router.get(
  "/customer/profile",
  auth,
  asyncHandler(async (req, res) => {
    res.json({
      message: "This is a protected profile route",
      userId: req.user.id,
      role: req.user.role,
    });
  })
);

module.exports = router;
