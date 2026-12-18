const express = require("express");
const { z } = require("zod");
const Booking = require("../models/Booking");
const { Payment } = require("../models/Payment");
const auth = require("../middleware/auth");
const { validate, objectIdSchema } = require("../middleware/validate");
const { AppError, asyncHandler } = require("../middleware/resilience");
const {
  isRazorpayConfigured,
  isWebhookConfigured,
  isQrEnabled,
  getPaymentsConfig,
} = require("../config/payments");
const {
  toInr,
  recomputeBookingTotals,
  maskPaymentForViewer,
} = require("../services/bookingLedgerService");
const {
  sha256Hex,
  transitionPaymentStatus,
  emitPaymentRealtime,
  buildBookingPaymentSummary,
  createOnlinePaymentOrder,
  verifyCheckoutPayment,
  recheckPaymentStatus,
  processWebhookEvent,
  verifyPayLinkToken,
} = require("../services/paymentLifecycleService");
const { notifyUser, notifyRoles } = require("../services/notify");
const { recordAudit } = require("../utils/audit");

const router = express.Router();

function assertBookingParticipant(booking, user) {
  const role = String(user?.role || "").toLowerCase();
  if (role === "admin" || role === "support") return true;
  if (role === "technician") {
    const techId = booking.assignedTechnician || booking.technician;
    if (techId && String(techId) === String(user.id)) return true;
  }
  if (role === "customer" || role === "user") {
    if (booking.user && String(booking.user) === String(user.id)) return true;
  }
  throw new AppError(403, "FORBIDDEN", "You do not have permission for this booking payment.");
}

function getConfigPayload() {
  return {
    enabled: isRazorpayConfigured(),
    configured: isRazorpayConfigured(),
    keyId: process.env.RAZORPAY_KEY_ID || "",
    webhookConfigured: isWebhookConfigured(),
    qrEnabled: isQrEnabled(),
    currency: "INR",
    rules: getPaymentsConfig(),
  };
}

// Config endpoints (shared new + legacy path)
router.get("/payments/config", auth, (_req, res) => {
  res.json(getConfigPayload());
});

router.get("/payments/razorpay/config", auth, (_req, res) => {
  res.json(getConfigPayload());
});

// Ledger summary for booking
router.get(
  "/bookings/:id/payment-summary",
  auth,
  validate({ params: z.object({ id: objectIdSchema }) }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findById(req.params.id)
      .select("user technician assignedTechnician status serviceName price paymentMethod paymentStatus paymentVerificationMethod paymentReference paymentVerifiedAt paymentState dueVersion finalAmountConfirmedAt charges totals")
      .lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingParticipant(booking, req.user);

    const summary = await buildBookingPaymentSummary(req.params.id, req.user.role, booking);
    res.json(summary);
  })
);

router.get(
  "/payments/:id",
  auth,
  validate({ params: z.object({ id: objectIdSchema }) }),
  asyncHandler(async (req, res) => {
    const payment = await Payment.findById(req.params.id).lean();
    if (!payment) {
      throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
    }
    const booking = await Booking.findById(payment.booking)
      .select("user technician assignedTechnician")
      .lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingParticipant(booking, req.user);

    const summary = await buildBookingPaymentSummary(payment.booking, req.user.role);
    res.json({
      payment: maskPaymentForViewer(payment, req.user.role),
      bookingSummary: summary,
    });
  })
);

const createOnlineSchema = z
  .object({
    purpose: z.enum(["prepaid", "visit_due", "extra_due"]).optional().default("visit_due"),
    method: z.enum(["online_upi", "online_other"]).optional().default("online_upi"),
    idempotencyKey: z.string().trim().max(120).optional().default(""),
    customAmountPaise: z.number().int().positive().optional(),
    includeQr: z.boolean().optional().default(false),
  })
  .strict();

router.post(
  "/bookings/:id/payments/online",
  auth,
  validate({
    params: z.object({ id: objectIdSchema }),
    body: createOnlineSchema,
  }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findById(req.params.id).select("user technician assignedTechnician").lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingParticipant(booking, req.user);

    const headerKey = String(req.headers["idempotency-key"] || "").trim();
    const idempotencyKey = headerKey || req.body.idempotencyKey || "";
    const originBase = `${req.protocol}://${req.get("host") || ""}`;

    const created = await createOnlinePaymentOrder({
      bookingId: req.params.id,
      actorId: req.user.id,
      actorRole: req.user.role,
      purpose: req.body.purpose,
      method: req.body.method,
      idempotencyKey,
      customAmountPaise: req.body.customAmountPaise ?? null,
      includeQr: req.body.includeQr,
      originBase,
      req,
    });

    res.status(201).json({
      payment: maskPaymentForViewer(created.payment, req.user.role),
      orderId: created.orderId,
      keyId: created.keyId,
      amountPaise: created.payment.amountPaise,
      currency: "INR",
      totals: created.totals,
      payLink: created.payLink || null,
      qrFallbackUsed: Boolean(created.qrFallbackUsed),
      reused: Boolean(created.reused),
    });
  })
);

const verifyOnlineSchema = z
  .object({
    razorpay_order_id: z.string().trim().max(120).optional(), // accepted for SDK compat, ignored during HMAC check (DB wins)
    razorpay_payment_id: z.string().trim().min(3).max(120),
    razorpay_signature: z.string().trim().min(10).max(256),
  })
  .strict();

router.post(
  "/payments/:id/verify",
  auth,
  validate({
    params: z.object({ id: objectIdSchema }),
    body: verifyOnlineSchema,
  }),
  asyncHandler(async (req, res) => {
    const existing = await Payment.findById(req.params.id).select("booking").lean();
    if (!existing) {
      throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment attempt not found.");
    }
    const booking = await Booking.findById(existing.booking).select("user technician assignedTechnician").lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingParticipant(booking, req.user);

    const result = await verifyCheckoutPayment({
      paymentId: req.params.id,
      razorpayPaymentId: req.body.razorpay_payment_id,
      razorpaySignature: req.body.razorpay_signature,
      actorId: req.user.id,
      actorRole: req.user.role,
      req,
    });

    res.json({
      message:
        result.state === "succeeded"
          ? "Payment verified cleanly."
          : result.state === "on_hold"
            ? "Payment flagged for review."
            : "Payment is being verified with Razorpay.",
      state: result.state,
      payment: maskPaymentForViewer(result.payment, req.user.role),
      totals: result.totals,
      booking: result.booking,
    });
  })
);

router.post(
  "/payments/:id/cancel",
  auth,
  validate({
    params: z.object({ id: objectIdSchema }),
    body: z.object({ reason: z.string().trim().max(300).optional().default("Cancelled by user") }).strict(),
  }),
  asyncHandler(async (req, res) => {
    const payment = await Payment.findById(req.params.id);
    if (!payment) {
      throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
    }
    const booking = await Booking.findById(payment.booking).select("user technician assignedTechnician").lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingParticipant(booking, req.user);

    const resTrans = await transitionPaymentStatus({
      paymentId: payment._id,
      fromStatuses: ["created", "pending"],
      toStatus: "cancelled",
      actorId: req.user.id,
      actorRole: req.user.role,
      note: req.body.reason,
      setFields: { failureReason: req.body.reason },
    });
    const summary = await recomputeBookingTotals(payment.booking);
    await emitPaymentRealtime({ bookingId: payment.booking, payment: resTrans.payment || payment, summary });
    res.json({
      message: "Payment attempt cancelled.",
      payment: maskPaymentForViewer(resTrans.payment || payment, req.user.role),
      totals: summary.totals,
    });
  })
);

router.post(
  "/payments/:id/fail",
  auth,
  validate({
    params: z.object({ id: objectIdSchema }),
    body: z.object({ reason: z.string().trim().max(300).optional().default("Payment failed at checkout") }).strict(),
  }),
  asyncHandler(async (req, res) => {
    const payment = await Payment.findById(req.params.id);
    if (!payment) {
      throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
    }
    const booking = await Booking.findById(payment.booking).select("user technician assignedTechnician").lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingParticipant(booking, req.user);

    const resTrans = await transitionPaymentStatus({
      paymentId: payment._id,
      fromStatuses: ["created", "pending"],
      toStatus: "failed",
      actorId: req.user.id,
      actorRole: req.user.role,
      note: req.body.reason,
      setFields: { failureReason: req.body.reason },
    });
    const summary = await recomputeBookingTotals(payment.booking);
    await emitPaymentRealtime({ bookingId: payment.booking, payment: resTrans.payment || payment, summary });
    res.json({
      message: "Payment failure recorded.",
      payment: maskPaymentForViewer(resTrans.payment || payment, req.user.role),
      totals: summary.totals,
    });
  })
);

router.post(
  "/payments/:id/recheck",
  auth,
  validate({ params: z.object({ id: objectIdSchema }) }),
  asyncHandler(async (req, res) => {
    const payment = await Payment.findById(req.params.id).select("booking").lean();
    if (!payment) {
      throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
    }
    const booking = await Booking.findById(payment.booking).select("user technician assignedTechnician").lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingParticipant(booking, req.user);

    const result = await recheckPaymentStatus({
      paymentId: req.params.id,
      actorId: req.user.id,
      actorRole: req.user.role,
      req,
    });
    res.json({
      message: `Current status: ${result.state}.`,
      state: result.state,
      payment: maskPaymentForViewer(result.payment, req.user.role),
      totals: result.totals,
    });
  })
);

// Customer confirm or dispute technician-recorded cash collection
const confirmCashSchema = z
  .object({
    decision: z.enum(["confirm", "dispute"]),
    note: z.string().trim().max(300).optional().default(""),
  })
  .strict();

router.post(
  "/bookings/:id/payments/:paymentId/confirm-cash",
  auth,
  validate({
    params: z.object({ id: objectIdSchema, paymentId: objectIdSchema }),
    body: confirmCashSchema,
  }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    const role = String(req.user.role || "").toLowerCase();
    const isOwner = String(booking.user) === String(req.user.id);
    if (!isOwner && role !== "admin") {
      throw new AppError(403, "FORBIDDEN", "Only the booking customer or admin can confirm cash payment.");
    }

    const payment = await Payment.findOne({ _id: req.params.paymentId, booking: booking._id });
    if (!payment || payment.method !== "cash") {
      throw new AppError(404, "CASH_PAYMENT_NOT_FOUND", "Cash payment entry not found.");
    }

    const now = new Date();
    const isConfirm = req.body.decision === "confirm";
    const resTrans = await transitionPaymentStatus({
      paymentId: payment._id,
      fromStatuses: ["created", "pending", "verifying"],
      toStatus: isConfirm ? "succeeded" : "on_hold",
      actorId: req.user.id,
      actorRole: role,
      note: isConfirm
        ? "Customer confirmed cash payment"
        : `Customer disputed cash entry: ${req.body.note || "Not handed over"}`,
      setFields: isConfirm
        ? {
            "cash.confirmedByCustomer": true,
            "cash.confirmedAt": now,
            needsReview: false,
          }
        : {
            "cash.confirmedByCustomer": false,
            "cash.disputedAt": now,
            needsReview: true,
            failureReason: req.body.note || "Customer disputed cash handover",
          },
    });

    if (!resTrans.updated && !resTrans.alreadyInTarget) {
      throw new AppError(409, "CASH_ALREADY_RESOLVED", "This cash confirmation has already been resolved.");
    }

    const summary = await recomputeBookingTotals(booking._id);
    await emitPaymentRealtime({ bookingId: booking._id, payment: resTrans.payment, summary });

    const techId = booking.assignedTechnician || booking.technician;
    if (techId) {
      await notifyUser({
        recipientId: techId,
        title: isConfirm ? "Cash receipt confirmed by customer" : "Cash payment disputed",
        message: isConfirm
          ? `Customer confirmed ₹${toInr(payment.amountPaise)} cash received.`
          : `Customer disputed ₹${toInr(payment.amountPaise)} cash entry. Support will review.`,
        type: isConfirm ? "payment_succeeded" : "payment_disputed",
        entity: { kind: "booking", id: String(booking._id) },
        deepLink: `#/technician/jobs/${String(booking._id)}`,
      });
    }
    if (!isConfirm) {
      await notifyRoles({
        roles: ["admin", "support"],
        title: "Cash payment disputed",
        message: `Booking #${String(booking._id).slice(-6).toUpperCase()} has a cash confirmation dispute.`,
        type: "payment_alert",
        entity: { kind: "booking", id: String(booking._id) },
        deepLink: "#/admin/payments?status=on_hold",
      });
    }

    await recordAudit({
      req,
      action: isConfirm ? "CASH_CONFIRMED_BY_CUSTOMER" : "CASH_DISPUTED_BY_CUSTOMER",
      entity: "payment",
      entityId: payment._id,
      after: { bookingId: booking._id, amountPaise: payment.amountPaise, note: req.body.note },
    });

    res.json({
      message: isConfirm ? "Cash payment confirmed." : "Dispute logged — our team will assist shortly.",
      payment: maskPaymentForViewer(resTrans.payment, req.user.role),
      totals: summary.totals,
      paymentState: summary.paymentState,
    });
  })
);

// Public signed Pay-Link endpoints (no customer session needed when customer scans tech QR/link)
router.get(
  "/pay-links/:token",
  asyncHandler(async (req, res) => {
    const decoded = verifyPayLinkToken(req.params.token);
    const payment = await Payment.findById(decoded.pid).lean();
    if (!payment || String(payment.booking) !== String(decoded.bid)) {
      throw new AppError(404, "PAY_LINK_NOT_FOUND", "Payment link record not found.");
    }
    if (payment.payLinkTokenHash && payment.payLinkTokenHash !== sha256Hex(req.params.token)) {
      throw new AppError(401, "PAY_LINK_REVOKED", "This payment link has been replaced by a newer link.");
    }

    const booking = await Booking.findById(payment.booking)
      .select("serviceName date time location price status paymentState totals dueVersion")
      .lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }

    res.json({
      payment: maskPaymentForViewer(payment, "customer"),
      booking: {
        id: String(booking._id),
        serviceName: booking.serviceName,
        date: booking.date,
        time: booking.time,
        status: booking.status,
        paymentState: booking.paymentState,
        totals: booking.totals,
      },
      orderId: payment.razorpay?.orderId || "",
      keyId: process.env.RAZORPAY_KEY_ID || "",
      onlineAvailable: isRazorpayConfigured(),
    });
  })
);

router.post(
  "/pay-links/:token/verify",
  validate({ body: verifyOnlineSchema }),
  asyncHandler(async (req, res) => {
    const decoded = verifyPayLinkToken(req.params.token);
    const payment = await Payment.findById(decoded.pid).lean();
    if (!payment || String(payment.booking) !== String(decoded.bid)) {
      throw new AppError(404, "PAY_LINK_NOT_FOUND", "Payment link record not found.");
    }
    if (payment.payLinkTokenHash && payment.payLinkTokenHash !== sha256Hex(req.params.token)) {
      throw new AppError(401, "PAY_LINK_REVOKED", "This payment link is no longer active.");
    }

    const result = await verifyCheckoutPayment({
      paymentId: payment._id,
      razorpayPaymentId: req.body.razorpay_payment_id,
      razorpaySignature: req.body.razorpay_signature,
      actorRole: "customer",
      req,
    });

    res.json({
      message: "Payment verification recorded.",
      state: result.state,
      payment: maskPaymentForViewer(result.payment, "customer"),
      totals: result.totals,
    });
  })
);

router.post(
  "/pay-links/:token/fail",
  validate({ body: z.object({ reason: z.string().trim().max(300).optional().default("Pay link checkout failed") }).strict() }),
  asyncHandler(async (req, res) => {
    const decoded = verifyPayLinkToken(req.params.token);
    const resTrans = await transitionPaymentStatus({
      paymentId: decoded.pid,
      fromStatuses: ["created", "pending"],
      toStatus: "failed",
      actorRole: "customer",
      note: req.body.reason,
      setFields: { failureReason: req.body.reason },
    });
    const summary = await recomputeBookingTotals(decoded.bid);
    await emitPaymentRealtime({ bookingId: decoded.bid, payment: resTrans.payment, summary });
    res.json({ ok: true, state: resTrans.payment?.status || "failed" });
  })
);

// ==================== LEGACY /payments/razorpay/* COMPATIBILITY ====================

router.post(
  "/payments/razorpay/webhook",
  asyncHandler(async (req, res) => {
    const rawBuf = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const result = await processWebhookEvent({
      rawBodyBuffer: rawBuf,
      signature: String(req.headers["x-razorpay-signature"] || ""),
      eventIdHeader: String(req.headers["x-razorpay-event-id"] || ""),
      req,
    });
    res.status(200).json(result);
  })
);

router.post(
  "/payments/razorpay/bookings/:bookingId/order",
  auth,
  validate({ params: z.object({ bookingId: objectIdSchema }) }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findById(req.params.bookingId).select("user technician assignedTechnician").lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingParticipant(booking, req.user);

    const headerKey = String(req.headers["idempotency-key"] || "").trim();
    const created = await createOnlinePaymentOrder({
      bookingId: req.params.bookingId,
      actorId: req.user.id,
      actorRole: req.user.role,
      purpose: "visit_due",
      method: "online_upi",
      idempotencyKey: headerKey,
      req,
    });

    res.json({
      orderId: created.orderId,
      keyId: created.keyId,
      amount: created.payment.amountPaise,
      currency: "INR",
      paymentId: String(created.payment._id),
      bookingId: String(booking._id),
    });
  })
);

router.post(
  "/payments/razorpay/bookings/:bookingId/verify",
  auth,
  validate({
    params: z.object({ bookingId: objectIdSchema }),
    body: verifyOnlineSchema,
  }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findById(req.params.bookingId).select("user technician assignedTechnician").lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingParticipant(booking, req.user);

    // Always resolve against stored orderId / latest pending online payment for this booking
    let payment = null;
    if (req.body.razorpay_order_id) {
      payment = await Payment.findOne({
        booking: booking._id,
        "razorpay.orderId": req.body.razorpay_order_id,
      });
    }
    if (!payment) {
      payment = await Payment.findOne({
        booking: booking._id,
        method: { $in: ["online_upi", "online_other"] },
        status: { $in: ["created", "pending", "verifying"] },
      }).sort({ createdAt: -1 });
    }
    if (!payment) {
      throw new AppError(404, "PAYMENT_NOT_FOUND", "No matching online payment order found for this booking.");
    }

    const result = await verifyCheckoutPayment({
      paymentId: payment._id,
      razorpayPaymentId: req.body.razorpay_payment_id,
      razorpaySignature: req.body.razorpay_signature,
      actorId: req.user.id,
      actorRole: req.user.role,
      req,
    });

    res.json({
      message: "Payment verified successfully.",
      state: result.state,
      payment: maskPaymentForViewer(result.payment, req.user.role),
      booking: result.booking,
    });
  })
);

router.post(
  "/payments/razorpay/bookings/:bookingId/abandon",
  auth,
  validate({
    params: z.object({ bookingId: objectIdSchema }),
    body: z.object({ reason: z.string().trim().max(300).optional() }).strict(),
  }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findById(req.params.bookingId);
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingParticipant(booking, req.user);

    const openPayments = await Payment.find({
      booking: booking._id,
      method: { $in: ["online_upi", "online_other"] },
      status: { $in: ["created", "pending"] },
    });
    for (const p of openPayments) {
      await transitionPaymentStatus({
        paymentId: p._id,
        fromStatuses: ["created", "pending"],
        toStatus: "failed",
        actorId: req.user.id,
        actorRole: req.user.role,
        note: req.body.reason || "Checkout dismissed/abandoned",
        setFields: { failureReason: req.body.reason || "Payment was not completed at checkout." },
      });
    }

    // Legacy checkout-abandon behavior: cancel draft pending unpaid online booking
    if (booking.status === "pending" && booking.paymentStatus !== "paid" && booking.paymentMethod !== "cash") {
      booking.status = "cancelled";
      booking.paymentStatus = "failed";
      booking.cancelReason = req.body.reason || "Online checkout abandoned";
      await booking.save();
    }

    const summary = await recomputeBookingTotals(booking._id);
    await emitPaymentRealtime({ bookingId: booking._id, summary });
    res.json({ abandoned: true, bookingId: String(booking._id) });
  })
);

module.exports = router;
