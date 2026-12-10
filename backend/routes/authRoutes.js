const express = require("express");
const { z } = require("zod");
const authController = require("../controllers/authController");
const { authLimiter } = require("../middleware/resilience");
const { validate } = require("../middleware/validate");

const router = express.Router();

const legacyLoginSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(1, "Password is required").max(200),
});

router.post("/login", authLimiter, validate({ body: legacyLoginSchema }), authController.loginUser);

module.exports = router;
