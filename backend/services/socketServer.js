const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Customer = require("../models/customer");
const Notification = require("../models/Notification");
const { isJwtRevokedByPasswordChange } = require("../middleware/auth");
const { logger } = require("../config/logger");

let io = null;
const MAX_SOCKETS_PER_USER = 5;
const RATE_LIMIT_WINDOW_MS = 10_000;
const RATE_LIMIT_MAX_EVENTS = 30;
const userSockets = new Map(); // userId -> Set<Socket>

function normalizeRole(role) {
  if (role === "technician" || role === "support" || role === "admin") {
    return role;
  }
  return "customer";
}

function buildCorsOriginChecker() {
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
  const allowed = new Set([...defaultAllowedOrigins, ...extraOrigins]);

  let previewRegex = null;
  const rawPreview = String(process.env.CORS_PREVIEW_REGEX || "").trim();
  if (rawPreview) {
    try {
      previewRegex = new RegExp(rawPreview, "i");
    } catch {
      previewRegex = null;
    }
  }

  return (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowed.has(origin) || (previewRegex && previewRegex.test(origin))) {
      return callback(null, true);
    }
    return callback(new Error("ORIGIN_NOT_ALLOWED"), false);
  };
}

function registerUserSocket(userId, socket) {
  let set = userSockets.get(userId);
  if (!set) {
    set = new Set();
    userSockets.set(userId, set);
  }
  while (set.size >= MAX_SOCKETS_PER_USER) {
    const oldest = set.values().next().value;
    if (!oldest) break;
    set.delete(oldest);
    try {
      oldest.emit("session:replaced", { reason: "Maximum concurrent connections reached" });
      oldest.disconnect(true);
    } catch {
      // ignore disconnect errors
    }
  }
  set.add(socket);
}

function unregisterUserSocket(userId, socket) {
  const set = userSockets.get(userId);
  if (!set) return;
  set.delete(socket);
  if (set.size === 0) {
    userSockets.delete(userId);
  }
}

function createRateLimiter() {
  let windowStart = Date.now();
  let count = 0;
  return () => {
    const now = Date.now();
    if (now - windowStart > RATE_LIMIT_WINDOW_MS) {
      windowStart = now;
      count = 0;
    }
    count += 1;
    return count <= RATE_LIMIT_MAX_EVENTS;
  };
}

async function attachOptionalRedisAdapter(serverIo) {
  const redisUrl = process.env.SOCKET_REDIS_URL;
  if (!redisUrl) return;

  try {
    const { createAdapter } = require("@socket.io/redis-adapter");
    const { createClient } = require("redis");
    const pubClient = createClient({ url: redisUrl });
    const subClient = pubClient.duplicate();
    await Promise.all([pubClient.connect(), subClient.connect()]);
    serverIo.adapter(createAdapter(pubClient, subClient));
    logger.info("Socket.IO Redis adapter enabled");
  } catch (err) {
    logger.warn(
      { err: err?.message },
      "SOCKET_REDIS_URL is set but redis adapter could not be enabled; falling back to single-instance adapter"
    );
  }
}

function initSocketServer(httpServer) {
  if (!httpServer) return null;
  if (io) return io;

  const instance = new Server(httpServer, {
    cors: {
      origin: buildCorsOriginChecker(),
      methods: ["GET", "POST"],
      credentials: true,
    },
    transports: ["websocket", "polling"],
    pingInterval: 25000,
    pingTimeout: 20000,
    maxHttpBufferSize: 10 * 1024,
  });

  // Handshake JWT + DB verification
  instance.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const rawToken =
        socket.handshake.auth?.token ||
        (typeof authHeader === "string" && authHeader.startsWith("Bearer ")
          ? authHeader.slice(7).trim()
          : "");

      if (!rawToken || typeof rawToken !== "string") {
        return next(new Error("NO_TOKEN"));
      }

      let verified;
      try {
        verified = jwt.verify(rawToken, process.env.JWT_SECRET);
      } catch (jwtErr) {
        if (jwtErr?.name === "TokenExpiredError") {
          return next(new Error("TOKEN_EXPIRED"));
        }
        return next(new Error("INVALID_TOKEN"));
      }

      const user = await Customer.findById(verified.id)
        .select("_id role isBlocked isApproved name passwordChangedAt tokenVersion")
        .lean();

      if (!user) {
        return next(new Error("USER_NOT_FOUND"));
      }
      if (isJwtRevokedByPasswordChange(verified, user)) {
        return next(new Error("TOKEN_REVOKED"));
      }
      if (user.isBlocked) {
        return next(new Error("ACCOUNT_BLOCKED"));
      }
      if (user.role === "technician" && !user.isApproved) {
        return next(new Error("TECHNICIAN_UNAPPROVED"));
      }

      socket.data.user = {
        id: String(user._id),
        role: normalizeRole(user.role),
        rawRole: user.role,
        name: user.name || "",
        tokenExp: verified.exp || null,
      };
      return next();
    } catch (err) {
      logger.warn({ err: err?.message }, "Socket handshake failed");
      return next(new Error("AUTH_ERROR"));
    }
  });

  instance.on("connection", (socket) => {
    const user = socket.data.user;
    if (!user?.id) {
      socket.disconnect(true);
      return;
    }

    registerUserSocket(user.id, socket);

    // Server-controlled room membership ONLY (clients cannot self-join rooms)
    socket.join(`user:${user.id}`);
    if (user.role === "admin") socket.join("role:admin");
    if (user.role === "support") socket.join("role:support");

    // Auto-disconnect when the session JWT expires
    let expTimer = null;
    if (user.tokenExp) {
      const remainingMs = user.tokenExp * 1000 - Date.now();
      if (remainingMs <= 0) {
        socket.emit("session:force-logout", { reason: "Session expired. Please sign in again." });
        socket.disconnect(true);
        return;
      }
      // Cap single setTimeout delay under Node's 32-bit int max (~24.8 days)
      const safeDelay = Math.min(remainingMs, 2_000_000_000);
      expTimer = setTimeout(() => {
        try {
          socket.emit("session:force-logout", { reason: "Session expired. Please sign in again." });
          socket.disconnect(true);
        } catch {
          // ignore
        }
      }, safeDelay);
      expTimer.unref?.();
    }

    logger.info({ userId: user.id, role: user.role, socketId: socket.id }, "Socket connected");

    const allowEvent = createRateLimiter();

    socket.on("notifications:markRead", async (payload, ack) => {
      try {
        if (!allowEvent()) {
          if (typeof ack === "function") ack({ ok: false, code: "RATE_LIMITED" });
          return;
        }
        const id = payload && typeof payload === "object" ? String(payload.id || "") : "";
        if (!mongoose.Types.ObjectId.isValid(id)) {
          if (typeof ack === "function") ack({ ok: false, code: "INVALID_ID" });
          return;
        }
        const doc = await Notification.findOneAndUpdate(
          { _id: id, recipient: user.id },
          { $set: { isRead: true, readAt: new Date() } },
          { returnDocument: "after" }
        ).lean();
        if (!doc) {
          if (typeof ack === "function") ack({ ok: false, code: "NOT_FOUND" });
          return;
        }
        if (typeof ack === "function") ack({ ok: true, id });
      } catch (err) {
        logger.warn({ userId: user.id, err: err?.message }, "socket notifications:markRead failed");
        if (typeof ack === "function") ack({ ok: false, code: "SERVER_ERROR" });
      }
    });

    socket.on("notifications:markAllRead", async (ack) => {
      try {
        if (!allowEvent()) {
          if (typeof ack === "function") ack({ ok: false, code: "RATE_LIMITED" });
          return;
        }
        const res = await Notification.updateMany(
          { recipient: user.id, isRead: false },
          { $set: { isRead: true, readAt: new Date() } }
        );
        if (typeof ack === "function") ack({ ok: true, updatedCount: res.modifiedCount || 0 });
      } catch (err) {
        logger.warn({ userId: user.id, err: err?.message }, "socket notifications:markAllRead failed");
        if (typeof ack === "function") ack({ ok: false, code: "SERVER_ERROR" });
      }
    });

    socket.on("disconnect", (reason) => {
      if (expTimer) {
        clearTimeout(expTimer);
        expTimer = null;
      }
      unregisterUserSocket(user.id, socket);
      socket.removeAllListeners();
      logger.info(
        { userId: user.id, role: user.role, socketId: socket.id, reason },
        "Socket disconnected"
      );
    });
  });

  io = instance;
  void attachOptionalRedisAdapter(instance);
  return instance;
}

function getIO() {
  return io;
}

function disconnectUserSockets(userId, reason = "Your account session was revoked.") {
  if (!io || !userId) return;
  const uid = String(userId);
  try {
    io.to(`user:${uid}`).emit("session:force-logout", { reason });
    const set = userSockets.get(uid);
    if (set) {
      for (const sock of [...set]) {
        sock.disconnect(true);
      }
      userSockets.delete(uid);
    }
  } catch (err) {
    logger.warn({ userId: uid, err: err?.message }, "disconnectUserSockets failed");
  }
}

async function closeSocketServer() {
  if (!io) return;
  const active = io;
  io = null;
  userSockets.clear();
  await new Promise((resolve) => {
    try {
      active.close(() => resolve());
    } catch {
      resolve();
    }
  });
}

module.exports = {
  initSocketServer,
  getIO,
  disconnectUserSockets,
  closeSocketServer,
  normalizeRole,
  buildCorsOriginChecker,
};
