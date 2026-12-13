const crypto = require("node:crypto");
const LoginAttempt = require("../models/LoginAttempt");

function hashIp(ip = "") {
  const clean = String(ip || "unknown").trim();
  const salt = process.env.OTP_SECRET || process.env.JWT_SECRET || "servigo_ip_salt";
  return crypto.createHmac("sha256", salt).update(clean).digest("hex").slice(0, 24);
}

function getSettings() {
  const maxAttempts = Number(process.env.MAX_LOGIN_ATTEMPTS || 8);
  const lockoutMs = Number(process.env.LOGIN_LOCKOUT_MS || 15 * 60 * 1000);
  const ipMaxAttempts = Number(process.env.MAX_LOGIN_IP_ATTEMPTS || 25);
  return { maxAttempts, lockoutMs, ipMaxAttempts };
}

function pairKey(identifier, ipHash) {
  return `pair:${String(identifier || "").trim().toLowerCase()}|${ipHash}`;
}

function ipKey(ipHash) {
  return `ip:${ipHash}`;
}

function computeProgressiveDelayMs(count, maxAttempts, lockoutMs) {
  if (count >= maxAttempts) {
    return lockoutMs;
  }
  if (count >= 3) {
    // Progressive backoff: 1s, 2s, 4s, 8s, 16s...
    return Math.min(lockoutMs, 1000 * Math.pow(2, count - 3));
  }
  return 0;
}

async function checkLoginAllowed(identifier, ip = "unknown") {
  const ipHash = hashIp(ip);
  const keys = [ipKey(ipHash)];
  const cleanId = String(identifier || "").trim().toLowerCase();
  if (cleanId) keys.push(pairKey(cleanId, ipHash));

  const now = new Date();
  const docs = await LoginAttempt.find({
    key: { $in: keys },
    nextAllowedAt: { $gt: now },
  })
    .select("key nextAllowedAt count")
    .lean();

  if (!docs.length) return { allowed: true };

  let maxWaitMs = 0;
  for (const d of docs) {
    const wait = new Date(d.nextAllowedAt).getTime() - now.getTime();
    if (wait > maxWaitMs) maxWaitMs = wait;
  }

  if (maxWaitMs > 0) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil(maxWaitMs / 1000)),
    };
  }
  return { allowed: true };
}

async function recordFailedLogin(identifier, ip = "unknown") {
  const ipHash = hashIp(ip);
  const { maxAttempts, lockoutMs, ipMaxAttempts } = getSettings();
  const now = Date.now();
  const expiresAt = new Date(now + Math.max(lockoutMs, 30 * 60 * 1000));

  const cleanId = String(identifier || "").trim().toLowerCase();
  const tasks = [];

  if (cleanId) {
    const k = pairKey(cleanId, ipHash);
    tasks.push(
      (async () => {
        const doc = await LoginAttempt.findOneAndUpdate(
          { key: k },
          {
            $inc: { count: 1 },
            $set: { expiresAt },
          },
          { upsert: true, returnDocument: "after" }
        );
        const delayMs = computeProgressiveDelayMs(doc.count, maxAttempts, lockoutMs);
        if (delayMs > 0) {
          await LoginAttempt.updateOne(
            { key: k },
            { $set: { nextAllowedAt: new Date(now + delayMs) } }
          );
        }
      })()
    );
  }

  const ik = ipKey(ipHash);
  tasks.push(
    (async () => {
      const doc = await LoginAttempt.findOneAndUpdate(
        { key: ik },
        {
          $inc: { count: 1 },
          $set: { expiresAt },
        },
        { upsert: true, returnDocument: "after" }
      );
      if (doc.count >= ipMaxAttempts) {
        await LoginAttempt.updateOne(
          { key: ik },
          { $set: { nextAllowedAt: new Date(now + lockoutMs) } }
        );
      }
    })()
  );

  await Promise.all(tasks);
}

async function clearLoginFailures(identifier, ip = "unknown") {
  const ipHash = hashIp(ip);
  const cleanId = String(identifier || "").trim().toLowerCase();
  if (!cleanId) return;
  await LoginAttempt.deleteOne({ key: pairKey(cleanId, ipHash) });
}

module.exports = {
  hashIp,
  checkLoginAllowed,
  recordFailedLogin,
  clearLoginFailures,
};
