const crypto = require("node:crypto");
const express = require("express");
const { z } = require("zod");
const auth = require("../middleware/auth");
const { AppError, asyncHandler } = require("../middleware/resilience");
const { validate, objectIdSchema } = require("../middleware/validate");
const Booking = require("../models/Booking");
const Customer = require("../models/Customer");
const { sendBookingConfirmation } = require("../services/mailer");
const { clearDashboardCache } = require("../services/adminDashboardService");
const { notifyRoles, notifyUser, safeEmit } = require("../services/notify");

const router = express.Router();
const SUPPORTED_RAZORPAY_METHODS = ["upi", "card", "netbanking", "wallet", "emi", "paylater"];

function notifyVerifiedPayment(booking) {
  const bookingId = String(booking._id);
  const method = String(booking.razorpayMethod || booking.paymentMethod).toUpperCase();
  clearDashboardCache();
  void Promise.resolve(Customer.findById(booking.user).select("name email phone").lean())
    .then((customer) => {
      if (customer) {
        sendBookingConfirmation({
          customerEmail: customer.email,
          customerName: customer.name,
          customerPhone: customer.phone,
          serviceName: booking.serviceName,
          date: booking.date,
          time: booking.time,
          location: booking.location,
          price: booking.price,
          bookingId: booking._id,
        }).catch(() => {});
      }
      return Promise.all([
        notifyUser({
          recipientId: booking.user,
          title: "Booking & Payment Confirmed",
          message: `Your ${method} payment for ${booking.serviceName} has been verified.`,
          type: "payment",
          entity: { kind: "booking", id: bookingId },
          deepLink: `#/customer/bookings/${bookingId}`,
          meta: { bookingId, paymentStatus: "paid", paymentMethod: method },
          socketEvent: "booking:updated",
          socketPayload: { bookingId, paymentStatus: "paid", paymentMethod: method },
        }),
        notifyRoles({
          roles: ["admin", "support"],
          title: "New Paid Booking",
          message: `${customer?.name || "Customer"} paid via ${method} for ${booking.serviceName} (${booking.date}).`,
          type: "payment",
          entity: { kind: "booking", id: bookingId },
          deepLink: "#/admin/bookings",
          meta: { bookingId, paymentStatus: "paid", paymentMethod: method },
          domainEvent: "booking:updated",
          domainPayload: { bookingId, paymentStatus: "paid", paymentMethod: method },
        }),
      ]);
    })
    .catch(() => {});
}
const paymentIdSchema = z.object({ bookingId: objectIdSchema });
const abandonPaymentSchema = z.object({
  reason: z.string().trim().max(200).optional().default(""),
});
const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().trim().min(1).max(100),
  razorpay_payment_id: z.string().trim().min(1).max(100),
  razorpay_signature: z.string().trim().regex(/^[a-f\d]{64}$/i),
});

function getRazorpayCredentials() {
  const keyId = String(process.env.RAZORPAY_KEY_ID || "").trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || "").trim();
  if (!keyId || !keySecret) {
    throw new AppError(503, "PAYMENTS_NOT_CONFIGURED", "Online payments are not configured yet.");
  }
  return { keyId, keySecret };
}

async function razorpayRequest(endpoint, { method = "GET", body, keyId, keySecret }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  let response;
  try {
    response = await fetch(`https://api.razorpay.com/v1${endpoint}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error?.description || "Razorpay could not process the payment request.";
    throw new AppError(response.status === 429 ? 503 : 502, "RAZORPAY_API_ERROR", message);
  }
  return payload;
}

function signatureMatches(expectedHex, suppliedHex) {
  const expected = Buffer.from(expectedHex, "hex");
  const supplied = Buffer.from(suppliedHex, "hex");
  return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
}

router.post(
  "/payments/razorpay/webhook",
  asyncHandler(async (req, res) => {
    const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();
    if (!webhookSecret) return res.json({ received: true, ignored: true });
    const suppliedSignature = String(req.header("x-razorpay-signature") || "").trim();
    if (!Buffer.isBuffer(req.rawBody) || !/^[a-f\d]{64}$/i.test(suppliedSignature)) {
      throw new AppError(400, "INVALID_RAZORPAY_WEBHOOK", "Razorpay webhook has no valid signature.");
    }
    const expectedSignature = crypto.createHmac("sha256", webhookSecret).update(req.rawBody).digest("hex");
    if (!signatureMatches(expectedSignature, suppliedSignature)) {
      throw new AppError(400, "INVALID_RAZORPAY_WEBHOOK_SIGNATURE", "Razorpay webhook signature could not be verified.");
    }

    const event = req.body?.event;
    const payment = req.body?.payload?.payment?.entity;
    if (!["payment.captured", "payment.failed"].includes(event) || !payment?.order_id || !payment?.id) {
      return res.json({ received: true, ignored: true });
    }
    const booking = await Booking.findOne({ razorpayOrderId: payment.order_id });
    if (!booking) return res.json({ received: true, ignored: true });
    if (booking.paymentStatus === "paid") return res.json({ received: true, alreadyProcessed: true });

    const expectedAmount = Math.round(Number(booking.price) * 100);
    if (payment.amount !== expectedAmount || payment.currency !== "INR") {
      throw new AppError(400, "PAYMENT_DETAILS_MISMATCH", "Razorpay webhook payment does not match this booking.");
    }
    if (event === "payment.captured") {
      if (!SUPPORTED_RAZORPAY_METHODS.includes(payment.method)) {
        throw new AppError(400, "UNSUPPORTED_PAYMENT_METHOD", "Razorpay returned an unsupported payment method for this booking.");
      }
      const updateResult = await Booking.updateOne(
        { _id: booking._id, paymentStatus: { $ne: "paid" } },
        { $set: {
          status:
            booking.status === "cancelled" && booking.paymentStatus === "failed"
              ? "pending"
              : booking.status,
          cancelReason:
            booking.status === "cancelled" && booking.paymentStatus === "failed"
              ? ""
              : booking.cancelReason,
          paymentMethod: payment.method,
          paymentStatus: "paid",
          paymentVerificationMethod: "razorpay",
          paymentVerifiedAt: new Date(),
          paymentVerifiedBy: null,
          paymentReference: payment.id,
          razorpayPaymentId: payment.id,
          razorpayMethod: payment.method,
          paymentNote: "Verified by signed Razorpay captured-payment webhook.",
        } }
      );
      if (updateResult.modifiedCount > 0) {
        booking.paymentMethod = payment.method;
        booking.paymentStatus = "paid";
        booking.paymentVerificationMethod = "razorpay";
        booking.razorpayMethod = payment.method;
        notifyVerifiedPayment(booking);
      }
    } else if (event === "payment.failed") {
      await Booking.updateOne(
        { _id: booking._id, paymentStatus: "pending" },
        {
          $set: {
            paymentStatus: "failed",
            status: booking.status === "pending" ? "cancelled" : booking.status,
            cancelReason: "Online payment failed at Razorpay gateway.",
            paymentNote: "Razorpay reported a failed payment attempt.",
          },
        }
      );
      clearDashboardCache();
      const bookingId = String(booking._id);
      safeEmit(`user:${String(booking.user)}`, "booking:updated", { bookingId, paymentStatus: "failed", status: "cancelled" });
      safeEmit("role:admin", "booking:updated", { bookingId, paymentStatus: "failed", status: "cancelled" });
      safeEmit("role:support", "booking:updated", { bookingId, paymentStatus: "failed", status: "cancelled" });
    }
    res.json({ received: true });
  })
);

router.get("/payments/razorpay/config", auth, (_req, res) => {
  const keyId = String(process.env.RAZORPAY_KEY_ID || "").trim();
  if (!keyId || !String(process.env.RAZORPAY_KEY_SECRET || "").trim()) {
    throw new AppError(503, "PAYMENTS_NOT_CONFIGURED", "Online payments are not configured yet.");
  }
  res.json({ keyId, name: "ServiGo", currency: "INR" });
});

router.post(
  "/payments/razorpay/bookings/:bookingId/order",
  auth,
  validate({ params: paymentIdSchema }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findOne({ _id: req.params.bookingId, user: req.user.id });
    if (!booking) throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    if (booking.paymentMethod === "cash") {
      throw new AppError(409, "CASH_BOOKING", "Cash bookings cannot be paid through Razorpay.");
    }
    if (booking.status === "cancelled") {
      throw new AppError(409, "BOOKING_CANCELLED", "Cancelled bookings cannot be paid.");
    }
    if (booking.paymentStatus === "paid") {
      throw new AppError(409, "PAYMENT_ALREADY_VERIFIED", "This booking is already paid.");
    }

    const { keyId, keySecret } = getRazorpayCredentials();
    let orderId = booking.razorpayOrderId;
    if (!orderId) {
      const amount = Math.round(Number(booking.price) * 100);
      if (!Number.isSafeInteger(amount) || amount < 100) {
        throw new AppError(400, "INVALID_PAYMENT_AMOUNT", "Booking amount must be at least ₹1.");
      }
      const order = await razorpayRequest("/orders", {
        method: "POST",
        keyId,
        keySecret,
        body: {
          amount,
          currency: "INR",
          receipt: `bk_${String(booking._id)}_${Date.now().toString(36)}`.slice(0, 40),
          notes: { bookingId: String(booking._id), customerId: String(req.user.id) },
        },
      });
      const claimed = await Booking.findOneAndUpdate(
        { _id: booking._id, razorpayOrderId: "", paymentStatus: { $ne: "paid" } },
        { $set: { razorpayOrderId: order.id } },
        { returnDocument: "after" }
      );
      orderId = claimed?.razorpayOrderId || (await Booking.findById(booking._id).select("razorpayOrderId").lean())?.razorpayOrderId;
      if (!orderId) throw new AppError(409, "PAYMENT_ORDER_CONFLICT", "Could not prepare this payment. Please retry.");
    }

    res.json({ keyId, orderId, amount: Math.round(Number(booking.price) * 100), currency: "INR" });
  })
);

router.post(
  "/payments/razorpay/bookings/:bookingId/verify",
  auth,
  validate({ params: paymentIdSchema, body: verifyPaymentSchema }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findOne({ _id: req.params.bookingId, user: req.user.id });
    if (!booking) throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;

    if (booking.paymentStatus === "paid" && booking.razorpayPaymentId === paymentId) {
      return res.json({ message: "Payment already verified.", booking });
    }
    if (!booking.razorpayOrderId || booking.razorpayOrderId !== orderId) {
      throw new AppError(400, "PAYMENT_ORDER_MISMATCH", "Payment order does not match this booking.");
    }

    const { keyId, keySecret } = getRazorpayCredentials();
    const expected = crypto.createHmac("sha256", keySecret).update(`${booking.razorpayOrderId}|${paymentId}`).digest("hex");
    if (!signatureMatches(expected, signature)) {
      throw new AppError(400, "INVALID_PAYMENT_SIGNATURE", "Razorpay payment signature could not be verified.");
    }

    const payment = await razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`, { keyId, keySecret });
    const expectedAmount = Math.round(Number(booking.price) * 100);
    if (payment.order_id !== booking.razorpayOrderId || payment.amount !== expectedAmount || payment.currency !== "INR") {
      throw new AppError(400, "PAYMENT_DETAILS_MISMATCH", "Razorpay payment details do not match this booking.");
    }
    if (payment.status !== "captured") {
      throw new AppError(409, "PAYMENT_NOT_CAPTURED", "Payment is not captured yet. Please wait and refresh your bookings.");
    }
    if (!SUPPORTED_RAZORPAY_METHODS.includes(payment.method)) {
      throw new AppError(400, "UNSUPPORTED_PAYMENT_METHOD", "Razorpay returned an unsupported payment method for this booking.");
    }

    const updated = await Booking.findOneAndUpdate(
      { _id: booking._id, user: req.user.id, razorpayOrderId: orderId, paymentStatus: { $ne: "paid" } },
      { $set: {
        status:
          booking.status === "cancelled" && booking.paymentStatus === "failed"
            ? "pending"
            : booking.status,
        cancelReason:
          booking.status === "cancelled" && booking.paymentStatus === "failed"
            ? ""
            : booking.cancelReason,
        paymentMethod: payment.method,
        paymentStatus: "paid",
        paymentVerificationMethod: "razorpay",
        paymentVerifiedAt: new Date(),
        paymentVerifiedBy: null,
        paymentReference: paymentId,
        razorpayPaymentId: paymentId,
        razorpayMethod: payment.method,
        paymentNote: "Verified by Razorpay payment signature and captured payment status.",
      } },
      { returnDocument: "after" }
    );
    const result = updated || await Booking.findById(booking._id);
    if (result?.paymentStatus !== "paid" || result.razorpayPaymentId !== paymentId) {
      throw new AppError(409, "PAYMENT_UPDATE_CONFLICT", "Payment could not be attached to this booking. Contact support.");
    }
    if (updated) notifyVerifiedPayment(result);
    res.json({ message: "Payment verified and booking updated.", booking: result });
  })
);

router.post(
  "/payments/razorpay/bookings/:bookingId/abandon",
  auth,
  validate({ params: paymentIdSchema, body: abandonPaymentSchema }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findOne({ _id: req.params.bookingId, user: req.user.id });
    if (!booking) throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    if (booking.paymentStatus === "paid") {
      throw new AppError(409, "PAYMENT_ALREADY_VERIFIED", "This booking is already paid.");
    }
    if (booking.paymentMethod === "cash") {
      throw new AppError(409, "CASH_BOOKING", "Cash bookings cannot be abandoned via online payment.");
    }
    const reason =
      req.body?.reason || "Online payment failed or was cancelled before completion.";
    await Booking.updateOne(
      { _id: booking._id, user: req.user.id, paymentStatus: { $ne: "paid" } },
      {
        $set: {
          paymentStatus: "failed",
          status: booking.status === "pending" ? "cancelled" : booking.status,
          cancelReason: reason,
          paymentNote: reason,
        },
      }
    );
    clearDashboardCache();
    const bookingId = String(booking._id);
    safeEmit(`user:${String(booking.user)}`, "booking:updated", { bookingId, paymentStatus: "failed", status: "cancelled" });
    safeEmit("role:admin", "booking:updated", { bookingId, paymentStatus: "failed", status: "cancelled" });
    safeEmit("role:support", "booking:updated", { bookingId, paymentStatus: "failed", status: "cancelled" });
    res.json({ abandoned: true, bookingId });
  })
);

module.exports = router;
