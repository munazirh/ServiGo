const mongoose = require("mongoose");
const Booking = require("../models/Booking");
const { Payment } = require("../models/Payment");

function toPaise(amountInr) {
  const num = Number(amountInr || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

function toInr(paise) {
  const safe = Math.round(Number(paise || 0));
  return Number((safe / 100).toFixed(2));
}

function isLegacyBookingWithoutLedger(booking) {
  return !booking || !Array.isArray(booking.charges) || booking.charges.length === 0;
}

function buildBaseChargeLine({
  serviceName,
  serviceId = null,
  amountPaise,
  addedBy = { userId: null, role: "system", name: "Quote" },
}) {
  return {
    chargeId: new mongoose.Types.ObjectId().toString(),
    type: "base_service",
    name: String(serviceName || "Base service"),
    serviceId: serviceId || null,
    productId: null,
    snapshotPricePaise: Math.max(0, Math.round(amountPaise)),
    amountPaise: Math.max(0, Math.round(amountPaise)),
    reason: "Base service quote",
    photoUrl: "",
    addedBy: {
      userId: addedBy?.userId || null,
      role: addedBy?.role || "system",
      name: addedBy?.name || "",
    },
    status: "applied",
    customerResponse: { at: null, decision: "", note: "" },
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function deriveLegacyBookingSummary(booking) {
  const payablePaise = Math.max(0, toPaise(booking.price));
  const isPaid = booking.paymentStatus === "paid";
  const paidPaise = isPaid ? payablePaise : 0;
  const duePaise = isPaid ? 0 : payablePaise;
  return {
    charges: [
      {
        chargeId: "legacy-base",
        type: "base_service",
        name: booking.serviceName || "Service",
        serviceId: booking.service || null,
        productId: null,
        snapshotPricePaise: payablePaise,
        amountPaise: payablePaise,
        reason: "Initial service price",
        status: "applied",
        addedBy: { role: "system", name: "Legacy booking" },
        createdAt: booking.createdAt,
      },
    ],
    totals: {
      basePaise: payablePaise,
      extrasPaise: 0,
      discountsPaise: 0,
      payablePaise,
      paidPaise,
      pendingPaise: 0,
      duePaise,
      overpaidPaise: 0,
      refundedPaise: 0,
    },
    paymentState:
      booking.status === "cancelled" && paidPaise > 0
        ? "refund_pending"
        : isPaid
          ? "paid"
          : "unpaid",
    isLegacy: true,
  };
}

function calculateTotalsFromLedger(booking, payments = []) {
  const hasCharges = Array.isArray(booking?.charges) && booking.charges.length > 0;
  let basePaise = 0;
  let extrasPaise = 0;
  let discountsPaise = 0;
  let rawAppliedSum = 0;

  if (hasCharges) {
    for (const c of booking.charges) {
      if (c.status !== "applied") continue;
      const amt = Math.round(Number(c.amountPaise || 0));
      rawAppliedSum += amt;
      if (c.type === "base_service") {
        basePaise += Math.max(0, amt);
      } else if (amt >= 0) {
        extrasPaise += amt;
      } else {
        discountsPaise += Math.abs(amt);
      }
    }
  } else {
    basePaise = Math.max(0, toPaise(booking?.price));
    rawAppliedSum = basePaise;
  }

  const payablePaise = Math.max(0, rawAppliedSum);

  let paidGrossPaise = 0;
  let refundedPaise = 0;
  let netPaidPaise = 0;
  let pendingPaise = 0;
  let hasOnHold = false;
  let hasRefundPending = false;
  let hasVerifying = false;

  if (Array.isArray(payments) && payments.length > 0) {
    for (const p of payments) {
      const amt = Math.max(0, Math.round(Number(p.amountPaise || 0)));
      if (["succeeded", "partially_refunded", "refunded", "refund_pending"].includes(p.status)) {
        const refundedForP = (p.refunds || []).reduce(
          (sum, r) => (r.status !== "failed" ? sum + Math.round(Number(r.amountPaise || 0)) : sum),
          0
        );
        const clampedRefund = Math.min(amt, refundedForP);
        paidGrossPaise += amt;
        refundedPaise += clampedRefund;
        netPaidPaise += Math.max(0, amt - clampedRefund);
        if (p.status === "refund_pending") hasRefundPending = true;
      } else if (["verifying", "on_hold", "pending", "created"].includes(p.status)) {
        if (p.status === "verifying") hasVerifying = true;
        if (p.status === "on_hold") hasOnHold = true;
        if (p.status !== "created" || !p.expiresAt || new Date(p.expiresAt) > new Date()) {
          pendingPaise += amt;
        }
      }
      if (p.needsReview && ["verifying", "on_hold", "pending"].includes(p.status)) {
        hasOnHold = true;
      }
    }
  } else if (!hasCharges && booking?.paymentStatus === "paid") {
    paidGrossPaise = payablePaise;
    netPaidPaise = payablePaise;
  }

  if (booking?.status === "cancelled" && netPaidPaise > 0) {
    hasRefundPending = true;
  }

  const duePaise = Math.max(0, payablePaise - netPaidPaise);
  const overpaidPaise = Math.max(0, netPaidPaise - payablePaise);

  let paymentState = "unpaid";
  if (hasRefundPending) {
    paymentState = "refund_pending";
  } else if (refundedPaise > 0 && netPaidPaise === 0) {
    paymentState = "refunded";
  } else if (overpaidPaise > 0) {
    paymentState = "overpaid";
  } else if (hasOnHold) {
    paymentState = "on_hold";
  } else if (duePaise === 0 && (payablePaise === 0 || netPaidPaise > 0 || hasCharges)) {
    paymentState = payablePaise === 0 && paidGrossPaise === 0 ? "paid" : netPaidPaise >= payablePaise ? "paid" : "unpaid";
  } else if (netPaidPaise > 0 && duePaise > 0) {
    paymentState = "partially_paid";
  }

  // When base quote > 0 and nothing paid yet, state must be "unpaid" (even if hasOnHold is false)
  if (
    !hasRefundPending &&
    refundedPaise === 0 &&
    overpaidPaise === 0 &&
    !hasOnHold &&
    payablePaise > 0 &&
    netPaidPaise === 0
  ) {
    paymentState = "unpaid";
  }

  return {
    totals: {
      basePaise,
      extrasPaise,
      discountsPaise,
      payablePaise,
      paidPaise: netPaidPaise,
      pendingPaise,
      duePaise,
      overpaidPaise,
      refundedPaise,
    },
    paymentState,
    hasOnHold,
    hasVerifying,
    hasRefundPending,
    isLegacy: !hasCharges && (!payments || payments.length === 0),
  };
}

/**
 * Ensure a booking has a `base_service` charge line before adding/adjusting ledger lines.
 */
async function ensureBookingBaseCharge(bookingDoc) {
  if (!bookingDoc) return null;
  if (!Array.isArray(bookingDoc.charges) || bookingDoc.charges.length === 0) {
    const basePaise = Math.max(0, toPaise(bookingDoc.price));
    bookingDoc.charges = [
      buildBaseChargeLine({
        serviceName: bookingDoc.serviceName,
        serviceId: bookingDoc.service || null,
        amountPaise: basePaise,
      }),
    ];
    if (!bookingDoc.dueVersion) bookingDoc.dueVersion = 1;
    await bookingDoc.save();
  }
  return bookingDoc;
}

/**
 * Recompute authoritative integer-paise totals & paymentState from charges + Payment ledger.
 */
async function recomputeBookingTotals(bookingId, { bumpDueVersion = false } = {}) {
  const booking = await Booking.findById(bookingId);
  if (!booking) return null;

  const payments = await Payment.find({ booking: booking._id })
    .sort({ createdAt: -1 })
    .lean();

  const computed = calculateTotalsFromLedger(booking, payments);
  const prevPayable = booking.totals?.payablePaise ?? toPaise(booking.price);
  const payableChanged = prevPayable !== computed.totals.payablePaise;

  booking.totals = computed.totals;
  booking.paymentState = computed.paymentState;

  if (Array.isArray(booking.charges) && booking.charges.length > 0) {
    booking.price = toInr(computed.totals.payablePaise);
  }

  if (bumpDueVersion || payableChanged) {
    booking.dueVersion = (booking.dueVersion || 1) + 1;
  }

  // Keep legacy paymentStatus synchronized gracefully
  if (computed.paymentState === "paid" || computed.paymentState === "overpaid") {
    if (computed.totals.paidPaise > 0) {
      booking.paymentStatus = "paid";
      if (!booking.paymentVerifiedAt) {
        const latestSucc = payments.find((p) => p.status === "succeeded");
        if (latestSucc) {
          booking.paymentVerifiedAt = latestSucc.cash?.confirmedAt || latestSucc.updatedAt || new Date();
          booking.paymentVerificationMethod =
            latestSucc.method === "cash"
              ? "cash_collected"
              : latestSucc.method === "manual"
                ? "staff_verified"
                : "razorpay";
        }
      }
    }
  } else if (computed.paymentState === "refunded") {
    booking.paymentStatus = "pending";
  } else if (computed.totals.paidPaise === 0) {
    const hasOnlyFailed =
      payments.length > 0 && payments.every((p) => p.status === "failed" || p.status === "cancelled");
    if (booking.paymentStatus === "paid" && payments.length > 0) {
      booking.paymentStatus = "pending";
    } else if (hasOnlyFailed && booking.status === "cancelled" && booking.paymentMethod !== "cash") {
      booking.paymentStatus = "failed";
    }
  } else {
    // partially_paid -> legacy boolean pending until fully paid
    booking.paymentStatus = "pending";
  }

  await booking.save();
  return { booking, payments, ...computed };
}

function maskVpa(vpa) {
  const s = String(vpa || "").trim();
  if (!s || !s.includes("@")) return "";
  const [local, domain] = s.split("@");
  if (local.length <= 2) return `**@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

function maskPaymentForViewer(p, viewerRole) {
  if (!p) return null;
  const role = String(viewerRole || "").toLowerCase();
  const isCustomer = role === "customer" || role === "user";
  const isAdmin = role === "admin";
  return {
    id: String(p._id),
    _id: String(p._id),
    booking: String(p.booking),
    customer: String(p.customer),
    collectedBy: p.collectedBy ? String(p.collectedBy) : null,
    collectedByRole: p.collectedByRole || "",
    purpose: p.purpose,
    method: p.method,
    amountPaise: p.amountPaise,
    currency: p.currency || "INR",
    status: p.status,
    needsReview: Boolean(p.needsReview),
    dueVersion: p.dueVersion || 1,
    razorpay: {
      orderId: p.razorpay?.orderId || "",
      paymentId: p.razorpay?.paymentId
        ? isAdmin
          ? p.razorpay.paymentId
          : `pay_***${String(p.razorpay.paymentId).slice(-6)}`
        : "",
      qrId: p.razorpay?.qrId || "",
      qrImageUrl: p.razorpay?.qrImageUrl || "",
      signatureVerified: Boolean(p.razorpay?.signatureVerified),
      method: p.razorpay?.method || "",
      vpaMasked: p.razorpay?.vpaMasked || "",
      amountReceivedPaise: p.razorpay?.amountReceivedPaise || 0,
    },
    cash: {
      confirmedByCustomer: Boolean(p.cash?.confirmedByCustomer),
      confirmedAt: p.cash?.confirmedAt || null,
      disputedAt: p.cash?.disputedAt || null,
      technicianNote: p.cash?.technicianNote || "",
      adminDecisionReason: p.cash?.adminDecisionReason || "",
      // Confirmation code is visible ONLY to customer (never technician!)
      confirmCode:
        isCustomer && ["pending", "verifying"].includes(p.status) && !p.cash?.confirmedByCustomer
          ? p.cash?.confirmCodePlainForCustomer || ""
          : undefined,
    },
    failureReason: p.failureReason || "",
    note: p.note || "",
    expiresAt: p.expiresAt || null,
    refunds: p.refunds || [],
    history: isAdmin || role === "support" ? p.history || [] : undefined,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function resolveNextAction(arg1, arg2, arg3) {
  const isObj = arg1 && typeof arg1 === "object" && "booking" in arg1;
  const booking = isObj ? arg1.booking : arg1;
  const totals = isObj ? arg1.totals : arg2?.totals || arg2 || {};
  const payments = isObj ? arg1.payments || [] : arg3 || [];

  if (!booking) return "none";
  if (booking.status === "cancelled") {
    return (totals.paidPaise || 0) > 0 ? "refund_pending" : "none";
  }
  const pendingApproval = (booking.charges || []).some(
    (c) => c.status === "pending_customer_approval"
  );
  if (pendingApproval) return "approve_charge";
  const pendingCashConfirm = payments.some(
    (p) => p.method === "cash" && ["pending", "verifying"].includes(p.status) && !p.cash?.confirmedByCustomer
  );
  if (pendingCashConfirm) return "confirm_cash";
  const activeVerifying = payments.some(
    (p) => p.method !== "cash" && p.status === "verifying"
  );
  if (activeVerifying) return "verifying_payment";
  if ((totals.duePaise || 0) > 0) return "pay_due";
  if (!booking.finalAmountConfirmedAt && booking.status !== "completed") {
    return "confirm_final_amount";
  }
  return "none";
}

module.exports = {
  toPaise,
  toInr,
  isLegacyBookingWithoutLedger,
  buildBaseChargeLine,
  deriveLegacyBookingSummary,
  calculateTotalsFromLedger,
  ensureBookingBaseCharge,
  recomputeBookingTotals,
  maskVpa,
  maskPaymentForViewer,
  resolveNextAction,
};
