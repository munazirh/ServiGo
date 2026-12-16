/**
 * Central payment rules, thresholds & feature toggles (env-overridable).
 * All money values are integer paise (INR * 100).
 */

function isRazorpayConfigured() {
  return Boolean(
    String(process.env.RAZORPAY_KEY_ID || "").trim() &&
      String(process.env.RAZORPAY_KEY_SECRET || "").trim()
  );
}

function isWebhookConfigured() {
  return Boolean(String(process.env.RAZORPAY_WEBHOOK_SECRET || "").trim());
}

function isQrEnabled() {
  return String(process.env.RAZORPAY_QR_ENABLED || "false").trim().toLowerCase() === "true";
}

function getPaymentLinkSecret() {
  const custom = String(process.env.PAYMENT_LINK_SECRET || "").trim();
  if (custom.length >= 16) return custom;
  return String(process.env.JWT_SECRET || "");
}

function getPaymentsConfig() {
  const technicianAutoApproveUpToPaise = Math.max(
    0,
    Number(process.env.TECH_AUTO_APPROVE_PAISE ?? 20000)
  );
  const technicianAutoApprovePct = Math.max(
    0,
    Number(process.env.TECH_AUTO_APPROVE_PCT ?? 20)
  );
  const maxTechnicianDiscountPaise = Math.max(
    0,
    Number(process.env.MAX_TECH_DISCOUNT_PAISE ?? 0)
  );
  const cashConfirmTimeoutMinutes = Math.max(
    1,
    Number(process.env.CASH_CONFIRM_TIMEOUT_MINUTES ?? 10)
  );
  const requirePaidBeforeComplete =
    String(process.env.REQUIRE_PAID_BEFORE_COMPLETE ?? "true").trim().toLowerCase() !== "false";
  const cashCodeEnabled =
    String(process.env.CASH_CODE_ENABLED ?? "true").trim().toLowerCase() !== "false";
  const reconcileIntervalMs = Math.max(
    5000,
    Number(process.env.PAYMENT_RECONCILE_INTERVAL_MS ?? 60000)
  );
  const reconcileStaleSeconds = Math.max(
    15,
    Number(process.env.PAYMENT_RECONCILE_STALE_SECONDS ?? 90)
  );
  const reconcileMaxAgeHours = Math.max(
    1,
    Number(process.env.PAYMENT_RECONCILE_MAX_AGE_HOURS ?? 24)
  );
  const payLinkTtlMinutes = Math.max(
    5,
    Number(process.env.PAY_LINK_TTL_MINUTES ?? 30)
  );
  const orderExpiresMinutes = Math.max(
    10,
    Number(process.env.PAYMENT_ORDER_EXPIRES_MINUTES ?? 30)
  );

  return {
    currency: "INR",
    customerApprovalThresholds: {
      technicianAutoApproveUpToPaise,
      technicianAutoApprovePct,
    },
    maxTechnicianDiscountPaise,
    cashConfirmTimeoutMinutes,
    requirePaidBeforeComplete,
    cashCodeEnabled,
    refundRoles: ["admin"],
    payLinkTtlMinutes,
    orderExpiresMinutes,
    reconcileIntervalMs,
    reconcileStaleSeconds,
    reconcileMaxAgeHours,
  };
}

/**
 * Compute maximum instant-applied paise allowed for a technician extra charge:
 * max(technicianAutoApproveUpToPaise, ceil(basePaise * technicianAutoApprovePct / 100))
 */
function getTechnicianAutoApproveLimitPaise(basePaise) {
  const cfg = getPaymentsConfig();
  const safeBase = Math.max(0, Math.round(Number(basePaise || 0)));
  const pctLimit = Math.round((safeBase * cfg.customerApprovalThresholds.technicianAutoApprovePct) / 100);
  return Math.max(cfg.customerApprovalThresholds.technicianAutoApproveUpToPaise, pctLimit);
}

function shouldAutoApproveCharge({ actorRole, basePaise, amountPaise }) {
  if (actorRole === "admin") return true;
  if (amountPaise <= 0) return false;
  return amountPaise <= getTechnicianAutoApproveLimitPaise(basePaise);
}

module.exports = {
  isRazorpayConfigured,
  isWebhookConfigured,
  isQrEnabled,
  getPaymentLinkSecret,
  getPaymentsConfig,
  getTechnicianAutoApproveLimitPaise,
  shouldAutoApproveCharge,
};
