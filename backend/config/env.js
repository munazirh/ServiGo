const { z } = require("zod");

const envSchema = z.object({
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
  CORS_ORIGINS: z.string().optional().default(""),
  FRONTEND_URL: z.string().optional().default("https://servigo.me"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(25000),
  MAX_LOGIN_ATTEMPTS: z.coerce.number().int().min(3).max(50).default(8),
  LOGIN_LOCKOUT_MS: z.coerce.number().int().min(10000).default(15 * 60 * 1000),
  ADMIN_DASHBOARD_CACHE_TTL_MS: z.coerce.number().int().min(0).max(300000).default(45000),
  CLOUDINARY_CLOUD_NAME: z.string().trim().optional().default(""),
  CLOUDINARY_API_KEY: z.string().trim().optional().default(""),
  CLOUDINARY_API_SECRET: z.string().trim().optional().default(""),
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
