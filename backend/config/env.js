const { z } = require("zod");

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGO_URI: z
      .string({ required_error: "MONGO_URI is required" })
      .min(10, "MONGO_URI appears invalid")
      .refine(
        (v) => v.startsWith("mongodb://") || v.startsWith("mongodb+srv://"),
        "MONGO_URI must start with mongodb:// or mongodb+srv://"
      ),
    JWT_SECRET: z
      .string({ required_error: "JWT_SECRET is required" })
      .min(16, "JWT_SECRET must be at least 16 characters"),
    OTP_SECRET: z.string().trim().optional().default(""),
    OTP_RESET_ALLOWED_ROLES: z.string().trim().optional().default("customer,technician"),
    EMAIL_PROVIDER: z.enum(["resend", "brevo", "smtp"]).default("smtp"),
    EMAIL_FROM: z.string().trim().optional().default("ServiGo <noreply@servigo.me>"),
    RESEND_API_KEY: z.string().trim().optional().default(""),
    BREVO_API_KEY: z.string().trim().optional().default(""),
    EMAIL_HOST: z.string().trim().optional().default("smtp.gmail.com"),
    EMAIL_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    EMAIL_USER: z.string().trim().optional().default(""),
    EMAIL_PASS: z.string().trim().optional().default(""),
    CORS_ORIGINS: z.string().optional().default(""),
    CORS_PREVIEW_REGEX: z.string().trim().optional().default(""),
    TRUST_PROXY: z.string().trim().optional().default("1"),
    FRONTEND_URL: z.string().optional().default("https://servigo.me"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(25000),
    MAX_LOGIN_ATTEMPTS: z.coerce.number().int().min(3).max(50).default(8),
    LOGIN_LOCKOUT_MS: z.coerce.number().int().min(10000).default(15 * 60 * 1000),
    ADMIN_DASHBOARD_CACHE_TTL_MS: z.coerce.number().int().min(0).max(300000).default(45000),
    CLOUDINARY_CLOUD_NAME: z.string().trim().optional().default(""),
    CLOUDINARY_API_KEY: z.string().trim().optional().default(""),
    CLOUDINARY_API_SECRET: z.string().trim().optional().default(""),
    RAZORPAY_KEY_ID: z.string().trim().optional().default(""),
    RAZORPAY_KEY_SECRET: z.string().trim().optional().default(""),
    RAZORPAY_WEBHOOK_SECRET: z.string().trim().optional().default(""),
    RAZORPAY_QR_ENABLED: z.string().trim().optional().default("false"),
    PAYMENT_LINK_SECRET: z.string().trim().optional().default(""),
    CASH_CONFIRM_TIMEOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(10),
    TECH_AUTO_APPROVE_PAISE: z.coerce.number().int().min(0).max(5000000).default(20000),
    TECH_AUTO_APPROVE_PCT: z.coerce.number().min(0).max(100).default(20),
    MAX_TECH_DISCOUNT_PAISE: z.coerce.number().int().min(0).max(5000000).default(0),
    REQUIRE_PAID_BEFORE_COMPLETE: z.string().trim().optional().default("true"),
    CASH_CODE_ENABLED: z.string().trim().optional().default("true"),
    PAYMENT_RECONCILE_INTERVAL_MS: z.coerce.number().int().min(5000).max(3600000).default(60000),
    SENTRY_DSN: z.string().trim().optional().default(""),
    SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.05),
  })
  .superRefine((data, ctx) => {
    if (data.OTP_SECRET && data.OTP_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["OTP_SECRET"],
        message: "OTP_SECRET must be at least 32 characters when configured",
      });
    }
    if (data.NODE_ENV === "production" && data.OTP_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["OTP_SECRET"],
        message: "OTP_SECRET (min 32 characters) is required in production",
      });
    }
    if (data.CORS_PREVIEW_REGEX) {
      try {
        new RegExp(data.CORS_PREVIEW_REGEX, "i");
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["CORS_PREVIEW_REGEX"],
          message: "CORS_PREVIEW_REGEX must be a valid regular expression",
        });
      }
    }
  });

let cachedConfig = null;

function validateEnv(source = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    const err = new Error(`Invalid backend environment configuration:\n${issues}`);
    err.code = "INVALID_ENV";
    throw err;
  }
  cachedConfig = parsed.data;
  return cachedConfig;
}

function getConfig() {
  if (!cachedConfig) {
    return validateEnv(process.env);
  }
  return cachedConfig;
}

module.exports = { validateEnv, getConfig };
