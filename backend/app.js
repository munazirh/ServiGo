const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const hpp = require("hpp");
const path = require("node:path");

const { isDbReady } = require("./config/db");
const { requestLogger } = require("./config/logger");
const {
  apiLimiter,
  sanitizeMongo,
  requireDbReady,
  requestTimeout,
  notFoundHandler,
  errorHandler,
} = require("./middleware/resilience");
const { buildCorsOriginChecker } = require("./services/socketServer");

const customerRoutes = require("./routes/customerRoutes");
const serviceRoutes = require("./routes/serviceRoutes");
const bookingRoutes = require("./routes/bookingRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const productRoutes = require("./routes/productRoutes");
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const adminAnalyticsRoutes = require("./routes/adminAnalyticsRoutes");
const technicianRoutes = require("./routes/technicianRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const ticketRoutes = require("./routes/ticketRoutes");

function resolveTrustProxy() {
  const raw = String(process.env.TRUST_PROXY ?? "1").trim();
  if (raw === "true") return true;
  if (raw === "false" || raw === "0") return false;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
}

function createApp(options = {}) {
  const app = express();
  const timeoutMs = Number(options.timeoutMs || process.env.REQUEST_TIMEOUT_MS || 25000);

  app.set("trust proxy", resolveTrustProxy());
  app.disable("x-powered-by");

  const originChecker = buildCorsOriginChecker();

  app.use(requestLogger);
  app.use(requestTimeout(timeoutMs));
  app.use(
    cors({
      origin(origin, callback) {
        return originChecker(origin, (err, allowed) => {
          if (err) return callback(null, false);
          return callback(null, allowed);
        });
      },
      methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id", "Idempotency-Key"],
      maxAge: 86400,
      optionsSuccessStatus: 204,
    })
  );

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: false,
    })
  );
  app.use(compression());

  // Razorpay signed webhooks require exact raw request bytes BEFORE express.json parses the body
  app.post(
    "/api/webhooks/razorpay",
    express.raw({ type: "application/json", limit: "1mb" }),
    async (req, res, next) => {
      try {
        const { processWebhookEvent } = require("./services/paymentLifecycleService");
        const rawBuf = Buffer.isBuffer(req.body)
          ? req.body
          : Buffer.from(typeof req.body === "string" ? req.body : JSON.stringify(req.body || {}));
        const signature = String(req.headers["x-razorpay-signature"] || "");
        const eventIdHeader = String(req.headers["x-razorpay-event-id"] || "");
        const result = await processWebhookEvent({
          rawBodyBuffer: rawBuf,
          signature,
          eventIdHeader,
          req,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.use(express.json({
    limit: "1mb",
    verify(req, _res, buffer) {
      if (String(req.originalUrl || "").split("?")[0] === "/api/payments/razorpay/webhook") {
        req.rawBody = Buffer.from(buffer);
      }
    },
  }));
  app.use(express.urlencoded({ extended: false, limit: "1mb" }));
  app.use(hpp());
  app.use(sanitizeMongo);

  // Health & Readiness probes (never gated by auth or DB checks)
  const handleHealth = (_req, res) => {
    res.json({ status: "ok", uptime: Math.round(process.uptime()) });
  };
  const handleReady = (_req, res) => {
    if (!isDbReady()) {
      return res.status(503).json({ status: "degraded", db: "disconnected" });
    }
    res.json({ status: "ready", db: "connected" });
  };

  app.get("/health", handleHealth);
  app.get("/api/health", handleHealth);
  app.get("/ready", handleReady);
  app.get("/api/ready", handleReady);

  // Safe static uploads for public catalog media (never for private verification docs)
  app.use(
    "/uploads",
    (req, res, next) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "public, max-age=86400, immutable");
      if (req.path.toLowerCase().endsWith(".pdf")) {
        res.setHeader("Content-Disposition", "attachment");
      }
      next();
    },
    express.static(path.join(__dirname, "uploads"), {
      dotfiles: "deny",
      fallthrough: false,
    })
  );

  app.use("/api", apiLimiter, requireDbReady);

  // Diagnostic route mount option strictly for resilience error tests
  if (typeof options.registerTestRoutes === "function") {
    options.registerTestRoutes(app);
  }

  // Test-only in-memory OTP inspection hook (strictly NODE_ENV === "test")
  if (process.env.NODE_ENV === "test") {
    const { getTestCapturedOtp, clearTestCapturedOtps } = require("./services/mailer");
    app.get("/api/__test/otp/:email", (req, res) => {
      const hit = getTestCapturedOtp(req.params.email);
      if (!hit) return res.status(404).json({ success: false, message: "No OTP captured" });
      return res.json({ success: true, ...hit });
    });
    app.post("/api/__test/otp/clear", (_req, res) => {
      clearTestCapturedOtps();
      return res.json({ success: true });
    });
  }

  // Development-only proxy hop inspection route (NEVER mounted in production/test)
  if (process.env.NODE_ENV === "development") {
    app.get("/api/debug/ip", (req, res) => {
      res.json({
        ip: req.ip,
        ips: req.ips,
        xForwardedFor: req.header("x-forwarded-for") || "",
        trustProxy: app.get("trust proxy"),
      });
    });
  }

  app.use("/api", customerRoutes);
  app.use("/api", serviceRoutes);
  app.use("/api", bookingRoutes);
  app.use("/api", paymentRoutes);
  app.use("/api/products", productRoutes);
  app.use("/api/auth", authRoutes);
  app.use("/api/admin", adminAnalyticsRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api", notificationRoutes);
  app.use("/api", ticketRoutes);
  app.use("/api", technicianRoutes);

  app.get("/", (_req, res) => {
    res.json({ service: "servigo-backend", status: "running" });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
