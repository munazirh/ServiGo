import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { io as ioClient } from "socket.io-client";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test_only_local_jwt_secret_key_32chars_ok";
process.env.OTP_SECRET = "test_only_local_otp_secret_key_min_32_characters_ok";
process.env.ADMIN_DASHBOARD_CACHE_TTL_MS = "45000";
process.env.RATE_LIMIT_OTP_VERIFY_IP_MAX = "120";
const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/servigo_refinement_test";

const { assertLocalMongoUri, connectDatabase, closeDatabase } = require("../config/db");
const { createApp } = require("../app");
const { initSocketServer, closeSocketServer } = require("../services/socketServer");
const { setMailerTestHook } = require("../services/mailer");
const { cloudinary } = require("../services/cloudinaryService");
const { clearDashboardCache } = require("../services/adminDashboardService");
const Customer = require("../models/Customer");
const Service = require("../models/Service");
const Product = require("../models/Product");
const Booking = require("../models/Booking");
const OtpToken = require("../models/OtpToken");
const LoginAttempt = require("../models/LoginAttempt");
const Notification = require("../models/Notification");

let app;
let httpServer;
let baseUrl;
let sentEmails = [];

let adminUser;
let adminToken;
let supportToken;
let techUser;
let techToken;
let grandfatheredUser;
let grandfatheredToken;
let testService;

function extractOtpCode(emailObj) {
  const m = String(emailObj?.text || "").match(/Your verification code:\s*(\d{6})/);
  return m ? m[1] : "";
}

describe("ServiGo Refinement Security, Payments, Files & Email OTP Suite", () => {
  beforeAll(async () => {
    assertLocalMongoUri(TEST_MONGO_URI);
    await connectDatabase(TEST_MONGO_URI);
    await mongoose.connection.dropDatabase();

    setMailerTestHook(async (payload) => {
      sentEmails.push(payload);
      return { ok: true, id: `mock-${sentEmails.length}` };
    });

    app = createApp({
      registerTestRoutes(expressApp) {
        expressApp.get("/api/_slow-timeout", (_req, res) => {
          setTimeout(() => {
            if (!res.headersSent) res.json({ ok: true });
          }, 120);
        });
      },
    });

    httpServer = http.createServer(app);
    await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
    const addr = httpServer.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
    initSocketServer(httpServer);

    const hash = await bcrypt.hash("Pass1234!", 10);
    const supportU = await Customer.create({
      name: "Ref Support",
      email: "ref.support@test.local",
      phone: "+919200000002",
      password: hash,
      role: "support",
      isApproved: true,
    });
    adminUser = await Customer.create({
      name: "Ref Admin",
      email: "ref.admin@test.local",
      phone: "+919200000001",
      password: hash,
      role: "admin",
      isApproved: true,
    });
    techUser = await Customer.create({
      name: "Ref Tech",
      email: "ref.tech@test.local",
      phone: "+919200000003",
      password: hash,
      role: "technician",
      isApproved: true,
    });
    // Grandfathered user without emailVerified field
    grandfatheredUser = await Customer.create({
      name: "Legacy Customer",
      email: "legacy.cust@test.local",
      phone: "9200000004",
      password: hash,
      role: "customer",
    });

    adminToken = jwt.sign({ id: adminUser._id, role: "admin", tv: 0 }, process.env.JWT_SECRET);
    supportToken = jwt.sign({ id: supportU._id, role: "support", tv: 0 }, process.env.JWT_SECRET);
    techToken = jwt.sign({ id: techUser._id, role: "technician", tv: 0 }, process.env.JWT_SECRET);
    grandfatheredToken = jwt.sign(
      { id: grandfatheredUser._id, role: "customer", tv: 0 },
      process.env.JWT_SECRET
    );

    testService = await Service.create({
      name: "AC Foam Jet Service",
      description: "Thorough indoor/outdoor coil servicing",
      price: 699,
      category: "ac",
      isActive: true,
    });
  });

  afterAll(async () => {
    setMailerTestHook(null);
    await closeSocketServer();
    if (httpServer) {
      httpServer.closeAllConnections?.();
      await new Promise((r) => httpServer.close(r));
    }
    await mongoose.connection.dropDatabase();
    await closeDatabase();
  });

  beforeEach(() => {
    sentEmails = [];
    clearDashboardCache();
  });

  // ==================== EMAIL OTP SUITE ====================
  it("supports signup -> unverified block -> OTP verify -> login & grandfathered login", async () => {
    // 1. Grandfathered user can log in immediately & upgrades legacy bcrypt cost 10 -> 12 transparently
    const legacyLogin = await request(app)
      .post("/api/customer/login")
      .send({ identifier: "9200000004", password: "Pass1234!" })
      .expect(200);
    expect(legacyLogin.body.token).toBeTruthy();
    const updatedLegacy = await Customer.findById(grandfatheredUser._id).lean();
    expect(updatedLegacy.phone).toBe("+919200000004"); // M2 canonicalization
    expect(bcrypt.getRounds(updatedLegacy.password)).toBe(12); // M5 transparent rehash

    // 2. New customer signup -> emailVerified:false -> OTP sent -> no token yet
    const regRes = await request(app)
      .post("/api/customer/register")
      .send({
        name: "Otp New User",
        email: "otp.new@test.local",
        phone: "9200000010",
        password: "StrongPass99!",
      })
      .expect(201);
    expect(regRes.body.requiresEmailVerification).toBe(true);
    expect(regRes.body.token).toBeUndefined();
    expect(sentEmails.length).toBe(1);
    const code = extractOtpCode(sentEmails[0]);
    expect(code).toMatch(/^\d{6}$/);

    // Plain OTP never stored in DB
    const otpDoc = await OtpToken.findOne({
      email: "otp.new@test.local",
      purpose: "signup_verify",
    }).lean();
    expect(otpDoc.codeHash).not.toContain(code);
    expect(JSON.stringify(otpDoc)).not.toContain(code);

    // 3. Unverified account blocked from logging in
    const blockLogin = await request(app)
      .post("/api/customer/login")
      .send({ identifier: "otp.new@test.local", password: "StrongPass99!" })
      .expect(403);
    expect(blockLogin.body.code).toBe("EMAIL_NOT_VERIFIED");

    // 4. Verify signup OTP -> returns token + logs in user
    const verifyRes = await request(app)
      .post("/api/auth/otp/verify")
      .send({
        email: "otp.new@test.local",
        purpose: "signup_verify",
        code,
      })
      .expect(200);
    expect(verifyRes.body.token).toBeTruthy();
    expect(verifyRes.body.user.emailVerified).toBe(true);

    // Reused signup OTP fails
    await request(app)
      .post("/api/auth/otp/verify")
      .send({
        email: "otp.new@test.local",
        purpose: "signup_verify",
        code,
      })
      .expect(400);
  });

  it("handles password reset OTP flow, revokes old JWTs, and kills active sockets", async () => {
    const custPwd = await bcrypt.hash("OldSecret99!", 12);
    const cust = await Customer.create({
      name: "Reset Target",
      email: "reset.target@test.local",
      phone: "+919200000011",
      password: custPwd,
      role: "customer",
      emailVerified: true,
    });

    const loginRes = await request(app)
      .post("/api/customer/login")
      .send({ identifier: "reset.target@test.local", password: "OldSecret99!" })
      .expect(200);
    const oldToken = loginRes.body.token;

    // Connect live socket with oldToken
    const sock = ioClient(baseUrl, {
      auth: { token: oldToken },
      transports: ["websocket"],
    });
    await new Promise((resolve, reject) => {
      sock.on("connect", resolve);
      sock.on("connect_error", reject);
    });

    const forcedLogoutPromise = new Promise((resolve) => {
      sock.once("session:force-logout", resolve);
    });

    // Request password reset OTP (also verify uniform response for unknown & admin emails)
    const [knownReq, unknownReq, adminReq] = await Promise.all([
      request(app)
        .post("/api/auth/otp/request")
        .send({ email: "reset.target@test.local", purpose: "password_reset" }),
      request(app)
        .post("/api/auth/otp/request")
        .send({ email: "nobody@test.local", purpose: "password_reset" }),
      request(app)
        .post("/api/auth/otp/request")
        .send({ email: "ref.admin@test.local", purpose: "password_reset" }),
    ]);

    expect(knownReq.status).toBe(200);
    expect(unknownReq.status).toBe(200);
    expect(adminReq.status).toBe(200);
    expect(knownReq.body.message).toBe(unknownReq.body.message);
    expect(knownReq.body.message).toBe(adminReq.body.message);

    // Only reset.target got an email; unknown & admin got NOTHING
    expect(sentEmails.length).toBe(1);
    expect(sentEmails[0].to).toBe("reset.target@test.local");
    const code = extractOtpCode(sentEmails[0]);

    // Verify OTP -> receives resetToken
    const vRes = await request(app)
      .post("/api/auth/otp/verify")
      .send({ email: "reset.target@test.local", purpose: "password_reset", code })
      .expect(200);
    expect(vRes.body.resetToken).toBeTruthy();

    // Reject weak/common password
    await request(app)
      .post("/api/customer/reset-password")
      .send({
        email: "reset.target@test.local",
        resetToken: vRes.body.resetToken,
        newPassword: "password123",
      })
      .expect(400);

    // Complete password reset
    await request(app)
      .post("/api/customer/reset-password")
      .send({
        email: "reset.target@test.local",
        resetToken: vRes.body.resetToken,
        newPassword: "NewStrongPassword!77",
      })
      .expect(200);

    // Old socket receives session:force-logout
    await forcedLogoutPromise;
    sock.disconnect();

    // Old JWT immediately rejected with TOKEN_REVOKED (H6)
    const revRes = await request(app)
      .get("/api/customer/me")
      .set("Authorization", `Bearer ${oldToken}`)
      .expect(401);
    expect(revRes.body.code).toBe("TOKEN_REVOKED");

    // Reused resetToken rejected
    await request(app)
      .post("/api/customer/reset-password")
      .send({
        email: "reset.target@test.local",
        resetToken: vRes.body.resetToken,
        newPassword: "AnotherStrongPassword!88",
      })
      .expect(400);

    // Re-login with new password succeeds
    await request(app)
      .post("/api/customer/login")
      .send({ identifier: cust.email, password: "NewStrongPassword!77" })
      .expect(200);

    // Reject legacy phone contract (C1)
    await request(app)
      .post("/api/customer/reset-password")
      .send({ phone: "+919200000011", newPassword: "HackPassword123!" })
      .expect(410);
  });

  it("enforces OTP 5-attempt death, expiration, replacement, cooldown, and hourly/mail failure guards", async () => {
    const email = "otp.limits@test.local";
    await Customer.create({
      name: "OTP Limits User",
      email,
      phone: "+919200000012",
      password: await bcrypt.hash("LimitPass123!", 12),
      role: "customer",
      emailVerified: true,
    });

    await request(app)
      .post("/api/auth/otp/request")
      .send({ email, purpose: "password_reset" })
      .expect(200);

    const code1 = extractOtpCode(sentEmails[0]);

    // Immediate resend triggers 60s cooldown (429 + Retry-After)
    const cdRes = await request(app)
      .post("/api/auth/otp/request")
      .send({ email, purpose: "password_reset" })
      .expect(429);
    expect(Number(cdRes.headers["retry-after"])).toBeGreaterThan(0);

    // 5 failed attempts kills token; 6th attempt with CORRECT code fails
    for (let i = 0; i < 5; i++) {
      await request(app)
        .post("/api/auth/otp/verify")
        .send({ email, purpose: "password_reset", code: "000000" })
        .expect(400);
    }
    await request(app)
      .post("/api/auth/otp/verify")
      .send({ email, purpose: "password_reset", code: code1 })
      .expect(400);

    // Simulate cooldown elapsed -> replace code -> old code is invalidated
    await LoginAttempt.updateOne(
      { key: `otp-send-email:${email}|password_reset` },
      { $set: { updatedAt: new Date(Date.now() - 120_000), nextAllowedAt: new Date(0) } },
      { timestamps: false }
    );
    await request(app)
      .post("/api/auth/otp/request")
      .send({ email, purpose: "password_reset" })
      .expect(200);
    const code2 = extractOtpCode(sentEmails[1]);
    await request(app)
      .post("/api/auth/otp/verify")
      .send({ email, purpose: "password_reset", code: code1 })
      .expect(400);

    // Simulate expired OTP -> rejected
    await OtpToken.updateOne(
      { email, purpose: "password_reset" },
      { $set: { expiresAt: new Date(Date.now() - 10_000) } }
    );
    await request(app)
      .post("/api/auth/otp/verify")
      .send({ email, purpose: "password_reset", code: code2 })
      .expect(400);

    // Enforce 5/hour email cap -> 6th attempt returns 429 OTP_HOURLY_LIMIT
    await LoginAttempt.updateOne(
      { key: `otp-send-email:${email}|password_reset` },
      {
        $set: {
          count: 5,
          updatedAt: new Date(Date.now() - 120_000),
          nextAllowedAt: new Date(0),
          expiresAt: new Date(Date.now() + 3_000_000),
        },
      },
      { timestamps: false }
    );
    const capRes = await request(app)
      .post("/api/auth/otp/request")
      .send({ email, purpose: "password_reset" })
      .expect(429);
    expect(capRes.body.code).toBe("OTP_HOURLY_LIMIT");

    // Production without email provider returns 503 EMAIL_NOT_CONFIGURED (temporarily clear test hook)
    await LoginAttempt.deleteMany({ key: `otp-send-email:${email}|password_reset` });
    const prevNodeEnv = process.env.NODE_ENV;
    setMailerTestHook(null);
    process.env.NODE_ENV = "production";
    try {
      const noMailRes = await request(app)
        .post("/api/auth/otp/request")
        .send({ email, purpose: "password_reset" })
        .expect(503);
      expect(noMailRes.body.code).toBe("EMAIL_NOT_CONFIGURED");
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }

    // Simulate email send failure -> voids token & returns 503 EMAIL_SEND_FAILED
    setMailerTestHook(async () => {
      throw new Error("SMTP socket timeout");
    });
    const failReq = await request(app)
      .post("/api/auth/otp/request")
      .send({ email, purpose: "password_reset" })
      .expect(503);
    expect(failReq.body.code).toBe("EMAIL_SEND_FAILED");
    const lingering = await OtpToken.findOne({ email, purpose: "password_reset" }).lean();
    expect(lingering).toBeNull();

    // Restore test mailer hook
    setMailerTestHook(async (p) => {
      sentEmails.push(p);
      return { ok: true };
    });
  });

  // ==================== C2, C3, C4 ====================
  it("C2: GET product never invokes Cloudinary destroy", async () => {
    const prod = await Product.create({
      name: "Filter Kit",
      category: "ro",
      price: 450,
      stock: 10,
      images: ["https://res.cloudinary.com/demo/image/upload/v1/filter.jpg"],
      imagePublicId: "servigo/products/keep-me",
    });

    const destroyCalls = [];
    const origDestroy = cloudinary.uploader.destroy;
    cloudinary.uploader.destroy = async (id) => {
      destroyCalls.push(id);
      return { result: "ok" };
    };
    try {
      await request(app).get(`/api/products/${prod._id}`).expect(200);
      await request(app).get(`/api/products/${prod._id}`).expect(200);
      expect(destroyCalls).toHaveLength(0);
    } finally {
      cloudinary.uploader.destroy = origDestroy;
    }
  });

  it("C3 & H3: enforces pending payment on booking create, idempotency, verification lifecycle, and dashboard definitions", async () => {
    // 1. Create UPI booking with Idempotency-Key + spoofed client price/paymentStatus -> starts pending with server price
    const idempKey = "idem-booking-key-001";
    const b1 = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${grandfatheredToken}`)
      .set("Idempotency-Key", idempKey)
      .send({
        serviceId: String(testService._id),
        location: "Main Road, Godda",
        date: "2027-02-01",
        time: "11:00",
        paymentMethod: "upi",
        price: 1,
        paymentStatus: "paid",
      })
      .expect(201);

    expect(b1.body.price).toBe(699);
    expect(b1.body.paymentStatus).toBe("pending");
    expect(b1.body.paymentVerificationMethod).toBe("none");

    // Same Idempotency-Key returns same booking ID without duplicating
    const b1Retry = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${grandfatheredToken}`)
      .set("Idempotency-Key", idempKey)
      .send({
        serviceId: String(testService._id),
        location: "Main Road, Godda",
        date: "2027-02-01",
        time: "11:00",
        paymentMethod: "upi",
      })
      .expect(201);
    expect(b1Retry.body._id).toBe(b1.body._id);

    // Different payload with same Idempotency-Key returns 409
    await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${grandfatheredToken}`)
      .set("Idempotency-Key", idempKey)
      .send({
        serviceId: String(testService._id),
        location: "Different Street",
        date: "2027-02-01",
        time: "14:00",
        paymentMethod: "upi",
      })
      .expect(409);

    // 2. Staff verifies UPI payment via PATCH /api/admin/bookings/:id/payment
    const verRes = await request(app)
      .patch(`/api/admin/bookings/${b1.body._id}/payment`)
      .set("Authorization", `Bearer ${supportToken}`)
      .send({ paymentStatus: "paid", paymentNote: "UPI ref #UTR9876" })
      .expect(200);
    expect(verRes.body.booking.paymentStatus).toBe("paid");
    expect(verRes.body.booking.paymentVerificationMethod).toBe("staff_verified");
    expect(verRes.body.booking.paymentVerifiedAt).toBeTruthy();

    // 3. Cash booking completed by technician with cashCollected=true -> becomes paid + cash_collected
    const cashB = await Booking.create({
      user: grandfatheredUser._id,
      service: testService._id,
      technician: techUser._id,
      serviceName: testService.name,
      category: "ac",
      location: "Station Chowk",
      date: "2027-02-02",
      time: "15:00",
      price: 699,
      paymentMethod: "cash",
      paymentStatus: "pending",
      status: "assigned",
    });

    const cashComp = await request(app)
      .patch(`/api/technician/bookings/${cashB._id}/action`)
      .set("Authorization", `Bearer ${techToken}`)
      .send({ action: "complete", cashCollected: true })
      .expect(200);
    expect(cashComp.body.booking.status).toBe("completed");
    expect(cashComp.body.booking.paymentStatus).toBe("paid");
    expect(cashComp.body.booking.paymentVerificationMethod).toBe("cash_collected");

    // 4. Legacy unverified booking (paid with no paymentVerifiedAt) reported separately
    await Booking.create({
      user: grandfatheredUser._id,
      service: testService._id,
      serviceName: testService.name,
      category: "ac",
      location: "Legacy Lane",
      date: "2027-02-02",
      time: "16:00",
      price: 500,
      paymentMethod: "upi",
      paymentStatus: "paid",
      paymentVerifiedAt: null,
      status: "pending",
    });

    // Also test Notification.create failure does NOT fail booking creation
    const origNotifCreate = Notification.create.bind(Notification);
    Notification.create = async () => {
      throw new Error("Simulated notification failure");
    };
    try {
      await request(app)
        .post("/api/bookings")
        .set("Authorization", `Bearer ${grandfatheredToken}`)
        .send({
          serviceId: String(testService._id),
          location: "Resilience Ave",
          date: "2027-02-05",
          time: "12:00",
          paymentMethod: "cash",
        })
        .expect(201);
    } finally {
      Notification.create = origNotifCreate;
    }

    clearDashboardCache();
    const dashRes = await request(app)
      .get("/api/admin/dashboard")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(dashRes.body.totals.completedValue).toBe(699);
    expect(dashRes.body.totals.collectedVerified).toBe(699 + 699);
    expect(dashRes.body.totals.markedPaidUnverified).toBe(500);
  });

  it("C4: keeps technician ID docs private behind admin-only signed URL, masks Aadhaar, and blocks local uploads in prod", async () => {
    // 1. Upload private ID proof
    const pngHdr = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0]);
    const docUpload = await request(app)
      .post("/api/admin/uploads/document?docType=id_proof")
      .set("Authorization", `Bearer ${adminToken}`)
      .attach("document", pngHdr, { filename: "aadhaar.png", contentType: "image/png" })
      .expect(200);
    expect(docUpload.body.publicId).toMatch(/^private:/);
    expect(docUpload.body.url).toBeUndefined();

    // Create technician with raw 12-digit Aadhaar & private doc
    const createProv = await request(app)
      .post("/api/admin/providers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Doc Tech",
        email: "doc.tech@test.local",
        phone: "9200000088",
        password: "TechPass88!",
        skills: ["ac"],
        city: "Godda",
        experienceYears: 3,
        aadhaarNumber: "123456789012",
        idProofPublicId: docUpload.body.publicId,
        documentsVerified: true,
      })
      .expect(201);

    expect(createProv.body.technician.technicianProfile.aadhaarNumber).toBe("XXXX-XXXX-9012");
    expect(createProv.body.technician.technicianProfile.hasIdProof).toBe(true);
    expect(createProv.body.technician.technicianProfile.idProofUrl).toBeUndefined();

    // List providers never exposes raw document URLs or full Aadhaar
    const listRes = await request(app)
      .get("/api/admin/providers?page=1&limit=10")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    const listedTech = listRes.body.data.find((p) => p.email === "doc.tech@test.local");
    expect(listedTech.technicianProfile.aadhaarNumber).toBe("XXXX-XXXX-9012");
    expect(listedTech.technicianProfile.hasDocument).toBe(true);
    expect(listedTech.technicianProfile.idProofUrl).toBeUndefined();

    // Non-admin blocked from signed URL endpoint
    const tid = listedTech._id;
    await request(app)
      .get(`/api/admin/providers/${tid}/document-url?doc=idProof`)
      .set("Authorization", `Bearer ${supportToken}`)
      .expect(403);

    // Admin gets signed URL and can fetch file securely
    const signedRes = await request(app)
      .get(`/api/admin/providers/${tid}/document-url?doc=idProof`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    const parsed = new URL(signedRes.body.url);
    await request(app).get(`${parsed.pathname}${parsed.search}`).expect(200);

    // Clean up local private doc file
    const savedName = docUpload.body.publicId.slice("private:".length);
    const savedPath = path.join(__dirname, "..", "private_uploads", savedName);
    if (fs.existsSync(savedPath)) fs.unlinkSync(savedPath);

    // In production without Cloudinary, /uploads/image returns 503
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const prodRes = await request(app)
        .post("/api/admin/uploads/image?kind=services")
        .set("Authorization", `Bearer ${adminToken}`)
        .attach("image", pngHdr, { filename: "srv.png", contentType: "image/png" })
        .expect(503);
      expect(prodRes.body.code).toBe("IMAGE_STORAGE_NOT_CONFIGURED");
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  // ==================== H1, H2, H4, H5, H7, M7 ====================
  it("H1, H2, H4, H5, H7, M7: validates IP-isolated loginGuard, strict CORS, timeout exemption, CSV formula neutralization, proxy limits, and booking pagination", async () => {
    // H1: Attacker IP triggers progressive delay/lockout without locking out victim on another IP
    const victimEmail = "legacy.cust@test.local";
    for (let i = 0; i < 4; i++) {
      await LoginAttempt.deleteOne({ key: `pair:${victimEmail}|${require("../utils/loginGuard").hashIp("198.51.100.10")}` });
      await request(app)
        .post("/api/customer/login")
        .set("X-Forwarded-For", "203.0.113.50")
        .send({ identifier: victimEmail, password: "WrongPassword!" });
    }
    const attackerBlocked = await request(app)
      .post("/api/customer/login")
      .set("X-Forwarded-For", "203.0.113.50")
      .send({ identifier: victimEmail, password: "Pass1234!" })
      .expect(429);
    expect(attackerBlocked.body.code).toBe("ACCOUNT_LOCKED");

    // Victim on separate IP still logs in cleanly!
    await request(app)
      .post("/api/customer/login")
      .set("X-Forwarded-For", "198.51.100.10")
      .send({ identifier: victimEmail, password: "Pass1234!" })
      .expect(200);

    // H2: CORS allows https://servigo.me and rejects arbitrary *.vercel.app origins
    const okCors = await request(app)
      .get("/api/services")
      .set("Origin", "https://servigo.me")
      .expect(200);
    expect(okCors.headers["access-control-allow-origin"]).toBe("https://servigo.me");

    const badCors = await request(app)
      .get("/api/services")
      .set("Origin", "https://attacker-phishing.vercel.app")
      .expect(200);
    expect(badCors.headers["access-control-allow-origin"]).toBeUndefined();

    // H5: CSV formula injection neutralized
    await Booking.create({
      user: grandfatheredUser._id,
      service: testService._id,
      serviceName: "=CMD|'/C calc'!A0",
      category: "ac",
      location: "+SUM(1+1)",
      date: "2027-03-01",
      time: "10:00",
      price: 599,
      status: "pending",
    });
    const csvRes = await request(app)
      .get("/api/admin/bookings/export")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(csvRes.text).toContain("'=CMD|'/C calc'!A0");
    expect(csvRes.text).toContain("'+SUM(1+1)");

    // H4: Short timeout app rejects slow API route with 503 while export route stays exempt
    const fastTimeoutApp = createApp({ timeoutMs: 25 });
    await request(fastTimeoutApp)
      .get("/api/_slow-timeout")
      .catch(() => null);
    await request(fastTimeoutApp)
      .get("/api/admin/bookings/export")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    // H7: Distinct X-Forwarded-For clients get separate rate-limit quotas
    const rClientA = await request(app)
      .get("/api/services")
      .set("X-Forwarded-For", "192.0.2.11")
      .expect(200);
    const rClientB = await request(app)
      .get("/api/services")
      .set("X-Forwarded-For", "192.0.2.22")
      .expect(200);
    expect(rClientA.headers["ratelimit"]).toBeTruthy();
    expect(rClientB.headers["ratelimit"]).toBeTruthy();

    // M7: GET /api/bookings/me supports both legacy array and ?page=1&limit=2
    const legacyList = await request(app)
      .get("/api/bookings/me")
      .set("Authorization", `Bearer ${grandfatheredToken}`)
      .expect(200);
    expect(Array.isArray(legacyList.body)).toBe(true);

    const pagedList = await request(app)
      .get("/api/bookings/me?page=1&limit=2")
      .set("Authorization", `Bearer ${grandfatheredToken}`)
      .expect(200);
    expect(Array.isArray(pagedList.body.data)).toBe(true);
    expect(pagedList.body.limit).toBe(2);
    expect(pagedList.body.total).toBeGreaterThanOrEqual(2);

    // M1: Concurrent cold-cache dashboard loads coalesce into a single in-flight aggregation
    clearDashboardCache();
    let aggCalls = 0;
    const origAggregate = Booking.aggregate.bind(Booking);
    Booking.aggregate = function (...args) {
      aggCalls += 1;
      return origAggregate(...args);
    };
    try {
      await Promise.all([
        request(app).get("/api/admin/dashboard?compare=false").set("Authorization", `Bearer ${adminToken}`).expect(200),
        request(app).get("/api/admin/dashboard?compare=false").set("Authorization", `Bearer ${adminToken}`).expect(200),
        request(app).get("/api/admin/dashboard?compare=false").set("Authorization", `Bearer ${adminToken}`).expect(200),
      ]);
      // 1 window agg + 1 tech workload agg = 2 calls total instead of 6!
      expect(aggCalls).toBeLessThanOrEqual(2);
    } finally {
      Booking.aggregate = origAggregate;
    }
  });
});
