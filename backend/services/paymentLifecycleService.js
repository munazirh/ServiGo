const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const Booking = require("../models/Booking");
const Customer = require("../models/Customer");
const { Payment, canTransitionPayment } = require("../models/Payment");
const WebhookEvent = require("../models/WebhookEvent");
const { logger } = require("../config/logger");
const { AppError } = require("../middleware/resilience");
const {
  isRazorpayConfigured,
  isWebhookConfigured,
  isQrEnabled,
  getPaymentLinkSecret,
  getPaymentsConfig,
} = require("../config/payments");
const {
  toInr,
  ensureBookingBaseCharge,
  recomputeBookingTotals,
  maskVpa,
  maskPaymentForViewer,
  resolveNextAction,
} = require("./bookingLedgerService");
const razorpayGateway = require("./razorpayGateway");
const { notifyUser, notifyRoles, safeEmit } = require("./notify");
const { sendPaymentReceiptEmail } = require("./mailer");
const { recordAudit } = require("../utils/audit");

let reconcileIntervalHandle = null;
let reconcileRunning = false;

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function generateFourDigitCashCode() {
  return String(crypto.randomInt(0, 10000)).padStart(4, "0");
}

async function transitionPaymentStatus({
  paymentId,
  fromStatuses,
  toStatus,
  actorId = null,
  actorRole = "system",
  note = "",
  setFields = {},
}) {
  const existing = await Payment.findById(paymentId);
  if (!existing) {
    return { updated: false, notFound: true, payment: null };
  }
  if (existing.status === toStatus) {
    return { updated: false, alreadyInTarget: true, payment: existing };
  }

  const candidateFroms = Array.isArray(fromStatuses) && fromStatuses.length > 0
    ? fromStatuses.filter((s) => canTransitionPayment(s, toStatus))
    : [existing.status].filter((s) => canTransitionPayment(s, toStatus));

  if (!candidateFroms.includes(existing.status) || !canTransitionPayment(existing.status, toStatus)) {
    return {
      updated: false,
      invalidTransition: true,
      fromStatus: existing.status,
      toStatus,
      payment: existing,
    };
  }

  const updated = await Payment.findOneAndUpdate(
    { _id: paymentId, status: { $in: candidateFroms } },
    {
      $set: {
        ...setFields,
        status: toStatus,
      },
      $push: {
        history: {
          from: existing.status,
          to: toStatus,
          at: new Date(),
          actorId: actorId || null,
          actorRole: actorRole || "system",
          note: String(note || "").slice(0, 300),
        },
      },
    },
    { new: true }
  );

  if (!updated) {
    const fresh = await Payment.findById(paymentId);
    return {
      updated: false,
      conflict: true,
      alreadyInTarget: fresh?.status === toStatus,
      payment: fresh,
    };
  }

  return { updated: true, payment: updated, previousStatus: existing.status };
}

async function emitPaymentRealtime({
  bookingId,
  payment = null,
  eventType = "payment:updated",
  summary = null,
  extra = {},
}) {
  try {
    const booking = await Booking.findById(bookingId)
      .select("user technician assignedTechnician serviceName price status paymentState totals dueVersion paymentStatus")
      .lean();
    if (!booking) return;

    const payload = {
      bookingId: String(booking._id),
      status: booking.status,
      paymentState: booking.paymentState,
      paymentStatus: booking.paymentStatus,
      totals: summary?.totals || booking.totals,
      dueVersion: booking.dueVersion || 1,
      payment: payment ? maskPaymentForViewer(payment, "customer") : undefined,
      ...extra,
    };

    const staffPayload = {
      ...payload,
      payment: payment ? maskPaymentForViewer(payment, "admin") : undefined,
    };

    if (booking.user) {
      safeEmit(`user:${String(booking.user)}`, eventType, payload);
    }
    const assignedTechId = booking.technician || booking.assignedTechnician;
    if (assignedTechId) {
      safeEmit(`user:${String(assignedTechId)}`, eventType, payload);
    }
    safeEmit("role:admin", eventType, staffPayload);
    safeEmit("role:support", eventType, staffPayload);
  } catch (err) {
    logger.warn({ bookingId: String(bookingId), err: err?.message }, "emitPaymentRealtime failed cleanly");
  }
}

async function sendReceiptNonFatal({ booking, payment }) {
  try {
    if (!booking?.user || !payment || payment.status !== "succeeded") return;
    const customer = await Customer.findById(booking.user).select("name email").lean();
    if (!customer?.email) return;
    await sendPaymentReceiptEmail({
      to: customer.email,
      name: customer.name,
      bookingId: String(booking._id),
      serviceName: booking.serviceName,
      amountInr: toInr(payment.amountPaise),
      methodLabel:
        payment.method === "cash"
          ? "Cash on Visit"
          : payment.method === "manual"
            ? "Manual Verified"
            : "Online (Razorpay)",
      paymentRef: payment.razorpay?.paymentId || payment._id.toString().slice(-6).toUpperCase(),
    });
  } catch (err) {
    logger.warn({ err: err?.message }, "Receipt notification email skipped");
  }
}

async function buildBookingPaymentSummary(bookingId, viewerRole = "customer", preloadedBooking = null) {
  const [booking, payments] = await Promise.all([
    preloadedBooking
      ? Promise.resolve(preloadedBooking)
      : Booking.findById(bookingId)
          .select("user technician status serviceName price paymentMethod paymentStatus paymentVerificationMethod paymentReference paymentVerifiedAt paymentState dueVersion finalAmountConfirmedAt charges totals")
          .lean(),
    Payment.find({ booking: bookingId }).sort({ createdAt: -1 }).lean(),
  ]);
  if (!booking) return null;
  const { calculateTotalsFromLedger } = require("./bookingLedgerService");
  const computed = calculateTotalsFromLedger(booking, payments);
  const maskedPayments = payments.map((p) => maskPaymentForViewer(p, viewerRole));

  const nextAction = resolveNextAction({
    booking,
    totals: computed.totals,
    payments,
    viewerRole,
  });

  const cfg = getPaymentsConfig();
  return {
    bookingId: String(booking._id),
    status: booking.status,
    paymentMethod: booking.paymentMethod,
    paymentStatus: booking.paymentStatus,
    paymentVerificationMethod: booking.paymentVerificationMethod || "none",
    paymentReference: booking.paymentReference || "",
    paymentVerifiedAt: booking.paymentVerifiedAt || null,
    paymentState: computed.paymentState,
    dueVersion: booking.dueVersion || 1,
    isLegacy: computed.isLegacy,
    finalAmountConfirmedAt: booking.finalAmountConfirmedAt || null,
    charges: (Array.isArray(booking.charges) && booking.charges.length > 0
      ? booking.charges
      : computed.totals.payablePaise > 0
        ? [
            {
              chargeId: "legacy-base",
              type: "base_service",
              name: booking.serviceName,
              amountPaise: computed.totals.basePaise,
              status: "applied",
              addedBy: { role: "system", name: "Quote" },
            },
          ]
      : []
    ),
    totals: computed.totals,
    payments: maskedPayments,
    nextAction,
    onlineAvailable: isRazorpayConfigured(),
    qrEnabled: isQrEnabled(),
    cashCodeEnabled: cfg.cashCodeEnabled,
    requirePaidBeforeComplete: cfg.requirePaidBeforeComplete,
  };
}

async function buildPayLinkPayload({ bookingId, payment, originBase = "" }) {
  const cfg = getPaymentsConfig();
  const expMinutes = cfg.payLinkTtlMinutes;
  const expiresAt = new Date(Date.now() + expMinutes * 60 * 1000);
  const secret = getPaymentLinkSecret();
  if (!secret) {
    throw new AppError(500, "PAYMENT_LINK_SECRET_MISSING", "Payment link signing secret is unavailable.");
  }
  const token = jwt.sign(
    {
      typ: "servigo_pay_link",
      pid: String(payment._id),
      bid: String(bookingId),
      dv: payment.dueVersion || 1,
    },
    secret,
    { expiresIn: `${expMinutes}m` }
  );
  const tokenHash = sha256Hex(token);
  await Payment.updateOne(
    { _id: payment._id },
    { $set: { payLinkTokenHash: tokenHash, payLinkExpiresAt: expiresAt } }
  );
  const cleanOrigin = String(originBase || process.env.FRONTEND_URL || "").replace(/\/+$/, "");
  const payUrl = cleanOrigin ? `${cleanOrigin}/#/pay/${token}` : `#/pay/${token}`;
  const qrDataUrl = await razorpayGateway.renderPayLinkQrDataUrl(payUrl);
  return { token, payUrl, qrDataUrl, expiresAt };
}

function verifyPayLinkToken(token) {
  const secret = getPaymentLinkSecret();
  if (!secret) {
    throw new AppError(500, "PAYMENT_LINK_SECRET_MISSING", "Payment link signing secret unavailable.");
  }
  try {
    const decoded = jwt.verify(String(token || "").trim(), secret);
    if (decoded?.typ !== "servigo_pay_link" || !decoded?.pid || !decoded?.bid) {
      throw new AppError(400, "INVALID_PAY_LINK", "This payment link is invalid.");
    }
    return decoded;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(401, "PAY_LINK_EXPIRED", "This payment link has expired. Ask the technician to generate a new link.");
  }
}

async function createOnlinePaymentOrder({
  bookingId,
  actorId,
  actorRole = "customer",
  purpose = "visit_due",
  method = "online_upi",
  idempotencyKey = "",
  customAmountPaise = null,
  includeQr = false,
  originBase = "",
  req = null,
}) {
  if (!isRazorpayConfigured()) {
    throw new AppError(
      503,
      "ONLINE_PAYMENT_DISABLED",
      "Online payment is not available right now. Please pay cash on visit."
    );
  }

  let booking = await Booking.findById(bookingId);
  if (!booking) {
    throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
  }
  if (booking.status === "cancelled") {
    throw new AppError(409, "BOOKING_CANCELLED", "Cannot start online payment for a cancelled booking.");
  }

  booking = await ensureBookingBaseCharge(booking);
  const recomputed = await recomputeBookingTotals(booking._id);
  const duePaise = recomputed.totals.duePaise;

  const cleanKey = String(idempotencyKey || "").trim();
  if (cleanKey) {
    const existingByKey = await Payment.findOne({ idempotencyKey: cleanKey });
    if (existingByKey) {
      if (existingByKey.status === "succeeded") {
        return {
          payment: existingByKey,
          booking: recomputed.booking,
          totals: recomputed.totals,
          orderId: existingByKey.razorpay?.orderId || "",
          keyId: process.env.RAZORPAY_KEY_ID || "",
          reused: true,
        };
      }
      if (
        (existingByKey.status === "created" || existingByKey.status === "pending" || existingByKey.status === "verifying") &&
        (existingByKey.dueVersion || 1) === (recomputed.booking.dueVersion || 1)
      ) {
        let payLink = null;
        if (includeQr) {
          payLink = await buildPayLinkPayload({
            bookingId: booking._id,
            payment: existingByKey,
            originBase,
          });
        }
        return {
          payment: existingByKey,
          booking: recomputed.booking,
          totals: recomputed.totals,
          orderId: existingByKey.razorpay?.orderId || "",
          keyId: process.env.RAZORPAY_KEY_ID || "",
          payLink,
          reused: true,
        };
      }
    }
  }

  if (duePaise <= 0) {
    throw new AppError(409, "NO_DUE_REMAINING", "This booking has no remaining payable due.");
  }

  let targetAmountPaise = duePaise;
  if (customAmountPaise !== null && customAmountPaise !== undefined && actorRole === "admin") {
    const parsedCustom = Math.round(Number(customAmountPaise));
    if (!Number.isInteger(parsedCustom) || parsedCustom <= 0 || parsedCustom > duePaise) {
      throw new AppError(400, "INVALID_PAYMENT_AMOUNT", "Custom online amount must be between ₹1 and due total.");
    }
    targetAmountPaise = parsedCustom;
  }

  // Supersede older stale created/pending online attempts for the same booking
  const openAttempts = await Payment.find({
    booking: booking._id,
    method: { $in: ["online_upi", "online_other"] },
    status: { $in: ["created", "pending"] },
  }).select("_id");

  for (const oldAttempt of openAttempts) {
    await transitionPaymentStatus({
      paymentId: oldAttempt._id,
      fromStatuses: ["created", "pending"],
      toStatus: "superseded",
      actorId,
      actorRole,
      note: "Replaced by newer payment attempt",
    });
  }

  const cfg = getPaymentsConfig();
  const expiresAt = new Date(Date.now() + cfg.orderExpiresMinutes * 60 * 1000);
  const createdPayment = await Payment.create({
    booking: booking._id,
    customer: booking.user,
    collectedBy: actorId || booking.user,
    collectedByRole: actorRole,
    purpose,
    method: method === "online_other" ? "online_other" : "online_upi",
    amountPaise: targetAmountPaise,
    currency: "INR",
    status: "created",
    dueVersion: recomputed.booking.dueVersion || 1,
    idempotencyKey: cleanKey || undefined,
    expiresAt,
    history: [
      {
        from: "",
        to: "created",
        at: new Date(),
        actorId: actorId || null,
        actorRole,
        note: "Initiated online payment",
      },
    ],
  });

  let rpOrder;
  try {
    rpOrder = await razorpayGateway.createOrder({
      amountPaise: targetAmountPaise,
      currency: "INR",
      receipt: createdPayment._id.toString(),
      notes: {
        bookingId: String(booking._id),
        paymentId: String(createdPayment._id),
        purpose,
        dueVersion: String(recomputed.booking.dueVersion || 1),
      },
    });
  } catch (err) {
    await transitionPaymentStatus({
      paymentId: createdPayment._id,
      fromStatuses: ["created"],
      toStatus: "failed",
      actorId,
      actorRole,
      note: err?.message || "Order creation failed",
      setFields: { failureReason: err?.message || "Gateway order error" },
    });
    throw err;
  }

  let qrResult = { ok: false };
  if (includeQr && isQrEnabled()) {
    qrResult = await razorpayGateway.createUpiQr({
      amountPaise: targetAmountPaise,
      name: `ServiGo ${booking.serviceName}`,
      description: `Booking #${String(booking._id).slice(-6).toUpperCase()}`,
      closeByUnix: Math.floor(expiresAt.getTime() / 1000),
      notes: {
        bookingId: String(booking._id),
        paymentId: String(createdPayment._id),
      },
    });
  }

  const transitioned = await transitionPaymentStatus({
    paymentId: createdPayment._id,
    fromStatuses: ["created"],
    toStatus: "pending",
    actorId,
    actorRole,
    note: "Razorpay order ready",
    setFields: {
      "razorpay.orderId": rpOrder.id,
      ...(qrResult.ok && qrResult.qr
        ? {
            "razorpay.qrId": qrResult.qr.id || undefined,
            "razorpay.qrImageUrl": qrResult.qr.image_url || "",
          }
        : {}),
    },
  });

  const activePayment = transitioned.payment || createdPayment;
  let payLink = null;
  if (includeQr) {
    payLink = await buildPayLinkPayload({
      bookingId: booking._id,
      payment: activePayment,
      originBase,
    });
  }

  await recomputeBookingTotals(booking._id);
  await emitPaymentRealtime({
    bookingId: booking._id,
    payment: activePayment,
    eventType: "payment:updated",
  });
  await recordAudit({
    req,
    action: "PAYMENT_ONLINE_INITIATED",
    entity: "payment",
    entityId: activePayment._id,
    after: { bookingId: booking._id, amountPaise: targetAmountPaise, orderId: rpOrder.id },
  });

  return {
    payment: activePayment,
    booking: recomputed.booking,
    totals: recomputed.totals,
    orderId: rpOrder.id,
    keyId: process.env.RAZORPAY_KEY_ID || "",
    qrFallbackUsed: includeQr && (!isQrEnabled() || !qrResult.ok),
    qrFallbackReason: qrResult.reason || "",
    payLink,
    reused: false,
  };
}

async function applyVerifiedGatewayPayment({
  payment,
  rpPayment,
  actorId = null,
  actorRole = "system",
  sourceNote = "Verified with Razorpay",
  req = null,
}) {
  if (!payment || !rpPayment) return { payment, changed: false };

  const expectedOrderId = payment.razorpay?.orderId;
  const rpOrderId = rpPayment.order_id;
  const rpCurrency = String(rpPayment.currency || "").toUpperCase();
  const rpAmountPaise = Number(rpPayment.amount || 0);
  const rpStatus = String(rpPayment.status || "").toLowerCase();

  // Verify order, currency & amount match strictly against OUR DB expectation
  if (
    (expectedOrderId && rpOrderId && rpOrderId !== expectedOrderId) ||
    rpCurrency !== "INR" ||
    rpAmountPaise !== payment.amountPaise
  ) {
    const res = await transitionPaymentStatus({
      paymentId: payment._id,
      fromStatuses: ["created", "pending", "verifying"],
      toStatus: "on_hold",
      actorId,
      actorRole,
      note: "Gateway amount/currency/order mismatch — flagged for review",
      setFields: {
        needsReview: true,
        failureReason: `Mismatch: expected ${payment.amountPaise} INR, received ${rpAmountPaise} ${rpCurrency}`,
        "razorpay.paymentId": rpPayment.id || payment.razorpay?.paymentId,
        "razorpay.amountReceivedPaise": rpAmountPaise,
      },
    });
    const summary = await recomputeBookingTotals(payment.booking);
    await emitPaymentRealtime({ bookingId: payment.booking, payment: res.payment, summary });
    await notifyRoles({
      roles: ["admin"],
      title: "Payment requires review",
      message: `Amount/currency mismatch detected on booking #${String(payment.booking).slice(-6).toUpperCase()}.`,
      type: "payment_alert",
      entity: { kind: "booking", id: String(payment.booking) },
      deepLink: `#/admin/payments?status=on_hold`,
    });
    return { payment: res.payment, changed: res.updated, mismatch: true };
  }

  if (rpStatus === "captured") {
    const res = await transitionPaymentStatus({
      paymentId: payment._id,
      fromStatuses: ["created", "pending", "verifying", "on_hold", "failed", "cancelled", "superseded"],
      toStatus: "succeeded",
      actorId,
      actorRole,
      note: sourceNote,
      setFields: {
        needsReview: false,
        failureReason: "",
        "razorpay.paymentId": rpPayment.id,
        "razorpay.signatureVerified": true,
        "razorpay.method": String(rpPayment.method || ""),
        "razorpay.vpaMasked": maskVpa(rpPayment.vpa || ""),
        "razorpay.amountReceivedPaise": rpAmountPaise,
      },
    });

    if (res.updated) {
      const summary = await recomputeBookingTotals(payment.booking);
      await emitPaymentRealtime({
        bookingId: payment.booking,
        payment: res.payment,
        summary,
        eventType: "payment:updated",
      });
      await sendReceiptNonFatal({ booking: summary.booking, payment: res.payment });
      await notifyUser({
        recipientId: summary.booking.user,
        title: "Payment confirmed",
        message: `₹${toInr(payment.amountPaise)} received for ${summary.booking.serviceName}.`,
        type: "payment_succeeded",
        entity: { kind: "booking", id: String(payment.booking) },
        deepLink: `#/customer/bookings/${String(payment.booking)}`,
      });
      await recordAudit({
        req,
        action: "PAYMENT_SUCCEEDED",
        entity: "payment",
        entityId: payment._id,
        after: {
          bookingId: payment.booking,
          amountPaise: payment.amountPaise,
          method: payment.method,
          razorpayPaymentId: rpPayment.id,
        },
      });
    }
    return { payment: res.payment, changed: res.updated, status: "succeeded" };
  }

  if (rpStatus === "failed") {
    if (payment.status === "succeeded" || payment.status === "refunded") {
      return { payment, changed: false, status: payment.status };
    }
    const reason =
      rpPayment.error_description ||
      rpPayment.error_reason ||
      "Payment was declined or failed at the bank.";
    const res = await transitionPaymentStatus({
      paymentId: payment._id,
      fromStatuses: ["created", "pending", "verifying", "on_hold"],
      toStatus: "failed",
      actorId,
      actorRole,
      note: reason,
      setFields: {
        failureReason: reason,
        "razorpay.paymentId": rpPayment.id || payment.razorpay?.paymentId,
      },
    });
    const summary = await recomputeBookingTotals(payment.booking);
    await emitPaymentRealtime({ bookingId: payment.booking, payment: res.payment, summary });
    return { payment: res.payment, changed: res.updated, status: "failed" };
  }

  // Authorized / pending capture -> stay in verifying
  const res = await transitionPaymentStatus({
    paymentId: payment._id,
    fromStatuses: ["created", "pending"],
    toStatus: "verifying",
    actorId,
    actorRole,
    note: "Awaiting Razorpay capture confirmation",
    setFields: {
      "razorpay.paymentId": rpPayment.id || payment.razorpay?.paymentId,
      "razorpay.signatureVerified": true,
    },
  });
  const summary = await recomputeBookingTotals(payment.booking);
  await emitPaymentRealtime({ bookingId: payment.booking, payment: res.payment, summary });
  return { payment: res.payment, changed: res.updated, status: "verifying" };
}

async function verifyCheckoutPayment({
  paymentId,
  razorpayPaymentId,
  razorpaySignature,
  actorId = null,
  actorRole = "customer",
  req = null,
}) {
  const payment = await Payment.findById(paymentId);
  if (!payment) {
    throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment attempt not found.");
  }

  if (payment.status === "succeeded") {
    const summary = await recomputeBookingTotals(payment.booking);
    return { payment, booking: summary.booking, totals: summary.totals, state: "succeeded", idempotent: true };
  }

  const storedOrderId = payment.razorpay?.orderId;
  if (!storedOrderId) {
    throw new AppError(409, "ORDER_NOT_CREATED", "Payment has no stored Razorpay order.");
  }

  const sigValid = razorpayGateway.verifyCheckoutSignature({
    storedOrderId,
    paymentId: razorpayPaymentId,
    signature: razorpaySignature,
  });

  if (!sigValid) {
    throw new AppError(
      400,
      "INVALID_PAYMENT_SIGNATURE",
      "Payment verification signature did not match."
    );
  }

  // Move to verifying immediately after signature passes; NEVER succeeded until server fetch confirms captured
  const verifyingRes = await transitionPaymentStatus({
    paymentId: payment._id,
    fromStatuses: ["created", "pending"],
    toStatus: "verifying",
    actorId,
    actorRole,
    note: "Checkout signature verified; checking gateway capture status",
    setFields: {
      "razorpay.paymentId": String(razorpayPaymentId),
      "razorpay.signatureVerified": true,
    },
  });
  await emitPaymentRealtime({ bookingId: payment.booking, payment: verifyingRes.payment });

  let rpPayment;
  try {
    rpPayment = await razorpayGateway.fetchPayment(razorpayPaymentId);
  } catch (err) {
    // Gateway timed out / unavailable -> keep verifying cleanly so Hold UI + reconciliation handle it
    logger.warn({ paymentId: String(payment._id), err: err?.message }, "fetchPayment deferred to reconciliation");
    const summary = await recomputeBookingTotals(payment.booking);
    return {
      payment: verifyingRes.payment,
      booking: summary.booking,
      totals: summary.totals,
      state: "verifying",
      deferred: true,
    };
  }

  const applied = await applyVerifiedGatewayPayment({
    payment: verifyingRes.payment,
    rpPayment,
    actorId,
    actorRole,
    sourceNote: "Checkout verification + Razorpay payment fetch confirmed",
    req,
  });
  const summary = await recomputeBookingTotals(payment.booking);
  return {
    payment: applied.payment,
    booking: summary.booking,
    totals: summary.totals,
    state: applied.payment?.status || "verifying",
  };
}

async function recheckPaymentStatus({
  paymentId,
  actorId = null,
  actorRole = "system",
  req = null,
}) {
  const payment = await Payment.findById(paymentId);
  if (!payment) {
    throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment attempt not found.");
  }
  if (payment.method === "cash" || payment.method === "manual") {
    const summary = await recomputeBookingTotals(payment.booking);
    return { payment, totals: summary.totals, booking: summary.booking, state: payment.status };
  }
  if (!isRazorpayConfigured()) {
    throw new AppError(503, "ONLINE_PAYMENT_DISABLED", "Online gateway unavailable.");
  }

  await Payment.updateOne(
    { _id: payment._id },
    { $set: { lastReconciledAt: new Date() }, $inc: { reconcileAttempts: 1 } }
  );

  let candidate = null;
  if (payment.razorpay?.paymentId) {
    candidate = await razorpayGateway.fetchPayment(payment.razorpay.paymentId);
  } else if (payment.razorpay?.orderId) {
    const listResp = await razorpayGateway.fetchOrderPayments(payment.razorpay.orderId);
    const items = Array.isArray(listResp?.items) ? listResp.items : Array.isArray(listResp) ? listResp : [];
    candidate =
      items.find((x) => x.status === "captured") ||
      items.find((x) => x.status === "authorized") ||
      items[0] ||
      null;
  }

  if (!candidate) {
    const summary = await recomputeBookingTotals(payment.booking);
    return { payment, totals: summary.totals, booking: summary.booking, state: payment.status };
  }

  const applied = await applyVerifiedGatewayPayment({
    payment,
    rpPayment: candidate,
    actorId,
    actorRole,
    sourceNote: "Re-checked with Razorpay API",
    req,
  });
  const summary = await recomputeBookingTotals(payment.booking);
  return {
    payment: applied.payment,
    totals: summary.totals,
    booking: summary.booking,
    state: applied.payment?.status || payment.status,
  };
}

async function processWebhookEvent({ rawBodyBuffer, signature, eventIdHeader, req = null }) {
  if (!isWebhookConfigured()) {
    throw new AppError(503, "WEBHOOK_NOT_CONFIGURED", "Razorpay webhook secret is not configured.");
  }

  const validSig = razorpayGateway.verifyWebhookSignature({
    rawBody: rawBodyBuffer,
    signature,
  });
  if (!validSig) {
    throw new AppError(400, "INVALID_WEBHOOK_SIGNATURE", "Invalid Razorpay webhook signature.");
  }

  let payload;
  try {
    payload = JSON.parse(rawBodyBuffer.toString("utf8"));
  } catch {
    throw new AppError(400, "INVALID_WEBHOOK_PAYLOAD", "Malformed webhook JSON body.");
  }

  const eventType = String(payload?.event || "unknown");
  const payloadEntityId =
    payload?.payload?.payment?.entity?.id ||
    payload?.payload?.refund?.entity?.id ||
    payload?.payload?.order?.entity?.id ||
    "";
  const eventId = String(eventIdHeader || "").trim() || (payloadEntityId ? `${eventType}:${payloadEntityId}` : sha256Hex(rawBodyBuffer));
  const payloadHash = sha256Hex(rawBodyBuffer);

  let eventDoc;
  try {
    eventDoc = await WebhookEvent.create({
      eventId,
      type: eventType,
      status: "received",
      payloadHash,
      expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return { ok: true, duplicate: true, eventId };
    }
    throw err;
  }

  try {
    if (eventType === "payment.captured" || eventType === "payment.failed" || eventType === "qr_code.credited") {
      const rpPayment = payload?.payload?.payment?.entity;
      const orderId = rpPayment?.order_id;
      const qrId = payload?.payload?.qr_code?.entity?.id;
      const notePaymentId = rpPayment?.notes?.paymentId;

      let payment = null;
      if (orderId) payment = await Payment.findOne({ "razorpay.orderId": orderId });
      if (!payment && qrId) payment = await Payment.findOne({ "razorpay.qrId": qrId });
      if (!payment && notePaymentId) payment = await Payment.findById(notePaymentId).catch(() => null);

      if (!payment) {
        await WebhookEvent.updateOne({ _id: eventDoc._id }, { $set: { status: "ignored", processedAt: new Date() } });
        return { ok: true, ignored: true, reason: "ORPHAN_ORDER" };
      }

      await applyVerifiedGatewayPayment({
        payment,
        rpPayment,
        actorRole: "system",
        sourceNote: `Webhook ${eventType} confirmed`,
        req,
      });
    } else if (eventType === "order.paid") {
      const rpOrder = payload?.payload?.order?.entity;
      const rpPayment = payload?.payload?.payment?.entity;
      let payment = rpOrder?.id ? await Payment.findOne({ "razorpay.orderId": rpOrder.id }) : null;
      if (!payment && rpOrder?.notes?.paymentId) {
        payment = await Payment.findById(rpOrder.notes.paymentId).catch(() => null);
      }
      if (payment && rpPayment) {
        await applyVerifiedGatewayPayment({
          payment,
          rpPayment,
          actorRole: "system",
          sourceNote: "Webhook order.paid confirmed",
          req,
        });
      }
    } else if (eventType === "refund.processed" || eventType === "refund.created") {
      const rpRefund = payload?.payload?.refund?.entity;
      if (rpRefund?.payment_id) {
        const payment = await Payment.findOne({ "razorpay.paymentId": rpRefund.payment_id });
        if (payment) {
          const existingIdx = (payment.refunds || []).findIndex(
            (r) => r.razorpayRefundId && r.razorpayRefundId === rpRefund.id
          );
          if (existingIdx >= 0) {
            payment.refunds[existingIdx].status = rpRefund.status === "processed" ? "processed" : "pending";
          } else {
            payment.refunds.push({
              amountPaise: Number(rpRefund.amount || 0),
              razorpayRefundId: rpRefund.id,
              reason: rpRefund.notes?.reason || "Razorpay refund webhook",
              method: "razorpay",
              status: rpRefund.status === "processed" ? "processed" : "pending",
              createdAt: new Date(),
            });
          }
          await payment.save();
          const totalRefunded = payment.refunds
            .filter((r) => r.status !== "failed")
            .reduce((sum, r) => sum + Number(r.amountPaise || 0), 0);
          const nextStatus = totalRefunded >= payment.amountPaise ? "refunded" : "partially_refunded";
          await transitionPaymentStatus({
            paymentId: payment._id,
            fromStatuses: ["succeeded", "refund_pending", "partially_refunded"],
            toStatus: nextStatus,
            actorRole: "system",
            note: `Webhook ${eventType} processed`,
          });
          const summary = await recomputeBookingTotals(payment.booking);
          await emitPaymentRealtime({ bookingId: payment.booking, payment, summary });
        }
      }
    }

    await WebhookEvent.updateOne(
      { _id: eventDoc._id },
      { $set: { status: "processed", processedAt: new Date() } }
    );
    return { ok: true, eventId, type: eventType };
  } catch (err) {
    await WebhookEvent.updateOne(
      { _id: eventDoc._id },
      { $set: { status: "failed", errorMessage: String(err?.message || "").slice(0, 300), processedAt: new Date() } }
    );
    throw err;
  }
}

async function issueRefund({ paymentId, amountPaise, reason, actorId, actorRole = "admin", req = null }) {
  const payment = await Payment.findById(paymentId);
  if (!payment) {
    throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
  }
  if (!["succeeded", "partially_refunded", "refund_pending"].includes(payment.status)) {
    throw new AppError(409, "PAYMENT_NOT_REFUNDABLE", "Only succeeded payments can be refunded.");
  }

  const alreadyRefunded = (payment.refunds || [])
    .filter((r) => r.status !== "failed")
    .reduce((sum, r) => sum + Number(r.amountPaise || 0), 0);
  const refundable = payment.amountPaise - alreadyRefunded;
  const targetPaise = amountPaise ? Math.round(Number(amountPaise)) : refundable;
  if (!Number.isInteger(targetPaise) || targetPaise <= 0 || targetPaise > refundable) {
    throw new AppError(400, "INVALID_REFUND_AMOUNT", `Refund amount must be between ₹1 and ₹${toInr(refundable)}.`);
  }

  let rpRefund = null;
  let refundMethod = payment.method === "cash" ? "cash" : payment.method === "manual" ? "manual" : "razorpay";
  if (refundMethod === "razorpay" && payment.razorpay?.paymentId && isRazorpayConfigured()) {
    rpRefund = await razorpayGateway.createRefund({
      paymentId: payment.razorpay.paymentId,
      amountPaise: targetPaise,
      notes: { reason: String(reason || "Admin refund").slice(0, 120), bookingId: String(payment.booking) },
    });
  }

  payment.refunds.push({
    amountPaise: targetPaise,
    razorpayRefundId: rpRefund?.id || "",
    reason: String(reason || "Admin refund").trim(),
    method: refundMethod,
    by: actorId || null,
    status: rpRefund?.status === "pending" ? "pending" : "processed",
    createdAt: new Date(),
  });
  await payment.save();

  const totalAfter = alreadyRefunded + targetPaise;
  const targetStatus = totalAfter >= payment.amountPaise ? "refunded" : "partially_refunded";
  const trans = await transitionPaymentStatus({
    paymentId: payment._id,
    fromStatuses: ["succeeded", "partially_refunded", "refund_pending"],
    toStatus: targetStatus,
    actorId,
    actorRole,
    note: `Refund ₹${toInr(targetPaise)}: ${reason}`,
  });

  const summary = await recomputeBookingTotals(payment.booking);
  await emitPaymentRealtime({ bookingId: payment.booking, payment: trans.payment || payment, summary });
  await notifyUser({
    recipientId: summary.booking.user,
    title: "Refund processed",
    message: `₹${toInr(targetPaise)} refund processed for ${summary.booking.serviceName}.`,
    type: "payment_refunded",
    entity: { kind: "booking", id: String(payment.booking) },
    deepLink: `#/customer/bookings/${String(payment.booking)}`,
  });
  await recordAudit({
    req,
    action: "PAYMENT_REFUNDED",
    entity: "payment",
    entityId: payment._id,
    after: {
      bookingId: payment.booking,
      refundPaise: targetPaise,
      reason,
      razorpayRefundId: rpRefund?.id || "",
    },
  });

  return { payment: trans.payment || payment, booking: summary.booking, totals: summary.totals };
}

async function reconcileStalePayments({ limit = 20 } = {}) {
  if (!isRazorpayConfigured() || reconcileRunning) return { checked: 0, skipped: true };
  reconcileRunning = true;
  const cfg = getPaymentsConfig();
  const now = new Date();
  const staleBefore = new Date(now.getTime() - cfg.reconcileStaleSeconds * 1000);
  const maxAgeCutoff = new Date(now.getTime() - cfg.reconcileMaxAgeHours * 60 * 60 * 1000);
  const leaseUntil = new Date(now.getTime() + 45 * 1000);

  let checked = 0;
  let transitioned = 0;
  try {
    // Flag payments older than max age as needsReview rather than looping forever
    await Payment.updateMany(
      {
        method: { $in: ["online_upi", "online_other"] },
        status: { $in: ["pending", "verifying"] },
        createdAt: { $lt: maxAgeCutoff },
        needsReview: { $ne: true },
      },
      { $set: { needsReview: true } }
    );

    for (let i = 0; i < limit; i += 1) {
      const claimed = await Payment.findOneAndUpdate(
        {
          method: { $in: ["online_upi", "online_other"] },
          status: { $in: ["pending", "verifying", "on_hold"] },
          createdAt: { $gte: maxAgeCutoff },
          updatedAt: { $lte: staleBefore },
          needsReview: { $ne: true },
          "razorpay.orderId": { $exists: true, $ne: "" },
          $or: [{ reconcileLeaseUntil: null }, { reconcileLeaseUntil: { $lt: now } }],
        },
        {
          $set: { reconcileLeaseUntil: leaseUntil },
        },
        { sort: { updatedAt: 1 }, new: true }
      );
      if (!claimed) break;
      checked += 1;
      try {
        const res = await recheckPaymentStatus({ paymentId: claimed._id, actorRole: "system" });
        if (res.state !== claimed.status) transitioned += 1;
      } catch (err) {
        logger.warn({ paymentId: String(claimed._id), err: err?.message }, "Reconciliation attempt failed");
      } finally {
        await Payment.updateOne({ _id: claimed._id }, { $set: { reconcileLeaseUntil: null } }).catch(() => {});
      }
    }
    return { checked, transitioned };
  } finally {
    reconcileRunning = false;
  }
}

function startReconciliationScheduler() {
  if (reconcileIntervalHandle) return;
  if (process.env.NODE_ENV === "test") return;
  const cfg = getPaymentsConfig();
  // Run once shortly after startup, then periodically
  const startupTimer = setTimeout(() => {
    reconcileStalePayments({ limit: 25 }).catch((err) => {
      logger.warn({ err: err?.message }, "Startup payment reconciliation failed");
    });
  }, 4000);
  if (typeof startupTimer.unref === "function") startupTimer.unref();

  reconcileIntervalHandle = globalThis.setInterval(() => {
    reconcileStalePayments({ limit: 25 }).catch((err) => {
      logger.warn({ err: err?.message }, "Scheduled payment reconciliation failed");
    });
  }, cfg.reconcileIntervalMs);
  if (typeof reconcileIntervalHandle.unref === "function") reconcileIntervalHandle.unref();
}

function stopReconciliationScheduler() {
  if (reconcileIntervalHandle) {
    globalThis.clearInterval(reconcileIntervalHandle);
    reconcileIntervalHandle = null;
  }
}

module.exports = {
  sha256Hex,
  generateFourDigitCashCode,
  transitionPaymentStatus,
  emitPaymentRealtime,
  sendReceiptNonFatal,
  buildBookingPaymentSummary,
  buildPayLinkPayload,
  verifyPayLinkToken,
  createOnlinePaymentOrder,
  applyVerifiedGatewayPayment,
  verifyCheckoutPayment,
  recheckPaymentStatus,
  processWebhookEvent,
  issueRefund,
  reconcileStalePayments,
  startReconciliationScheduler,
  stopReconciliationScheduler,
};
