const express = require("express");
const { z } = require("zod");
const customerController = require("../controllers/customerController");
const Customer = require("../models/Customer");
const auth = require("../middleware/auth");
const { authLimiter, resetLimiter, asyncHandler, AppError } = require("../middleware/resilience");
const { validate, indianPhoneSchema } = require("../middleware/validate");
const { sanitizeUser } = require("../utils/sanitize");

const router = express.Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(80),
  email: z.string().trim().email("Valid email is required").max(120),
  phone: indianPhoneSchema,
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3, "Email or phone is required").max(120),
  password: z.string().min(1, "Password is required").max(128),
});

// Accepts either new reset contract OR legacy phone payload so controller can return 410 RESET_CONTRACT_DEPRECATED
const resetSchema = z.object({
  email: z.string().trim().email().max(120).optional(),
  resetToken: z.string().trim().min(16).max(200).optional(),
  phone: z.string().trim().max(30).optional(),
  newPassword: z.string().min(1).max(128),
});

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(80).optional(),
    email: z.string().trim().email("Enter a valid email address").max(120).optional(),
    phone: indianPhoneSchema.optional(),
  })
  .refine((data) => Boolean(data.name || data.email || data.phone), {
    message: "Provide name, email, or phone to update.",
  });

router.post("/customer/register", authLimiter, validate({ body: registerSchema }), customerController.register);
router.post("/technician/register", customerController.registerTechnician);
router.post("/customer/login", authLimiter, validate({ body: loginSchema }), customerController.login);
router.post("/customer/reset-password", resetLimiter, validate({ body: resetSchema }), customerController.resetPassword);

router.get(
  "/customer/me",
  auth,
  asyncHandler(async (req, res) => {
    const user = await Customer.findById(req.user.id)
      .select("-password")
      .lean();
    if (!user) {
      throw new AppError(401, "USER_NOT_FOUND", "Account no longer exists.");
    }
    const normalizedRole =
      user.role === "technician" || user.role === "support" || user.role === "admin"
        ? user.role
        : "customer";
    res.json({
      user: sanitizeUser(user),
      role: normalizedRole,
    });
  })
);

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

router.patch(
  "/customer/me",
  auth,
  validate({ body: updateProfileSchema }),
  customerController.updateMe
);

module.exports = router;
