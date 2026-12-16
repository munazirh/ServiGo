const { rateLimit } = require("express-rate-limit");
const { ZodError } = require("zod");
const { isDbReady } = require("../config/db");
const { logger } = require("../config/logger");
const { captureSentryException } = require("../config/sentry");

class AppError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

// Strip Mongo operator keys ($gt, $ne, etc.) and dotted keys cleanly in place (Express 5 safe)
function cleanObjectInPlace(target, depth = 0) {
  if (!target || typeof target !== "object" || depth > 8) return;
  if (Array.isArray(target)) {
    for (const item of target) cleanObjectInPlace(item, depth + 1);
    return;
  }
  for (const key of Object.keys(target)) {
    if (key.startsWith("$") || key.includes(".")) {
      delete target[key];
      continue;
    }
    cleanObjectInPlace(target[key], depth + 1);
  }
}

function sanitizeMongo(req, _res, next) {
  if (req.body && typeof req.body === "object") cleanObjectInPlace(req.body);
  if (req.query && typeof req.query === "object") cleanObjectInPlace(req.query);
  if (req.params && typeof req.params === "object") cleanObjectInPlace(req.params);
  next();
}

function requireDbReady(req, res, next) {
  if (req.path === "/health" || req.path === "/ready" || req.path === "/api/health" || req.path === "/api/ready") {
    return next();
  }
  if (!isDbReady()) {
    return res.status(503).json({
      success: false,
      code: "DB_UNAVAILABLE",
      message: "Service database is temporarily unavailable. Please retry in a moment.",
      requestId: req.id,
    });
  }
  next();
}

function isStreamingExportRequest(req) {
  const p = String(req.path || req.originalUrl || "").split("?")[0];
  return (
    p === "/api/admin/bookings/export" ||
    p === "/api/admin/payments/export" ||
    /^\/api\/admin\/reports\/[^/]+\/export$/.test(p)
  );
}

function requestTimeout(ms = 25000) {
  return (req, res, next) => {
    if (isStreamingExportRequest(req)) {
      return next();
    }

    const ac = new AbortController();
    req.abortSignal = ac.signal;
    req.timedOut = false;

    const timer = setTimeout(() => {
      req.timedOut = true;
      ac.abort(new Error("REQUEST_TIMEOUT"));
      if (!res.headersSent) {
        res.status(503).json({
          success: false,
          code: "REQUEST_TIMEOUT",
          message: "Request timed out. Please try again.",
          requestId: req.id,
        });
      }
    }, ms);
    timer.unref?.();

    const cleanup = () => clearTimeout(timer);
    res.on("finish", cleanup);
    res.on("close", cleanup);
    next();
  };
}

function notFoundHandler(req, res) {
  if (res.headersSent || req.timedOut) return;
  res.status(404).json({
    success: false,
    code: "NOT_FOUND",
    message: `Route ${req.method} ${req.originalUrl} not found.`,
    requestId: req.id,
  });
}

function errorHandler(err, req, res, _next) {
  if (res.headersSent || req.timedOut) return;

  const requestId = req.id;

  // Malformed JSON payload from express.json()
  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({
      success: false,
      code: "INVALID_JSON",
      message: "Malformed JSON request body.",
      requestId,
    });
  }

  if (err && err.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      code: "PAYLOAD_TOO_LARGE",
      message: "Request payload exceeds maximum allowed size.",
      requestId,
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      code: "VALIDATION_ERROR",
      message: err.issues[0]?.message || "Validation failed.",
      details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      requestId,
    });
  }

  if (err instanceof AppError) {
    if (err.retryAfterSec) {
      res.setHeader("Retry-After", String(err.retryAfterSec));
    }
    return res.status(err.status).json({
      success: false,
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
      requestId,
    });
  }

  // Multer upload errors
  if (err && err.name === "MulterError") {
    return res.status(400).json({
      success: false,
      code: "UPLOAD_ERROR",
      message: err.code === "LIMIT_FILE_SIZE" ? "File size exceeds 5MB limit." : err.message,
      requestId,
    });
  }

  if (
    err &&
    typeof err.message === "string" &&
    (err.message.startsWith("Only image or PDF files") ||
      err.message.startsWith("Only image files"))
  ) {
    return res.status(400).json({
      success: false,
      code: "INVALID_FILE_TYPE",
      message: err.message,
      requestId,
    });
  }

  // Mongoose invalid ObjectId
  if (err && err.name === "CastError") {
    return res.status(400).json({
      success: false,
      code: "INVALID_ID",
      message: `Invalid identifier format for ${err.path || "resource"}.`,
      requestId,
    });
  }

  // Mongoose duplicate key
  if (err && err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || "field";
    return res.status(409).json({
      success: false,
      code: "DUPLICATE_RESOURCE",
      message: `A record with that ${field} already exists.`,
      requestId,
    });
  }

  if (err && err.name === "ValidationError") {
    return res.status(400).json({
      success: false,
      code: "VALIDATION_ERROR",
      message: err.message || "Data validation error.",
      requestId,
    });
  }

  if (
    err &&
    (err.name === "MongoNetworkError" ||
      err.name === "MongoServerSelectionError" ||
      err.name === "MongoClientClosedError")
  ) {
    return res.status(503).json({
      success: false,
      code: "DB_UNAVAILABLE",
      message: "Service database is temporarily unavailable. Please retry.",
      requestId,
    });
  }

  logger.error(
    {
      requestId,
      method: req.method,
      path: req.originalUrl,
      errName: err?.name,
      errMessage: err?.message,
      stack: process.env.NODE_ENV === "production" ? undefined : err?.stack,
    },
    "Unhandled request error"
  );

  captureSentryException(err, {
    requestId,
    method: req.method,
    path: req.originalUrl,
    status: 500,
  });

  res.status(500).json({
    success: false,
    code: "INTERNAL_ERROR",
    message: "Something went wrong. Please try again later.",
    requestId,
  });
}

function makeRateLimiter({ windowMs, max, code, message, skip }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip,
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        code: code || "RATE_LIMITED",
        message: message || "Too many requests. Please slow down.",
        requestId: req.id,
      });
    },
  });
}

const isTest = process.env.NODE_ENV === "test";

const apiLimiter = makeRateLimiter({
  windowMs: 60 * 1000,
  max: Number(process.env.RATE_LIMIT_API_MAX || (isTest ? 5000 : 300)),
  code: "RATE_LIMITED",
  message: "Too many API requests. Please wait a minute.",
});

const authLimiter = makeRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 200 : 25,
  code: "AUTH_RATE_LIMITED",
  message: "Too many authentication attempts. Please try again in 15 minutes.",
});

const resetLimiter = makeRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 100 : 15,
  code: "RESET_RATE_LIMITED",
  message: "Too many password reset attempts. Please try again later.",
});

const otpVerifyIpLimiter = makeRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: () => Number(process.env.RATE_LIMIT_OTP_VERIFY_IP_MAX || (process.env.NODE_ENV === "test" ? 100 : 30)),
  code: "OTP_VERIFY_RATE_LIMITED",
  message: "Too many verification attempts from this network. Please try again in 15 minutes.",
});

const searchLimiter = makeRateLimiter({
  windowMs: 60 * 1000,
  max: isTest ? 500 : 60,
  code: "SEARCH_RATE_LIMITED",
  message: "Too many search requests. Please wait a moment.",
});

const uploadLimiter = makeRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: isTest ? 200 : 40,
  code: "UPLOAD_RATE_LIMITED",
  message: "Too many image uploads. Please try again shortly.",
});

module.exports = {
  AppError,
  asyncHandler,
  sanitizeMongo,
  requireDbReady,
  requestTimeout,
  notFoundHandler,
  errorHandler,
  makeRateLimiter,
  apiLimiter,
  authLimiter,
  resetLimiter,
  otpVerifyIpLimiter,
  searchLimiter,
  uploadLimiter,
};
