const os = require("node:os");
if (!process.env.UV_THREADPOOL_SIZE) {
  process.env.UV_THREADPOOL_SIZE = String(Math.min(16, Math.max(8, os.cpus().length)));
}
require("dotenv").config();

const { validateEnv } = require("./config/env");
const { initSentry } = require("./config/sentry");
const { logger } = require("./config/logger");
const { connectDatabase, closeDatabase } = require("./config/db");
const { isCloudinaryConfigured } = require("./services/cloudinaryService");
const { isEmailProviderConfigured, getProviderName } = require("./services/mailer");
const { createApp } = require("./app");
const { initSocketServer, closeSocketServer } = require("./services/socketServer");
const {
  startReconciliationScheduler,
  stopReconciliationScheduler,
} = require("./services/paymentLifecycleService");

let server = null;
let isShuttingDown = false;

async function shutdown(reason, exitCode = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info({ reason, exitCode }, "Initiating graceful backend shutdown");

  const forceTimer = setTimeout(() => {
    server?.closeAllConnections?.();
    logger.error("Forced exit after shutdown timeout");
    process.exit(exitCode || 1);
  }, 10000);
  forceTimer.unref();

  try {
    server?.closeIdleConnections?.();
    stopReconciliationScheduler();
    await closeSocketServer();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      logger.info("HTTP server closed");
    }
    await closeDatabase();
    logger.info("MongoDB connection closed");
  } catch (err) {
    logger.error({ err: err?.message }, "Error during graceful shutdown");
    exitCode = 1;
  } finally {
    clearTimeout(forceTimer);
    if (typeof logger.flush === "function") {
      logger.flush();
    }
    process.exit(exitCode);
  }
}

process.on("unhandledRejection", (reason) => {
  logger.fatal(
    { err: reason instanceof Error ? reason.message : String(reason) },
    "Unhandled promise rejection — shutting down"
  );
  void shutdown("unhandledRejection", 1);
});

process.on("uncaughtException", (err) => {
  logger.fatal(
    { err: err?.message, stack: err?.stack },
    "Uncaught exception — shutting down"
  );
  void shutdown("uncaughtException", 1);
});

process.on("SIGTERM", () => void shutdown("SIGTERM", 0));
process.on("SIGINT", () => void shutdown("SIGINT", 0));

async function start() {
  const cfg = validateEnv(process.env);
  initSentry();
  if (!isCloudinaryConfigured()) {
    if (cfg.NODE_ENV === "production") {
      logger.error(
        "Cloudinary environment variables missing in production — image and private document uploads will return 503."
      );
    } else {
      logger.warn(
        "Cloudinary env vars missing — using local disk storage for uploads in development/test."
      );
    }
  }
  if (!isEmailProviderConfigured()) {
    const level = cfg.NODE_ENV === "production" ? "warn" : "info";
    logger[level](
      { emailProvider: getProviderName() },
      "Email OTP provider credentials are not configured — OTP requests will fail with 503 in production."
    );
  }

  await connectDatabase(cfg.MONGO_URI);

  const app = createApp();
  server = app.listen(cfg.PORT, () => {
    logger.info({ port: cfg.PORT, env: cfg.NODE_ENV }, "ServiGo backend listening");
  });
  initSocketServer(server);
  startReconciliationScheduler();

  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
}

if (require.main === module) {
  start().catch((err) => {
    logger.fatal({ err: err?.message }, "Backend startup failed");
    process.exit(1);
  });
}

module.exports = { start, shutdown };
