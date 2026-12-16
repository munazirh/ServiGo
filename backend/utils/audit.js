const AuditLog = require("../models/AuditLog");
const { logger } = require("../config/logger");

const REDACT_KEYS = new Set([
  "password",
  "newPassword",
  "token",
  "resetToken",
  "otp",
  "code",
  "codeHash",
  "jwt",
  "secret",
  "aadhaarNumber",
  "panNumber",
  "idProofUrl",
  "skillCertificateUrl",
  "vpa",
  "razorpaySignature",
  "razorpay_signature",
  "signature",
  "confirmCode",
  "confirmCodeHash",
]);

function scrubSummary(obj) {
  if (!obj || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.slice(0, 20).map(scrubSummary);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (REDACT_KEYS.has(k)) continue;
    out[k] = typeof v === "object" && v !== null && !(v instanceof Date) ? scrubSummary(v) : v;
  }
  return out;
}

async function recordAudit({
  req,
  action,
  entity,
  entityId,
  before = null,
  after = null,
  meta = {},
}) {
  try {
    await AuditLog.create({
      actorId: req?.user?.id || null,
      actorRole: req?.user?.role || "system",
      actorName: req?.user?.name || "",
      action,
      entity,
      entityId: String(entityId),
      before: scrubSummary(before),
      after: scrubSummary(after),
      meta: {
        requestId: req?.id,
        ...scrubSummary(meta),
      },
    });
  } catch (err) {
    logger.warn({ err: err.message, action, entity }, "Failed to persist audit log");
  }
}

module.exports = { recordAudit };
