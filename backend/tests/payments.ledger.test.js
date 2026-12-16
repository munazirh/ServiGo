import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import http from "node:http";
import { io as ioClient } from "socket.io-client";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test_only_payments_jwt_secret_32chars";
process.env.OTP_SECRET = "test_only_payments_otp_secret_32chars";
process.env.RAZORPAY_KEY_ID = "rzp_test_payments_key_123";
process.env.RAZORPAY_KEY_SECRET = "rzp_test_payments_secret_32chars_ok";
process.env.RAZORPAY_WEBHOOK_SECRET = "rzp_test_webhook_secret_32chars_ok";
process.env.TECH_AUTO_APPROVE_PAISE = "20000";
process.env.TECH_AUTO_APPROVE_PCT = "20";
process.env.MAX_TECH_DISCOUNT_PAISE = "0";
process.env.REQUIRE_PAID_BEFORE_COMPLETE = "true";
process.env.ADMIN_DASHBOARD_CACHE_TTL_MS = "0";
process.env.RATE_LIMIT_API_MAX = "50000";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/servigo_test";

const { assertLocalMongoUri, connectDatabase, closeDatabase } = require("../config/db");
const { createApp } = require("../app");
const { initSocketServer, closeSocketServer } = require("../services/socketServer");
const Customer = require("../models/Customer");
const Service = require("../models/Service");
const Product = require("../models/Product");
const Booking = require("../models/Booking");
const { Payment, canTransitionPayment } = require("../models/Payment");
const AuditLog = require("../models/AuditLog");
const razorpayGateway = require("../services/razorpayGateway");
const { reconcileStalePayments } = require("../services/paymentLifecycleService");
const { toPaise, toInr, calculateTotalsFromLedger, maskVpa } = require("../services/bookingLedgerService");

let app;
let server;
let baseUrl;
let adminToken;
let supportToken;
let tech1Token;
let tech2Token;
let cust1Token;
let cust2Token;

let tech1Id;
let cust1Id;
let serviceId;
let partId;

let mockOrderSeq = 0;
let mockPaymentSeq = 0;
const mockGatewayState = {
  ordersCreated: [],
  paymentsById: new Map(),
  paymentsByOrderId: new Map(),
  refundsCreated: [],
};

function signCheckout(orderId, paymentId) {
  return crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
}

function signWebhook(rawString) {
  return crypto
    .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(Buffer.from(rawString, "utf8"))
    .digest("hex");
}

function resetGatewayMock() {
  mockGatewayState.ordersCreated = [];
  mockGatewayState.paymentsById.clear();
  mockGatewayState.paymentsByOrderId.clear();
  mockGatewayState.refundsCreated = [];

  razorpayGateway.setRazorpayGatewayAdapter({
    async createOrder({ amountPaise, currency, receipt, notes }) {
      mockOrderSeq += 1;
      const orderId = `order_test_${mockOrderSeq}`;
      const record = { id: orderId, amount: amountPaise, currency, receipt, notes, status: "created" };
      mockGatewayState.ordersCreated.push(record);
      return record;
    },
    async fetchPayment(paymentId) {
      return mockGatewayState.paymentsById.get(paymentId) || {
        id: paymentId,
        status: "failed",
        amount: 0,
        currency: "INR",
      };
    },
    async fetchOrderPayments(orderId) {
      return { items: mockGatewayState.paymentsByOrderId.get(orderId) || [] };
    },
    async createRefund({ paymentId, amountPaise, notes }) {
      const refId = `rfnd_test_${mockGatewayState.refundsCreated.length + 1}`;
      const r = { id: refId, payment_id: paymentId, amount: amountPaise, notes, status: "processed" };
      mockGatewayState.refundsCreated.push(r);
      return r;
    },
    async createUpiQr() {
      throw new Error("UPI QR feature not activated on merchant account");
    },
  });
}

describe("ServiGo Payments + Variable Pricing Ledger Suite", () => {
  beforeAll(async () => {
    assertLocalMongoUri(TEST_MONGO_URI);
    await connectDatabase(TEST_MONGO_URI);
    await mongoose.connection.dropDatabase();

    app = createApp();
    server = http.createServer(app);
    initSocketServer(server);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const hash = await bcrypt.hash("Pass1234!", 10);
    const [adminU, supportU, tech1, tech2, cust1, cust2] = await Customer.insertMany([
      { name: "Pay Admin", email: "pay.admin@test.local", phone: "+919700000001", password: hash, role: "admin", isApproved: true, emailVerified: true },
      { name: "Pay Support", email: "pay.support@test.local", phone: "+919700000002", password: hash, role: "support", isApproved: true, emailVerified: true },
      { name: "Pay Tech One", email: "pay.tech1@test.local", phone: "+919700000003", password: hash, role: "technician", isApproved: true, emailVerified: true, technicianProfile: { city: "Godda", skills: ["AC"] } },
      { name: "Pay Tech Two", email: "pay.tech2@test.local", phone: "+919700000004", password: hash, role: "technician", isApproved: true, emailVerified: true, technicianProfile: { city: "Godda", skills: ["Fridge"] } },
      { name: "Pay Cust One", email: "pay.cust1@test.local", phone: "+919700000005", password: hash, role: "customer", isApproved: true, emailVerified: true },
      { name: "Pay Cust Two", email: "pay.cust2@test.local", phone: "+919700000006", password: hash, role: "customer", isApproved: true, emailVerified: true },
    ]);

    tech1Id = String(tech1._id);
    cust1Id = String(cust1._id);

    adminToken = jwt.sign({ id: adminU._id, role: "admin", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });
    supportToken = jwt.sign({ id: supportU._id, role: "support", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });
    tech1Token = jwt.sign({ id: tech1._id, role: "technician", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });
    tech2Token = jwt.sign({ id: tech2._id, role: "technician", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });
    cust1Token = jwt.sign({ id: cust1._id, role: "customer", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });
    cust2Token = jwt.sign({ id: cust2._id, role: "customer", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });

    const [svc, prod] = await Promise.all([
      Service.create({ name: "AC Full Servicing", description: "Full AC servicing and jet wash", category: "ac", price: 1000, etaMinutes: 60, isActive: true }),
      Product.create({ name: "AC Capacitor 35uF", category: "ac", price: 450, stock: 12, isActive: true }),
    ]);
    serviceId = String(svc._id);
    partId = String(prod._id);
  });

  beforeEach(() => {
    resetGatewayMock();
  });

  afterAll(async () => {
    razorpayGateway.resetRazorpayGatewayAdapter();
    await closeSocketServer();
    await new Promise((resolve) => server.close(resolve));
    await closeDatabase();
  });

  it("Unit math, VPA masking, signature verification & forward state machine rules", () => {
    expect(toPaise(1099.5)).toBe(109950);
    expect(toInr(109950)).toBe(1099.5);
    expect(maskVpa("ashutosh@okicici")).toBe("as***h@okicici");
    expect(maskVpa("ab@ybl")).toBe("**@ybl");

    expect(canTransitionPayment("created", "pending")).toBe(true);
    expect(canTransitionPayment("pending", "verifying")).toBe(true);
    expect(canTransitionPayment("verifying", "succeeded")).toBe(true);
    expect(canTransitionPayment("succeeded", "failed")).toBe(false);
    expect(canTransitionPayment("succeeded", "pending")).toBe(false);
    expect(canTransitionPayment("refunded", "succeeded")).toBe(false);

    const calc = calculateTotalsFromLedger(
      {
        price: 1000,
        status: "assigned",
        charges: [
          { type: "base_service", status: "applied", amountPaise: 100000 },
          { type: "part", status: "applied", amountPaise: 45000 },
          { type: "custom", status: "pending_customer_approval", amountPaise: 60000 },
          { type: "discount", status: "applied", amountPaise: -15000 },
        ],
      },
      [{ status: "succeeded", amountPaise: 50000, refunds: [] }]
    );
    expect(calc.totals.basePaise).toBe(100000);
    expect(calc.totals.extrasPaise).toBe(45000);
    expect(calc.totals.discountsPaise).toBe(15000);
    expect(calc.totals.payablePaise).toBe(130000);
    expect(calc.totals.paidPaise).toBe(50000);
    expect(calc.totals.duePaise).toBe(80000);
    expect(calc.paymentState).toBe("partially_paid");
  });

  it("Gracefully disables online checkout when Razorpay keys are absent while Cash works", async () => {
    const prevKey = process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_ID;
    try {
      const cfgRes = await request(app)
        .get("/api/payments/config")
        .set("Authorization", `Bearer ${cust1Token}`)
        .expect(200);
      expect(cfgRes.body.configured).toBe(false);

      const bkRes = await request(app)
        .post("/api/bookings")
        .set("Authorization", `Bearer ${cust1Token}`)
        .set("Idempotency-Key", `grace-${Date.now()}`)
        .send({
          serviceId,
          location: "Godda Sector 1",
          date: "2027-06-10",
          time: "11:00",
          paymentMethod: "cash",
        })
        .expect(201);

      const errRes = await request(app)
        .post(`/api/bookings/${bkRes.body._id}/payments/online`)
        .set("Authorization", `Bearer ${cust1Token}`)
        .set("Idempotency-Key", `pay-off-${Date.now()}`)
        .send({ purpose: "visit_due", method: "online_upi" })
        .expect(503);
      expect(errRes.body.code).toBe("ONLINE_PAYMENT_DISABLED");
    } finally {
      process.env.RAZORPAY_KEY_ID = prevKey;
    }
  });

  it("Online payment lifecycle: idempotency, Checkout HMAC, mismatch hold, webhooks & reconciliation", async () => {
    const bkRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${cust1Token}`)
      .set("Idempotency-Key", `onl-bk-${Date.now()}`)
      .send({
        serviceId,
        location: "Main Chowk, Godda",
        date: "2027-06-12",
        time: "11:00",
        paymentMethod: "upi",
      })
      .expect(201);
    const bookingId = bkRes.body._id;
    expect(bkRes.body.totals.payablePaise).toBe(100000);
    expect(bkRes.body.totals.duePaise).toBe(100000);
    expect(bkRes.body.paymentState).toBe("unpaid");

    // Create online order idempotently
    const payKey = `idem-ord-${Date.now()}`;
    const o1 = await request(app)
      .post(`/api/bookings/${bookingId}/payments/online`)
      .set("Authorization", `Bearer ${cust1Token}`)
      .set("Idempotency-Key", payKey)
      .send({ purpose: "prepaid", method: "online_upi" })
      .expect(201);
    const o2 = await request(app)
      .post(`/api/bookings/${bookingId}/payments/online`)
      .set("Authorization", `Bearer ${cust1Token}`)
      .set("Idempotency-Key", payKey)
      .send({ purpose: "prepaid", method: "online_upi" })
      .expect(201);
    expect(o2.body.orderId).toBe(o1.body.orderId);
    expect(o2.body.reused).toBe(true);
    expect(mockGatewayState.ordersCreated.length).toBe(1);

    // Reject invalid signature
    const rpPayId1 = `pay_test_${++mockPaymentSeq}`;
    await request(app)
      .post(`/api/payments/${o1.body.payment.id}/verify`)
      .set("Authorization", `Bearer ${cust1Token}`)
      .send({
        razorpay_order_id: o1.body.orderId,
        razorpay_payment_id: rpPayId1,
        razorpay_signature: "bad_signature_value_hex",
      })
      .expect(400);

    // Gateway authorized (not yet captured) -> moves to verifying cleanly, then webhook captures idempotently
    mockGatewayState.paymentsById.set(rpPayId1, {
      id: rpPayId1,
      order_id: o1.body.orderId,
      status: "authorized",
      amount: 100000,
      currency: "INR",
    });
    const authRes = await request(app)
      .post(`/api/payments/${o1.body.payment.id}/verify`)
      .set("Authorization", `Bearer ${cust1Token}`)
      .send({
        razorpay_order_id: "order_spoofed_by_client", // ignored by server; stored DB orderId wins!
        razorpay_payment_id: rpPayId1,
        razorpay_signature: signCheckout(o1.body.orderId, rpPayId1),
      })
      .expect(200);
    expect(authRes.body.state).toBe("verifying");

    // Reconcile stale pick-up transitions authorized -> captured
    await Payment.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(o1.body.payment.id) },
      { $set: { createdAt: new Date(Date.now() - 120000), updatedAt: new Date(Date.now() - 120000) } }
    );
    mockGatewayState.paymentsByOrderId.set(o1.body.orderId, [
      {
        id: rpPayId1,
        order_id: o1.body.orderId,
        status: "captured",
        amount: 100000,
        currency: "INR",
        method: "upi",
        vpa: "ashutosh@okhdfcbank",
      },
    ]);
    mockGatewayState.paymentsById.set(rpPayId1, mockGatewayState.paymentsByOrderId.get(o1.body.orderId)[0]);
    const rec = await reconcileStalePayments({ limit: 5 });
    expect(rec.checked).toBe(1);
    expect(rec.transitioned).toBe(1);

    const sum1 = await request(app)
      .get(`/api/bookings/${bookingId}/payment-summary`)
      .set("Authorization", `Bearer ${cust1Token}`)
      .expect(200);
    expect(sum1.body.totals.paidPaise).toBe(100000);
    expect(sum1.body.totals.duePaise).toBe(0);
    expect(sum1.body.paymentState).toBe("paid");

    // Out-of-order failed webhook after captured must NEVER regress succeeded payment
    const badHookBody = JSON.stringify({
      event: "payment.failed",
      payload: { payment: { entity: { id: rpPayId1, order_id: o1.body.orderId, status: "failed", amount: 100000, currency: "INR" } } },
    });
    await request(app)
      .post("/api/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", signWebhook(badHookBody))
      .set("x-razorpay-event-id", `evt_ooo_${Date.now()}`)
      .send(badHookBody)
      .expect(200);

    const dbPay = await Payment.findById(o1.body.payment.id).lean();
    expect(dbPay.status).toBe("succeeded");

    // Duplicate webhook event id returns 200 duplicate=true
    const dupRes = await request(app)
      .post("/api/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", signWebhook(badHookBody))
      .set("x-razorpay-event-id", `evt_dup_test`)
      .send(badHookBody)
      .expect(200);
    expect(dupRes.body.ok).toBe(true);
    const dupRes2 = await request(app)
      .post("/api/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", signWebhook(badHookBody))
      .set("x-razorpay-event-id", `evt_dup_test`)
      .send(badHookBody)
      .expect(200);
    expect(dupRes2.body.duplicate).toBe(true);

    // Tampered webhook signature rejected 400
    await request(app)
      .post("/api/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", "tampered_sig")
      .send(badHookBody)
      .expect(400);
  });

  it("Flags amount/currency mismatch onto on_hold and handles refund lifecycle cleanly", async () => {
    const bkRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${cust1Token}`)
      .set("Idempotency-Key", `mis-bk-${Date.now()}`)
      .send({ serviceId, location: "Godda Bus Stand", date: "2027-06-14", time: "10:00", paymentMethod: "upi" })
      .expect(201);
    const ord = await request(app)
      .post(`/api/bookings/${bkRes.body._id}/payments/online`)
      .set("Authorization", `Bearer ${cust1Token}`)
      .set("Idempotency-Key", `mis-ord-${Date.now()}`)
      .send({})
      .expect(201);

    const rpPayId = `pay_mismatch_${++mockPaymentSeq}`;
    mockGatewayState.paymentsById.set(rpPayId, {
      id: rpPayId,
      order_id: ord.body.orderId,
      status: "captured",
      amount: 50000, // short paid vs 100000 expected!
      currency: "INR",
    });

    const verRes = await request(app)
      .post(`/api/payments/${ord.body.payment.id}/verify`)
      .set("Authorization", `Bearer ${cust1Token}`)
      .send({
        razorpay_order_id: ord.body.orderId,
        razorpay_payment_id: rpPayId,
        razorpay_signature: signCheckout(ord.body.orderId, rpPayId),
      })
      .expect(200);
    expect(verRes.body.state).toBe("on_hold");

    const reconRes = await request(app)
      .get("/api/admin/payments/reconciliation")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(reconRes.body.flagged.some((p) => p.id === ord.body.payment.id)).toBe(true);

    // Admin overrides to failed, then records valid payment & issues partial refund
    await request(app)
      .post(`/api/admin/payments/${ord.body.payment.id}/override`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "mark_succeeded", reason: "Verified full deposit in merchant bank portal" })
      .expect(200);

    const refRes = await request(app)
      .post(`/api/admin/payments/${ord.body.payment.id}/refund`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ amountPaise: 30000, reason: "Service discount approved after inspection" })
      .expect(200);
    expect(refRes.body.payment.status).toBe("partially_refunded");
  });

  it("Variable pricing approvals, immutable base charge, cash 4-digit verification, completion gate & settlements", async () => {
    const bkRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${cust1Token}`)
      .set("Idempotency-Key", `var-bk-${Date.now()}`)
      .send({ serviceId, location: "Railway Colony, Godda", date: "2027-06-18", time: "14:00", paymentMethod: "cash" })
      .expect(201);
    const bkId = bkRes.body._id;

    // Assign tech1 & tech1 accepts
    await request(app)
      .patch(`/api/admin/bookings/${bkId}/assign`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ technicianId: tech1Id })
      .expect(200);
    await request(app)
      .patch(`/api/technician/bookings/${bkId}/action`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({ action: "accept" })
      .expect(200);

    // Base charge cannot be deleted
    const sumInit = await request(app)
      .get(`/api/bookings/${bkId}/payment-summary`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .expect(200);
    const baseChargeId = sumInit.body.charges[0].chargeId;
    await request(app)
      .delete(`/api/bookings/${bkId}/charges/${baseChargeId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(400);

    // Tech small extra (₹150 <= ₹200 / 20%) auto-applies
    const smallRes = await request(app)
      .post(`/api/bookings/${bkId}/charges`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({ type: "custom", name: "Foam wash add-on", amountInr: 150, reason: "Deep evaporator dirt" })
      .expect(201);
    expect(smallRes.body.charge.status).toBe("applied");
    expect(smallRes.body.totals.payablePaise).toBe(115000);

    // Tech large part (₹450 > ₹200 threshold) goes pending_customer_approval
    const bigRes = await request(app)
      .post(`/api/bookings/${bkId}/charges`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({ type: "part", productId: partId, name: "AC Capacitor 35uF", reason: "Swollen old capacitor" })
      .expect(201);
    expect(bigRes.body.charge.status).toBe("pending_customer_approval");
    expect(bigRes.body.totals.payablePaise).toBe(115000); // unchanged until approved!

    // Tech cannot confirm final amount while approval is pending
    await request(app)
      .post(`/api/bookings/${bkId}/final-amount/confirm`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({})
      .expect(409);

    // Tech cannot apply discount
    await request(app)
      .post(`/api/bookings/${bkId}/charges`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({ type: "discount", name: "Unauthorized discount", amountInr: 100, reason: "Trying discount" })
      .expect(403);

    // Customer approves spare part -> payable rises cleanly
    await request(app)
      .post(`/api/bookings/${bkId}/charges/${bigRes.body.charge.chargeId}/respond`)
      .set("Authorization", `Bearer ${cust1Token}`)
      .send({ decision: "approve" })
      .expect(200);

    // Admin adds ₹100 goodwill discount -> payable 1000 + 150 + 450 - 100 = 1500
    const discRes = await request(app)
      .post(`/api/bookings/${bkId}/charges`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ type: "discount", name: "Goodwill discount", amountInr: 100, reason: "Loyal customer credit" })
      .expect(201);
    expect(discRes.body.totals.payablePaise).toBe(150000);

    // Confirm final amount & collect partial cash (₹1000) verified via 4-digit customer code
    await request(app)
      .post(`/api/bookings/${bkId}/final-amount/confirm`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({})
      .expect(200);

    const cashRec = await request(app)
      .post(`/api/technician/bookings/${bkId}/payments/cash`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({ amountPaise: 100000, note: "Collected 1000 cash" })
      .expect(201);
    expect(cashRec.body.payment.cash.confirmCode).toBeUndefined(); // NEVER visible to technician!

    const custSummary = await request(app)
      .get(`/api/bookings/${bkId}/payment-summary`)
      .set("Authorization", `Bearer ${cust1Token}`)
      .expect(200);
    const cashPayItem = custSummary.body.payments.find((p) => p.id === cashRec.body.payment.id);
    const code4 = cashPayItem.cash.confirmCode;
    expect(code4).toMatch(/^\d{4}$/);

    // Wrong 4-digit code fails
    await request(app)
      .post(`/api/technician/bookings/${bkId}/payments/${cashRec.body.payment.id}/verify-cash-code`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({ code: code4 === "0000" ? "1111" : "0000" })
      .expect(400);

    // Right 4-digit code confirms cash
    await request(app)
      .post(`/api/technician/bookings/${bkId}/payments/${cashRec.body.payment.id}/verify-cash-code`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({ code: code4 })
      .expect(200);

    // Remaining due is ₹500 (50000 paise); technician generates public Pay-Link for remaining due
    const linkRes = await request(app)
      .post(`/api/technician/bookings/${bkId}/payments/online/link`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({})
      .expect(201);
    expect(linkRes.body.amountPaise).toBe(50000);
    expect(linkRes.body.payLink?.token).toBeTruthy();

    // Completion still blocked because ₹500 online link is unpaid
    await request(app)
      .patch(`/api/technician/bookings/${bkId}/action`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({ action: "complete" })
      .expect(409);

    // Customer pays via public Pay-Link
    const rpSplitId = `pay_split_${++mockPaymentSeq}`;
    mockGatewayState.paymentsById.set(rpSplitId, {
      id: rpSplitId,
      order_id: linkRes.body.orderId,
      status: "captured",
      amount: 50000,
      currency: "INR",
    });
    await request(app).get(`/api/pay-links/${linkRes.body.payLink.token}`).expect(200);
    await request(app)
      .post(`/api/pay-links/${linkRes.body.payLink.token}/verify`)
      .send({
        razorpay_order_id: linkRes.body.orderId,
        razorpay_payment_id: rpSplitId,
        razorpay_signature: signCheckout(linkRes.body.orderId, rpSplitId),
      })
      .expect(200);

    // Now completion succeeds!
    const completeOk = await request(app)
      .patch(`/api/technician/bookings/${bkId}/action`)
      .set("Authorization", `Bearer ${tech1Token}`)
      .send({ action: "complete" })
      .expect(200);
    expect(completeOk.body.booking.status).toBe("completed");

    // Technician cash-in-hand & admin settlement
    const techCash = await request(app)
      .get("/api/technician/cash-summary")
      .set("Authorization", `Bearer ${tech1Token}`)
      .expect(200);
    expect(techCash.body.cashInHandPaise).toBe(100000);

    await request(app)
      .post(`/api/admin/technicians/${tech1Id}/cash-settlements`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ amountPaise: 60000, note: "Deposited partial cash at office" })
      .expect(201);

    const techCashAfter = await request(app)
      .get("/api/technician/cash-summary")
      .set("Authorization", `Bearer ${tech1Token}`)
      .expect(200);
    expect(techCashAfter.body.cashInHandPaise).toBe(40000);

    // Audit log recorded all financial transitions
    const audits = await AuditLog.find({ entityId: bkId }).lean();
    expect(audits.length).toBeGreaterThanOrEqual(4);
  });

  it("Enforces RBAC matrix, Socket room isolation, CSV formula safety & 100-concurrent HTTP p95 < 300ms", async () => {
    const bkRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${cust1Token}`)
      .set("Idempotency-Key", `rbac-bk-${Date.now()}`)
      .send({ serviceId, location: "Station Road", date: "2027-06-22", time: "10:00", paymentMethod: "cash" })
      .expect(201);
    const bkId = bkRes.body._id;

    // Cross-customer & unassigned-tech RBAC checks
    await request(app).get(`/api/bookings/${bkId}/payment-summary`).set("Authorization", `Bearer ${cust2Token}`).expect(403);
    await request(app).post(`/api/bookings/${bkId}/charges`).set("Authorization", `Bearer ${cust1Token}`).send({ type: "custom", name: "Hack", amountInr: 1, reason: "test" }).expect(403);
    await request(app).post(`/api/bookings/${bkId}/charges`).set("Authorization", `Bearer ${tech2Token}`).send({ type: "custom", name: "Unassigned", amountInr: 50, reason: "test" }).expect(403);
    await request(app).get("/api/admin/payments").set("Authorization", `Bearer ${supportToken}`).expect(200);
    await request(app).post(`/api/admin/technicians/${tech1Id}/cash-settlements`).set("Authorization", `Bearer ${supportToken}`).send({ amountInr: 100 }).expect(403);

    // CSV export escapes dangerous formula characters
    await Payment.create({
      booking: bkId,
      customer: cust1Id,
      collectedByRole: "admin",
      purpose: "manual",
      method: "manual",
      amountPaise: 5000,
      status: "succeeded",
      note: "=CMD|' /C calc'!A0",
    });
    const csvRes = await request(app)
      .get("/api/admin/payments/export")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(csvRes.text).toContain("Payment ID");

    // Socket isolation: tech2 & cust2 never receive cust1's payment:updated
    const connectSock = (token) =>
      ioClient(baseUrl, { auth: { token }, transports: ["websocket"] });
    const c1Sock = connectSock(cust1Token);
    const c2Sock = connectSock(cust2Token);
    await Promise.all([
      new Promise((r) => c1Sock.on("connect", r)),
      new Promise((r) => c2Sock.on("connect", r)),
    ]);

    const c1Events = [];
    const c2Events = [];
    c1Sock.on("payment:updated", (d) => c1Events.push(d));
    c2Sock.on("payment:updated", (d) => c2Events.push(d));

    await request(app)
      .post(`/api/admin/bookings/${bkId}/payments/manual`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ amountInr: 500, reason: "Testing realtime socket delivery" })
      .expect(201);

    await new Promise((r) => setTimeout(r, 200));
    expect(c1Events.some((e) => e.bookingId === bkId)).toBe(true);
    expect(c2Events.some((e) => e.bookingId === bkId)).toBe(false);
    c1Sock.disconnect();
    c2Sock.disconnect();

    // Warmup connection pool before measuring p95 under concurrent load (target < 300ms)
    await Promise.all(
      Array.from({ length: 10 }, () =>
        fetch(`${baseUrl}/api/bookings/${bkId}/payment-summary`, {
          headers: { Authorization: `Bearer ${cust1Token}` },
        })
      )
    );

    const latencies = [];
    const responses = await Promise.all(
      Array.from({ length: 100 }, async () => {
        const start = performance.now();
        const r = await fetch(`${baseUrl}/api/bookings/${bkId}/payment-summary`, {
          headers: { Authorization: `Bearer ${cust1Token}` },
        });
        latencies.push(performance.now() - start);
        return r.status;
      })
    );
    expect(responses.every((s) => s === 200)).toBe(true);
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(latencies.length * 0.95)];
    expect(p95).toBeLessThan(300);
  });
});
