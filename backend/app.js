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

const customerRoutes = require("./routes/customerRoutes");
const serviceRoutes = require("./routes/serviceRoutes");
const bookingRoutes = require("./routes/bookingRoutes");
const productRoutes = require("./routes/productRoutes");
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const adminAnalyticsRoutes = require("./routes/adminAnalyticsRoutes");
const technicianRoutes = require("./routes/technicianRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const ticketRoutes = require("./routes/ticketRoutes");

function createApp(options = {}) {
  const app = express();
  const timeoutMs = Number(options.timeoutMs || process.env.REQUEST_TIMEOUT_MS || 25000);

  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  const defaultAllowedOrigins = [
    "https://servigo.me",
    "https://www.servigo.me",
    "http://localhost:3000",
    "http://localhost:5173",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:5173",
  ];
  const extraOrigins = (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedOrigins = new Set([...defaultAllowedOrigins, ...extraOrigins]);

  app.use(requestLogger);
  app.use(requestTimeout(timeoutMs));
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (
          allowedOrigins.has(origin) ||
          /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)
        ) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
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
  app.use(express.json({ limit: "1mb" }));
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

  // Safe static uploads with nosniff + download header for non-image PDFs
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

  app.use("/api", customerRoutes);
  app.use("/api", serviceRoutes);
  app.use("/api", bookingRoutes);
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
