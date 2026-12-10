const mongoose = require("mongoose");
const { logger } = require("./logger");

let listenersAttached = false;

function isLocalMongoUri(uri = "") {
  const clean = String(uri || "").trim();
  return /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(clean);
}

function assertLocalMongoUri(uri, allowOnlineFlag = false) {
  if (allowOnlineFlag) return;
  if (!isLocalMongoUri(uri)) {
    throw new Error(
      "Safety guard: refusing to run script against non-local MongoDB without explicit approval flag."
    );
  }
}

function describeMongoTarget(uri = "") {
  try {
    const withoutProto = String(uri).replace(/^mongodb(\+srv)?:\/\//i, "");
    const afterAt = withoutProto.includes("@") ? withoutProto.split("@")[1] : withoutProto;
    const [hostPart, dbPartRaw] = afterAt.split("/");
    const dbName = (dbPartRaw || "").split("?")[0] || "(default)";
    return { host: hostPart || "unknown", database: dbName, isLocal: isLocalMongoUri(uri) };
  } catch {
    return { host: "unknown", database: "unknown", isLocal: false };
  }
}

function attachDbListeners() {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on("connected", () => {
    logger.info("MongoDB connected");
  });
  mongoose.connection.on("disconnected", () => {
    logger.warn("MongoDB disconnected");
  });
  mongoose.connection.on("reconnected", () => {
    logger.info("MongoDB reconnected");
  });
  mongoose.connection.on("error", (err) => {
    logger.error({ err: err.message }, "MongoDB connection error");
  });
}

async function connectDatabase(mongoUri) {
  attachDbListeners();
  const isProd = process.env.NODE_ENV === "production";
  const target = describeMongoTarget(mongoUri);
  logger.info({ dbHost: target.host, dbName: target.database, isLocal: target.isLocal }, "Connecting to MongoDB");

  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 20000,
    maxPoolSize: 20,
    minPoolSize: 2,
    autoIndex: !isProd,
  });

  return target;
}

async function closeDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
  }
}

function isDbReady() {
  return mongoose.connection.readyState === 1;
}

module.exports = {
  connectDatabase,
  closeDatabase,
  isDbReady,
  isLocalMongoUri,
  assertLocalMongoUri,
  describeMongoTarget,
};
