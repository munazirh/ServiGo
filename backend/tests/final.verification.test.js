import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import request from "supertest";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "final_verif_jwt_secret_key_32_characters_ok";
process.env.OTP_SECRET = "final_verif_otp_secret_key_32_characters_ok";
const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/servigo_test_final_verif";

const { assertLocalMongoUri, connectDatabase, closeDatabase } = require("../config/db");
const { createApp } = require("../app");
const Customer = require("../models/Customer");
const Service = require("../models/Service");
const Booking = require("../models/Booking");
const OtpToken = require("../models/OtpToken");
const LoginAttempt = require("../models/LoginAttempt");
const AuditLog = require("../models/AuditLog");
const { setMailerTestHook } = require("../services/mailer");
const { scrubSentryEvent } = require("../config/sentry");
const { run: runIndexScript, computeIndexDiff } = require("../scripts/ops/create-indexes");
const { runMigration: runKycMigration } = require("../scripts/migrations/migrate-kyc-to-private");

let app;
let adminToken;
let supportToken;
let serviceDoc;
let techDoc;
let techToken;
const sentOtpEmails = [];
const tempCleanupPaths = [];

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const VALID_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");

describe("Final Verification Pass (Items 1-10)", () => {
  beforeAll(async () => {
    assertLocalMongoUri(TEST_MONGO_URI, false);
    await connectDatabase(TEST_MONGO_URI);
    await mongoose.connection.dropDatabase();

    setMailerTestHook(async (payload) => {
      sentOtpEmails.push(payload);
      return { ok: true };
    });

    const pwdHash = await bcrypt.hash("StaffPass123!", 12);
    const [admin, support, tech] = await Customer.create([
      {
        name: "Verif Admin",
        email: "verif.admin@servigo.local",
        phone: "+919000011101",
        password: pwdHash,
        role: "admin",
        isApproved: true,
      },
      {
        name: "Verif Support",
        email: "verif.support@servigo.local",
        phone: "+919000011102",
        password: pwdHash,
        role: "support",
        isApproved: true,
      },
      {
        name: "Verif Tech",
        email: "verif.tech@servigo.local",
        phone: "+919000011103",
        password: pwdHash,
        role: "technician",
        isApproved: true,
        technicianProfile: {
          city: "Godda",
          skills: ["ac"],
          documentsVerified: true,
        },
      },
    ]);

    techDoc = tech;
    adminToken = jwt.sign({ id: admin._id, role: "admin", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" });
    supportToken = jwt.sign({ id: support._id, role: "support", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" });
    techToken = jwt.sign({ id: tech._id, role: "technician", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "1d" });

    serviceDoc = await Service.create({
      name: "AC Deep Clean",
      description: "Jet wash clean",
      price: 799,
      category: "ac",
      isActive: true,
      isDeleted: false,
    });

    app = createApp();
  });

  beforeEach(async () => {
    sentOtpEmails.length = 0;
    await Promise.all([
      OtpToken.deleteMany({}),
      LoginAttempt.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    setMailerTestHook(null);
    for (const p of tempCleanupPaths) {
      await fs.promises.rm(p, { force: true }).catch(() => {});
    }
    await mongoose.connection.dropDatabase();
    await closeDatabase();
  });

  // ITEM 1: Legacy KYC upload disabled + private migration script
  it("Item 1: disables PDF/KYC docs on POST /api/admin/upload and migrates /uploads KYC docs to private storage", async () => {
    const pdfRes = await request(app)
      .post("/api/admin/upload")
      .set("Authorization", `Bearer ${supportToken}`)
      .attach("image", VALID_PDF, { filename: "aadhaar.pdf", contentType: "application/pdf" });
    expect(pdfRes.status).toBe(410);
    expect(pdfRes.body.code).toBe("LEGACY_DOC_UPLOAD_DISABLED");

    const docHintRes = await request(app)
      .post("/api/admin/upload?docType=id_proof")
      .set("Authorization", `Bearer ${adminToken}`)
      .attach("image", VALID_PNG, { filename: "id.png", contentType: "image/png" });
    expect(docHintRes.status).toBe(410);
    expect(docHintRes.body.code).toBe("LEGACY_DOC_UPLOAD_DISABLED");

    // Image-only legacy fallback still works in dev/test when valid PNG image
    const imgRes = await request(app)
      .post("/api/admin/upload")
      .set("Authorization", `Bearer ${supportToken}`)
      .attach("image", VALID_PNG, { filename: "service.png", contentType: "image/png" });
    expect(imgRes.status).toBe(200);
    expect(imgRes.body.filename).toBeTruthy();
    tempCleanupPaths.push(path.join(__dirname, "..", "uploads", imgRes.body.filename));

    // Seed a technician with legacy /uploads KYC path and verify dry-run + --apply migration
    const uploadsDir = path.join(__dirname, "..", "uploads");
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    const legacyName = `legacy-kyc-${Date.now()}.pdf`;
    const legacyDiskPath = path.join(uploadsDir, legacyName);
    await fs.promises.writeFile(legacyDiskPath, VALID_PDF);
    tempCleanupPaths.push(legacyDiskPath);

    const legacyTech = await Customer.create({
      name: "Legacy KYC Tech",
      email: "legacy.kyc@servigo.local",
      phone: "+919000022201",
      password: await bcrypt.hash("TechPass123!", 12),
      role: "technician",
      isApproved: true,
      technicianProfile: {
        idProofUrl: `https://api.servigo.me/uploads/${legacyName}`,
        documentsVerified: true,
      },
    });

    const dry = await runKycMigration({ uri: TEST_MONGO_URI, apply: false, silent: true });
    expect(dry.wouldMigrateFields).toBe(1);
    expect(dry.oldFilesToDeleteManually).toContain(legacyDiskPath);

    const applied = await runKycMigration({ uri: TEST_MONGO_URI, apply: true, silent: true });
    expect(applied.migratedFields).toBe(1);
    expect(fs.existsSync(legacyDiskPath)).toBe(true); // Never deletes old files automatically

    const updated = await Customer.findById(legacyTech._id).lean();
    expect(updated.technicianProfile.idProofPublicId).toMatch(/^private:/);
    expect(updated.technicianProfile.idProofUrl).toBe("");
    const migratedPrivateName = updated.technicianProfile.idProofPublicId.slice("private:".length);
    tempCleanupPaths.push(path.join(__dirname, "..", "private_uploads", migratedPrivateName));
  });

  // ITEM 2 & ITEM 4b: Index diff + conflict check refusal + full index coverage
  it("Items 2 & 4b: create-indexes refuses canonical phone conflicts and syncs all declared schema & TTL indexes", async () => {
    // Insert raw conflicting legacy "9000033301" and canonical "+919000033301" directly in Mongo collection
    await Customer.collection.insertMany([
      {
        name: "Dup A",
        email: "dup.a@servigo.local",
        phone: "9000033301",
        password: "hash",
        role: "customer",
      },
      {
        name: "Dup B",
        email: "dup.b@servigo.local",
        phone: "+919000033301",
        password: "hash",
        role: "customer",
      },
    ]);

    await expect(
      runIndexScript({ uri: TEST_MONGO_URI, dryRun: false, silent: true })
    ).rejects.toThrow(/Refusing to create unique indexes/);

    await Customer.collection.deleteMany({ email: { $in: ["dup.a@servigo.local", "dup.b@servigo.local"] } });

    const synced = await runIndexScript({ uri: TEST_MONGO_URI, dryRun: false, silent: true });
    expect(synced.hasConflicts).toBe(false);

    const diffAfter = synced.afterDiff || (await computeIndexDiff());
    for (const entry of diffAfter) {
      expect(entry.missing).toEqual([]);
      expect(entry.mismatched).toEqual([]);
    }

    const otpEntry = diffAfter.find((d) => d.name === "OtpToken");
    const otpIndexes = await OtpToken.collection.indexes();
    expect(otpEntry.matched.length).toBeGreaterThanOrEqual(4);
    expect(otpIndexes.some((i) => i.key.email === 1 && i.key.purpose === 1 && i.unique === true)).toBe(true);
    expect(otpIndexes.some((i) => i.key.expiresAt === 1 && i.expireAfterSeconds === 0)).toBe(true);

    const attemptIndexes = await LoginAttempt.collection.indexes();
    expect(attemptIndexes.some((i) => i.key.expiresAt === 1 && i.expireAfterSeconds === 0)).toBe(true);
  });

  // ITEM 4a: Legacy 10-digit and +91 phone parity across login, register, caller search & profile
  it("Item 4: login, register conflict, caller search & caller profile match both XXXXXXXXXX and +91XXXXXXXXXX", async () => {
    const legacyPhone = "9123456789";
    const hash = await bcrypt.hash("LegacyUser123!", 12);
    // Insert raw legacy 10-digit user bypassing setter normalization
    await Customer.collection.insertOne({
      name: "Legacy Phone User",
      email: "legacy.phone@servigo.local",
      phone: legacyPhone,
      password: hash,
      role: "customer",
      isApproved: true,
      isBlocked: false,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Login using +91 prefix matches stored 10-digit
    const loginPlus = await request(app)
      .post("/api/customer/login")
      .send({ identifier: `+91${legacyPhone}`, password: "LegacyUser123!" });
    if (loginPlus.status !== 200) throw new Error(`loginPlus failed: ${loginPlus.status} ${JSON.stringify(loginPlus.body)}`);
    expect(loginPlus.status).toBe(200);

    // Login using 10-digit matches too
    const loginTen = await request(app)
      .post("/api/customer/login")
      .send({ identifier: legacyPhone, password: "LegacyUser123!" });
    expect(loginTen.status).toBe(200);

    // Register with +91 against existing 10-digit returns 409 USER_EXISTS
    const regConflict = await request(app)
      .post("/api/customer/register")
      .send({
        name: "Clash",
        email: "new.clash@servigo.local",
        phone: `+91${legacyPhone}`,
        password: "StrongPassword99!",
      });
    expect(regConflict.status).toBe(409);
    expect(regConflict.body.code).toBe("USER_EXISTS");

    // Caller search finds user whether queried with +91 or 10-digit
    const searchRes = await request(app)
      .get(`/api/admin/support/customers/search?query=${encodeURIComponent(`+91${legacyPhone}`)}`)
      .set("Authorization", `Bearer ${supportToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.some((u) => u.email === "legacy.phone@servigo.local")).toBe(true);

    const profileRes = await request(app)
      .get(`/api/admin/support/customers/profile?query=${legacyPhone}`)
      .set("Authorization", `Bearer ${supportToken}`);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.customer.email).toBe("legacy.phone@servigo.local");
  });

  // ITEM 5: Anti-enumeration checks & timing parity
  it("Item 5: enforces post-password EMAIL_NOT_VERIFIED, uniform register conflicts, and uniform OTP request", async () => {
    const reg = await request(app)
      .post("/api/customer/register")
      .send({
        name: "Enum Test",
        email: "enum.user@servigo.local",
        phone: "+919111222333",
        password: "ValidPassword9!",
      });
    expect(reg.status).toBe(201);

    // Wrong password for unverified user MUST NOT return EMAIL_NOT_VERIFIED
    const wrongPwd = await request(app)
      .post("/api/customer/login")
      .send({ identifier: "enum.user@servigo.local", password: "WrongPassword9!" });
    expect(wrongPwd.status).toBe(400);
    expect(wrongPwd.body.code).toBe("INVALID_CREDENTIALS");

    // Unknown user login returns same status/code and comparable timing (runs dummy bcrypt)
    const tUnknownStart = Date.now();
    const unknownRes = await request(app)
      .post("/api/customer/login")
      .send({ identifier: "nobody.here@servigo.local", password: "WrongPassword9!" });
    const tUnknownMs = Date.now() - tUnknownStart;
    expect(unknownRes.status).toBe(400);
    expect(unknownRes.body.code).toBe("INVALID_CREDENTIALS");
    expect(tUnknownMs).toBeGreaterThanOrEqual(40); // Actually performed cost-12 compare

    // Correct password for unverified user -> 403 EMAIL_NOT_VERIFIED
    const correctPwd = await request(app)
      .post("/api/customer/login")
      .send({ identifier: "enum.user@servigo.local", password: "ValidPassword9!" });
    expect(correctPwd.status).toBe(403);
    expect(correctPwd.body.code).toBe("EMAIL_NOT_VERIFIED");

    // Register conflicts on existing email vs existing phone return identical body/message
    const dupEmail = await request(app)
      .post("/api/customer/register")
      .send({
        name: "Dup Email",
        email: "enum.user@servigo.local",
        phone: "+919111222999",
        password: "ValidPassword9!",
      });
    const dupPhone = await request(app)
      .post("/api/customer/register")
      .send({
        name: "Dup Phone",
        email: "fresh.email@servigo.local",
        phone: "+919111222333",
        password: "ValidPassword9!",
      });
    expect(dupEmail.status).toBe(409);
    expect(dupPhone.status).toBe(409);
    expect(dupEmail.body.code).toBe(dupPhone.body.code);
    expect(dupEmail.body.message).toBe(dupPhone.body.message);

    // Known vs unknown password_reset OTP request return identical 200 payload
    const otpKnown = await request(app)
      .post("/api/auth/otp/request")
      .send({ email: "enum.user@servigo.local", purpose: "password_reset" });
    const otpUnknown = await request(app)
      .post("/api/auth/otp/request")
      .send({ email: "unknown.enum@servigo.local", purpose: "password_reset" });
    expect(otpKnown.status).toBe(200);
    expect(otpUnknown.status).toBe(200);
    expect(otpKnown.body.message).toBe(otpUnknown.body.message);
  });

  // ITEM 7: Development-only GET /api/debug/ip
  it("Item 7: mounts GET /api/debug/ip ONLY when NODE_ENV=development", async () => {
    const prodRes = await request(app).get("/api/debug/ip");
    expect(prodRes.status).toBe(404);

    const prevEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "development";
      const devApp = createApp();
      // With TRUST_PROXY=1, rightmost hop (proxy-observed client IP) is trusted
      const devSingleHop = await request(devApp)
        .get("/api/debug/ip")
        .set("X-Forwarded-For", "203.0.113.9");
      expect(devSingleHop.status).toBe(200);
      expect(devSingleHop.body.ip).toBe("203.0.113.9");

      const devMultiHop = await request(devApp)
        .get("/api/debug/ip")
        .set("X-Forwarded-For", "203.0.113.9, 10.0.0.1");
      expect(devMultiHop.status).toBe(200);
      expect(devMultiHop.body.ip).toBe("10.0.0.1");
      expect(devMultiHop.body.ips).toEqual(["10.0.0.1"]);
      expect(devMultiHop.body.xForwardedFor).toBe("203.0.113.9, 10.0.0.1");

      process.env.NODE_ENV = "production";
      const realProdApp = createApp();
      const blockedProdRes = await request(realProdApp).get("/api/debug/ip");
      expect(blockedProdRes.status).toBe(404);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  // ITEM 9: End-to-end automated smoke flow (Zero 5xx)
  it("Item 9: full smoke flow across signup+OTP, idempotent booking, dispatch, cash completion, UPI verify & password reset", async () => {
    const custEmail = "smoke.customer@servigo.local";
    const reg = await request(app).post("/api/customer/register").send({
      name: "Smoke Customer",
      email: custEmail,
      phone: "+919222333444",
      password: "SmokePass123!",
    });
    expect(reg.status).toBe(201);

    const signupCode = sentOtpEmails.find((m) => m.to === custEmail)?.text.match(/\b(\d{6})\b/)?.[1];
    expect(signupCode).toBeTruthy();

    const ver = await request(app).post("/api/auth/otp/verify").send({
      email: custEmail,
      purpose: "signup_verify",
      code: signupCode,
    });
    expect(ver.status).toBe(200);
    expect(ver.body.token).toBeTruthy();

    // Customer login
    const login = await request(app).post("/api/customer/login").send({
      identifier: custEmail,
      password: "SmokePass123!",
    });
    expect(login.status).toBe(200);
    const oldCustToken = login.body.token;

    // Double submit cash booking with same Idempotency-Key
    const idempKey = crypto.randomUUID();
    const bookingPayload = {
      serviceId: String(serviceDoc._id),
      location: "Station Road, Godda",
      date: "2027-03-15",
      time: "11:00",
      paymentMethod: "cash",
    };
    const [b1, b2] = await Promise.all([
      request(app)
        .post("/api/bookings")
        .set("Authorization", `Bearer ${oldCustToken}`)
        .set("Idempotency-Key", idempKey)
        .send(bookingPayload),
      request(app)
        .post("/api/bookings")
        .set("Authorization", `Bearer ${oldCustToken}`)
        .set("Idempotency-Key", idempKey)
        .send(bookingPayload),
    ]);
    // Sequential replay check as well
    const b3 = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${oldCustToken}`)
      .set("Idempotency-Key", idempKey)
      .send(bookingPayload);

    expect([201]).toContain(b1.status);
    expect([201]).toContain(b3.status);
    expect(String(b3.body._id)).toBe(String(b1.body._id));
    expect(b1.body.price).toBe(799);
    expect(b1.body.paymentStatus).toBe("pending");

    const cashBookingId = b1.body._id;

    // Admin assigns technician
    const assignRes = await request(app)
      .patch(`/api/admin/bookings/${cashBookingId}/assign`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ technicianId: String(techDoc._id) });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.booking.status).toBe("assigned");

    // Technician accepts & completes with cashCollected: true
    const acceptRes = await request(app)
      .patch(`/api/technician/bookings/${cashBookingId}/action`)
      .set("Authorization", `Bearer ${techToken}`)
      .send({ action: "accept" });
    expect(acceptRes.status).toBe(200);

    const blockedComplete = await request(app)
      .patch(`/api/technician/bookings/${cashBookingId}/action`)
      .set("Authorization", `Bearer ${techToken}`)
      .send({ action: "complete", cashCollected: true });
    expect(blockedComplete.status).toBe(409);

    const confirmFinal = await request(app)
      .post(`/api/bookings/${cashBookingId}/final-amount/confirm`)
      .set("Authorization", `Bearer ${techToken}`)
      .send({});
    expect(confirmFinal.status).toBe(200);

    const recCash = await request(app)
      .post(`/api/technician/bookings/${cashBookingId}/payments/cash`)
      .set("Authorization", `Bearer ${techToken}`)
      .send({ note: "Cash received from customer" });
    expect(recCash.status).toBe(201);

    const custConfirm = await request(app)
      .post(`/api/bookings/${cashBookingId}/payments/${recCash.body.payment.id}/confirm-cash`)
      .set("Authorization", `Bearer ${oldCustToken}`)
      .send({ decision: "confirm" });
    expect(custConfirm.status).toBe(200);

    const completeRes = await request(app)
      .patch(`/api/technician/bookings/${cashBookingId}/action`)
      .set("Authorization", `Bearer ${techToken}`)
      .send({ action: "complete", cashCollected: true });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.booking.status).toBe("completed");
    expect(completeRes.body.booking.paymentStatus).toBe("paid");
    expect(completeRes.body.booking.paymentVerificationMethod).toBe("cash_collected");

    // Create UPI booking & verify payment via staff
    const upiRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${oldCustToken}`)
      .set("Idempotency-Key", crypto.randomUUID())
      .send({
        serviceId: String(serviceDoc._id),
        location: "Main Market, Godda",
        date: "2027-03-16",
        time: "14:00",
        paymentMethod: "upi",
      });
    expect(upiRes.status).toBe(201);
    expect(upiRes.body.paymentStatus).toBe("pending");

    const staffVerify = await request(app)
      .patch(`/api/admin/bookings/${upiRes.body._id}/payment`)
      .set("Authorization", `Bearer ${supportToken}`)
      .send({ paymentStatus: "paid", paymentNote: "UPI ref 44332211" });
    expect(staffVerify.status).toBe(200);
    expect(staffVerify.body.booking.paymentVerificationMethod).toBe("staff_verified");
    expect(staffVerify.body.booking.paymentVerifiedAt).toBeTruthy();

    const payAudit = await AuditLog.findOne({ action: "booking.payment_verify", entityId: String(upiRes.body._id) }).lean();
    expect(payAudit).toBeTruthy();

    // Reset password via OTP -> old JWT rejected with 401 TOKEN_REVOKED
    const otpReq = await request(app)
      .post("/api/auth/otp/request")
      .send({ email: custEmail, purpose: "password_reset" });
    expect(otpReq.status).toBe(200);
    const resetCode = sentOtpEmails[sentOtpEmails.length - 1]?.text.match(/\b(\d{6})\b/)?.[1];
    expect(resetCode).toBeTruthy();

    const resetVer = await request(app).post("/api/auth/otp/verify").send({
      email: custEmail,
      purpose: "password_reset",
      code: resetCode,
    });
    expect(resetVer.status).toBe(200);
    expect(resetVer.body.resetToken).toBeTruthy();

    const resetDone = await request(app).post("/api/customer/reset-password").send({
      email: custEmail,
      resetToken: resetVer.body.resetToken,
      newPassword: "NewSmokePass456!",
    });
    expect(resetDone.status).toBe(200);

    const revokedRes = await request(app)
      .get("/api/bookings/me")
      .set("Authorization", `Bearer ${oldCustToken}`);
    expect(revokedRes.status).toBe(401);
    expect(revokedRes.body.code).toBe("TOKEN_REVOKED");

    const reLogin = await request(app).post("/api/customer/login").send({
      identifier: custEmail,
      password: "NewSmokePass456!",
    });
    expect(reLogin.status).toBe(200);
  });

  // ITEM 10: Sentry PII scrubber test
  it("Item 10: Sentry event scrubber removes tokens, OTPs, emails, phones, addresses, and KYC numbers", () => {
    const scrubbed = scrubSentryEvent({
      user: { id: "user123", email: "user@example.com", ip_address: "1.2.3.4" },
      request: {
        headers: {
          authorization: "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjEifQ.sig123456",
          "x-forwarded-for": "198.51.100.1",
          "content-type": "application/json",
        },
        data: {
          otp: "123456",
          phone: "+919876543210",
          email: "user@example.com",
          addressLine1: "House 42",
          aadhaarNumber: "123456789012",
        },
      },
      extra: {
        note: "Failure for +919876543210 user@example.com token eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.sig",
      },
    });

    expect(scrubbed.user).toEqual({ id: "user123" });
    expect(scrubbed.request.headers.authorization).toBe("[REDACTED]");
    expect(scrubbed.request.headers["x-forwarded-for"]).toBe("[REDACTED]");
    expect(scrubbed.request.data.otp).toBe("[REDACTED]");
    expect(scrubbed.request.data.phone).toBe("[REDACTED]");
    expect(scrubbed.request.data.email).toBe("[REDACTED]");
    expect(scrubbed.request.data.addressLine1).toBe("[REDACTED]");
    expect(scrubbed.request.data.aadhaarNumber).toBe("[REDACTED]");
    expect(scrubbed.extra.note).not.toContain("9876543210");
    expect(scrubbed.extra.note).not.toContain("user@example.com");
    expect(scrubbed.extra.note).not.toContain("eyJhbGci");
  });

  // POLISH PASS: UPI paymentReference, admin password policy, technician declineReason, & support 403 RBAC
  it("Polish Pass: validates paymentReference lifecycle, enforces strong passwords on admin create, persists declineReason, and blocks support from admin-only endpoints", async () => {
    const custHash = await bcrypt.hash("PolCust123!", 12);
    const cust = await Customer.create({
      name: "Polish Customer",
      email: "polish.cust@servigo.local",
      phone: "+919333444555",
      password: custHash,
      role: "customer",
      isApproved: true,
      emailVerified: true,
    });
    const custToken = jwt.sign(
      { id: String(cust._id), role: "customer", tv: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    // 1) Invalid paymentReference rejected
    const badUtrRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${custToken}`)
      .set("Idempotency-Key", crypto.randomUUID())
      .send({
        serviceId: String(serviceDoc._id),
        location: "Block Chowk, Godda",
        date: "2027-03-18",
        time: "10:00",
        paymentMethod: "upi",
        paymentReference: "bad-ref!",
      });
    expect(badUtrRes.status).toBe(400);

    // 2) Valid paymentReference stored & editable until verified
    const okUtrRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${custToken}`)
      .set("Idempotency-Key", crypto.randomUUID())
      .send({
        serviceId: String(serviceDoc._id),
        location: "Block Chowk, Godda",
        date: "2027-03-18",
        time: "10:00",
        paymentMethod: "upi",
        paymentReference: "UTR9988776655",
      });
    expect(okUtrRes.status).toBe(201);
    expect(okUtrRes.body.paymentReference).toBe("UTR9988776655");

    const patchUtrRes = await request(app)
      .patch(`/api/bookings/${okUtrRes.body._id}/payment-reference`)
      .set("Authorization", `Bearer ${custToken}`)
      .send({ paymentReference: "utr1122334455" });
    expect(patchUtrRes.status).toBe(200);
    expect(patchUtrRes.body.booking.paymentReference).toBe("UTR1122334455");

    // Technician cannot modify customer paymentReference
    const forbiddenUtr = await request(app)
      .patch(`/api/bookings/${okUtrRes.body._id}/payment-reference`)
      .set("Authorization", `Bearer ${techToken}`)
      .send({ paymentReference: "UTR0000000000" });
    expect(forbiddenUtr.status).toBe(403);

    // Verify UPI via staff -> subsequent UTR edit blocked (409)
    const staffPayVerify = await request(app)
      .patch(`/api/admin/bookings/${okUtrRes.body._id}/payment`)
      .set("Authorization", `Bearer ${supportToken}`)
      .send({ paymentStatus: "paid" });
    expect(staffPayVerify.status).toBe(200);

    const lockedUtr = await request(app)
      .patch(`/api/bookings/${okUtrRes.body._id}/payment-reference`)
      .set("Authorization", `Bearer ${custToken}`)
      .send({ paymentReference: "UTR5555555555" });
    expect(lockedUtr.status).toBe(409);

    // 3) Technician reject stores declineReason
    await request(app)
      .patch(`/api/admin/bookings/${okUtrRes.body._id}/assign`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ technicianId: String(techDoc._id) });

    const declineRes = await request(app)
      .patch(`/api/technician/bookings/${okUtrRes.body._id}/action`)
      .set("Authorization", `Bearer ${techToken}`)
      .send({ action: "reject", declineReason: "Too far from current route" });
    expect(declineRes.status).toBe(200);
    expect(declineRes.body.booking.status).toBe("pending");
    expect(declineRes.body.booking.declineReason).toBe("Too far from current route");

    // 4) Admin provider & support creation enforce strong password policy
    const weakProv = await request(app)
      .post("/api/admin/providers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Weak Tech",
        email: "weak.tech@servigo.local",
        phone: "+919444555666",
        password: "short",
        city: "Godda",
        skills: ["ac"],
      });
    expect(weakProv.status).toBe(400);

    const weakSupport = await request(app)
      .post("/api/admin/staff/support")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Weak Support",
        email: "weak.support@servigo.local",
        phone: "+919444555777",
        password: "password",
      });
    expect(weakSupport.status).toBe(400);

    // 5) Support role strictly gets 403 on adminOnly routes
    const supportBlockUser = await request(app)
      .patch(`/api/admin/users/${String(cust._id)}/block`)
      .set("Authorization", `Bearer ${supportToken}`)
      .send({ isBlocked: true });
    expect(supportBlockUser.status).toBe(403);

    const supportCreateProv = await request(app)
      .post("/api/admin/providers")
      .set("Authorization", `Bearer ${supportToken}`)
      .send({
        name: "Sup Tech",
        email: "sup.tech@servigo.local",
        phone: "+919444555888",
        password: "StrongPass99!",
        city: "Godda",
        skills: ["ac"],
      });
    expect(supportCreateProv.status).toBe(403);

    const supportCreateService = await request(app)
      .post("/api/admin/services")
      .set("Authorization", `Bearer ${supportToken}`)
      .send({ name: "Test Service", category: "ac", price: 499 });
    expect(supportCreateService.status).toBe(403);

    const supportAnalytics = await request(app)
      .get("/api/admin/analytics")
      .set("Authorization", `Bearer ${supportToken}`);
    expect(supportAnalytics.status).toBe(403);

    const supportCreateProduct = await request(app)
      .post("/api/products/add")
      .set("Authorization", `Bearer ${supportToken}`)
      .send({ name: "Test Part", category: "ac", price: 299, stock: 5 });
    expect(supportCreateProduct.status).toBe(403);

    const supportDocUrl = await request(app)
      .get(`/api/admin/providers/${String(techDoc._id)}/document-url?kind=idProof`)
      .set("Authorization", `Bearer ${supportToken}`);
    expect(supportDocUrl.status).toBe(403);
  });

  it("UPI online checkout abandon marks order failed/cancelled and excludes it from admin & customer feeds", async () => {
    const custHash = await bcrypt.hash("FailCust123!", 12);
    const cust = await Customer.create({
      name: "Failed UPI Cust",
      email: "fail.upi@servigo.local",
      phone: "+919333555666",
      password: custHash,
      role: "customer",
      isApproved: true,
      emailVerified: true,
    });
    const custToken = jwt.sign(
      { id: String(cust._id), role: "customer", tv: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    const createRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${custToken}`)
      .set("Idempotency-Key", crypto.randomUUID())
      .send({
        serviceId: String(serviceDoc._id),
        location: "Main Chowk, Godda",
        date: "2027-04-12",
        time: "15:00",
        paymentMethod: "upi",
      });
    expect(createRes.status).toBe(201);
    const bookingId = String(createRes.body._id);

    const abandonRes = await request(app)
      .post(`/api/payments/razorpay/bookings/${bookingId}/abandon`)
      .set("Authorization", `Bearer ${custToken}`)
      .send({ reason: "Customer cancelled Razorpay UPI checkout." });
    expect(abandonRes.status).toBe(200);
    expect(abandonRes.body.abandoned).toBe(true);

    const dbBooking = await Booking.findById(bookingId).lean();
    expect(dbBooking.paymentStatus).toBe("failed");
    expect(dbBooking.status).toBe("cancelled");

    const meRes = await request(app)
      .get("/api/bookings/me")
      .set("Authorization", `Bearer ${custToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.some((b) => String(b._id) === bookingId)).toBe(false);

    const adminListRes = await request(app)
      .get("/api/admin/bookings")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminListRes.status).toBe(200);
    expect(adminListRes.body.some((b) => String(b._id) === bookingId)).toBe(false);
  });

  it("New customer and caller bookings start strictly unassigned until admin assigns a technician", async () => {
    const custHash = await bcrypt.hash("UnassignCust1!", 12);
    const cust = await Customer.create({
      name: "Unassigned Booking Cust",
      email: "unassign.cust@servigo.local",
      phone: "+919333777888",
      password: custHash,
      role: "customer",
      isApproved: true,
      emailVerified: true,
    });
    const custToken = jwt.sign(
      { id: String(cust._id), role: "customer", tv: 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    const customerBkRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${custToken}`)
      .set("Idempotency-Key", crypto.randomUUID())
      .send({
        serviceId: String(serviceDoc._id),
        location: "Nahar Chowk, Godda",
        date: "2027-04-15",
        time: "11:00",
        paymentMethod: "cash",
      });
    expect(customerBkRes.status).toBe(201);
    expect(customerBkRes.body.status).toBe("pending");
    expect(customerBkRes.body.technician).toBeUndefined();

    const callerBkRes = await request(app)
      .post("/api/admin/support/bookings/caller")
      .set("Authorization", `Bearer ${supportToken}`)
      .send({
        customerPhone: "+919333777889",
        customerName: "Caller Unassigned",
        serviceId: String(serviceDoc._id),
        date: "2027-04-16",
        time: "12:00",
        location: "Rautara, Godda",
        paymentMethod: "cash",
      });
    expect(callerBkRes.status).toBe(201);
    expect(callerBkRes.body.booking.status).toBe("pending");
    expect(callerBkRes.body.booking.technician).toBeUndefined();

    const techDashBefore = await request(app)
      .get("/api/technician/dashboard")
      .set("Authorization", `Bearer ${techToken}`);
    expect(techDashBefore.status).toBe(200);
    expect(
      techDashBefore.body.assignedJobs.some(
        (j) =>
          String(j._id) === String(customerBkRes.body._id) ||
          String(j._id) === String(callerBkRes.body.booking._id)
      )
    ).toBe(false);

    const adminList = await request(app)
      .get("/api/admin/bookings")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    const listedCustomerBk = adminList.body.find(
      (b) => String(b._id) === String(customerBkRes.body._id)
    );
    expect(listedCustomerBk).toBeTruthy();
    expect(listedCustomerBk.technician).toBeFalsy();
    expect(listedCustomerBk.status).toBe("pending");
  });

  it("PATCH /api/customer/me updates customer name, email, and normalized phone while enforcing conflict checks", async () => {
    const emailA = "prof.upd.a@servigo.local";
    const emailB = "prof.upd.b@servigo.local";
    const regA = await request(app).post("/api/customer/register").send({
      name: "Profile Old Name",
      email: emailA,
      phone: "9444000011",
      password: "ProfilePass123!",
    });
    expect(regA.status).toBe(201);
    const codeA = sentOtpEmails.find((m) => m.to === emailA)?.text.match(/\b(\d{6})\b/)?.[1];
    const verA = await request(app).post("/api/auth/otp/verify").send({
      email: emailA,
      purpose: "signup_verify",
      code: codeA,
    });
    expect(verA.status).toBe(200);
    const tokA = verA.body.token;

    const regB = await request(app).post("/api/customer/register").send({
      name: "Profile Second",
      email: emailB,
      phone: "9444000022",
      password: "ProfilePass123!",
    });
    expect(regB.status).toBe(201);

    // Update name, email, and phone
    const upd = await request(app)
      .patch("/api/customer/me")
      .set("Authorization", `Bearer ${tokA}`)
      .send({
        name: "Profile Updated Name",
        email: "prof.upd.new@servigo.local",
        phone: "9444000033",
      });
    expect(upd.status).toBe(200);
    expect(upd.body.user.name).toBe("Profile Updated Name");
    expect(upd.body.user.email).toBe("prof.upd.new@servigo.local");
    expect(upd.body.user.phone).toBe("+919444000033");

    // Duplicate phone conflict returns 409
    const dupPhone = await request(app)
      .patch("/api/customer/me")
      .set("Authorization", `Bearer ${tokA}`)
      .send({ phone: "9444000022" });
    expect(dupPhone.status).toBe(409);

    // Duplicate email conflict returns 409
    const dupEmail = await request(app)
      .patch("/api/customer/me")
      .set("Authorization", `Bearer ${tokA}`)
      .send({ email: emailB });
    expect(dupEmail.status).toBe(409);
  });
});
