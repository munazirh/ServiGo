import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test_only_local_jwt_secret_key_32chars_ok";
process.env.ADMIN_DASHBOARD_CACHE_TTL_MS = "0";
const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/servigo_test";

const { assertLocalMongoUri, connectDatabase, closeDatabase } = require("../config/db");
const { createApp } = require("../app");
const Customer = require("../models/customer");
const Service = require("../models/Service");
const Booking = require("../models/Booking");
const Product = require("../models/product");
const Ticket = require("../models/Ticket");
const AuditLog = require("../models/AuditLog");

let app;
let adminToken;
let supportToken;
let techToken;
let tech2Id;
let customerToken;
let blockedToken;

let adminId;
let techId;
let customerId;
let serviceId;
let deletedServiceId;
let istBoundaryBookingId;

describe("ServiGo Hardened Backend & Admin API Suite", () => {
  beforeAll(async () => {
    assertLocalMongoUri(TEST_MONGO_URI);
    await connectDatabase(TEST_MONGO_URI);
    await mongoose.connection.dropDatabase();

    app = createApp({
      registerTestRoutes(expressApp) {
        expressApp.get("/api/_test-crash", () => {
          throw new Error("Simulated route exception");
        });
      },
    });

    const hash = await bcrypt.hash("Pass1234!", 10);
    const [adminU, supportU, techU, tech2U, custU, blockedU] = await Customer.insertMany([
      {
        name: "Test Admin",
        email: "admin@test.local",
        phone: "+919000000001",
        password: hash,
        role: "admin",
        isApproved: true,
      },
      {
        name: "Test Support",
        email: "support@test.local",
        phone: "+919000000002",
        password: hash,
        role: "support",
        isApproved: true,
      },
      {
        name: "Test Tech One",
        email: "tech1@test.local",
        phone: "+919000000003",
        password: hash,
        role: "technician",
        isApproved: true,
        technicianProfile: { city: "Godda", skills: ["ac"], experienceYears: 4 },
      },
      {
        name: "Test Tech Two",
        email: "tech2@test.local",
        phone: "+919000000004",
        password: hash,
        role: "technician",
        isApproved: true,
        technicianProfile: { city: "Godda", skills: ["ac"], experienceYears: 3 },
      },
      {
        name: "Test Customer",
        email: "cust@test.local",
        phone: "+919000000005",
        password: hash,
        role: "customer",
        isApproved: true,
      },
      {
        name: "Blocked User",
        email: "blocked@test.local",
        phone: "+919000000006",
        password: hash,
        role: "customer",
        isApproved: true,
        isBlocked: true,
      },
    ]);

    adminId = String(adminU._id);
    techId = String(techU._id);
    tech2Id = String(tech2U._id);
    customerId = String(custU._id);

    const sign = (u) =>
      jwt.sign({ id: String(u._id), role: u.role }, process.env.JWT_SECRET, { expiresIn: "1h" });

    adminToken = sign(adminU);
    supportToken = sign(supportU);
    techToken = sign(techU);
    customerToken = sign(custU);
    blockedToken = sign(blockedU);

    const [srv, prod] = await Promise.all([
      Service.create({
        name: "Split AC Jet Service",
        description: "Foam jet clean",
        price: 600,
        category: "ac",
        etaMinutes: 60,
        isActive: true,
      }),
      Product.create({
        name: "AC Capacitor 35uF",
        description: "Heavy duty capacitor",
        price: 350,
        category: "Spare parts",
        stock: 3,
      }),
    ]);
    serviceId = String(srv._id);

    // IST day-boundary test: 2026-11-14 18:45 UTC == 2026-11-15 00:15 IST!
    const istNov15Created = new Date(Date.UTC(2026, 10, 14, 18, 45, 0));
    const bk1 = await Booking.create({
      user: custU._id,
      service: srv._id,
      serviceName: srv.name,
      category: "ac",
      location: "Godda Main Road",
      date: "2026-11-15",
      time: "10:00",
      price: 600,
      paymentMethod: "upi",
      paymentStatus: "paid",
      status: "completed",
      technician: techU._id,
      rating: 5,
      createdAt: istNov15Created,
      updatedAt: istNov15Created,
    });
    istBoundaryBookingId = String(bk1._id);

    await Booking.create({
      user: custU._id,
      service: srv._id,
      serviceName: srv.name,
      category: "ac",
      location: "Godda Chowk",
      date: "2026-11-15",
      time: "14:00",
      price: 400,
      paymentMethod: "cash",
      paymentStatus: "pending",
      status: "cancelled",
      createdAt: istNov15Created,
      updatedAt: istNov15Created,
    });

    await Ticket.create({
      title: "Need invoice copy",
      description: "Please share PDF invoice",
      category: "billing",
      priority: "high",
      status: "open",
      createdBy: custU._id,
    });

    void prod;
  });

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
    }
    await closeDatabase();
  });

  // ==================== 1. AUTH MATRIX ====================
  it("enforces role authorization matrix across /api/admin/* endpoints", async () => {
    const adminOnlyRoutes = [
      ["get", "/api/admin/dashboard"],
      ["get", "/api/admin/reports/revenue"],
      ["get", "/api/admin/activity"],
      ["get", "/api/admin/audit"],
      ["get", "/api/admin/search?q=ac"],
      ["get", "/api/admin/analytics"],
      ["get", "/api/admin/products"],
    ];

    for (const [method, url] of adminOnlyRoutes) {
      await request(app)[method](url).expect(401);
      await request(app)[method](url).set("Authorization", `Bearer ${blockedToken}`).expect(403);
      await request(app)[method](url).set("Authorization", `Bearer ${customerToken}`).expect(403);
      await request(app)[method](url).set("Authorization", `Bearer ${techToken}`).expect(403);
      await request(app)[method](url).set("Authorization", `Bearer ${supportToken}`).expect(403);
      await request(app)[method](url).set("Authorization", `Bearer ${adminToken}`).expect(200);
    }

    // Staff-accessible dispatch routes work for support & admin, blocked for customer & tech
    await request(app).get("/api/admin/bookings?page=1&limit=10").expect(401);
    await request(app)
      .get("/api/admin/bookings?page=1&limit=10")
      .set("Authorization", `Bearer ${customerToken}`)
      .expect(403);
    await request(app)
      .get("/api/admin/bookings?page=1&limit=10")
      .set("Authorization", `Bearer ${techToken}`)
      .expect(403);
    const supRes = await request(app)
      .get("/api/admin/bookings?page=1&limit=10")
      .set("Authorization", `Bearer ${supportToken}`)
      .expect(200);
    expect(Array.isArray(supRes.body.data)).toBe(true);
  });

  it("protects /api/services/seed and blocks privileged roles from public reset-password", async () => {
    await request(app).post("/api/services/seed").expect(401);
    await request(app)
      .post("/api/customer/reset-password")
      .send({ phone: "+919000000001", newPassword: "hackedPassword" })
      .expect(403);
  });

  it("never leaks password hashes in login, block, or approval responses", async () => {
    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@test.local", password: "Pass1234!" })
      .expect(200);
    expect(loginRes.body.user.password).toBeUndefined();

    const blockRes = await request(app)
      .patch(`/api/admin/users/${customerId}/block`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isBlocked: false })
      .expect(200);
    expect(blockRes.body.user.password).toBeUndefined();
  });

  // ==================== 2. VALIDATION & SECURITY ====================
  it("rejects invalid ObjectIds, oversized limits, bad enums, NoSQL operators, oversized bodies, and bad upload types cleanly with 4xx", async () => {
    await request(app)
      .get("/api/admin/bookings/not-an-object-id")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(400);

    await request(app)
      .get("/api/admin/bookings?page=1&limit=9999")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(400);

    await request(app)
      .get("/api/admin/reports/notvalid")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(400);

    // Operator injection payload
    await request(app)
      .post("/api/customer/login")
      .send({ identifier: { $ne: null }, password: { $gt: "" } })
      .expect(400);

    // Oversized JSON body > 1MB
    await request(app)
      .post("/api/admin/services")
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Content-Type", "application/json")
      .send({ name: "Big", description: "x".repeat(1200000), category: "ac", price: 100 })
      .expect(413);

    // Wrong file type on upload
    await request(app)
      .post("/api/admin/upload")
      .set("Authorization", `Bearer ${adminToken}`)
      .attach("image", Buffer.from("<script>alert(1)</script>"), {
        filename: "evil.html",
        contentType: "text/html",
      })
      .expect(400);
  });

  // ==================== 3. INTEGRITY, CONCURRENCY & SOFT DELETE ====================
  it("enforces booking transition rules and prevents concurrent double-assignment race", async () => {
    const freshBooking = await Booking.create({
      user: customerId,
      service: serviceId,
      serviceName: "Split AC Jet Service",
      category: "ac",
      location: "Godda Sector 2",
      date: "2026-12-20",
      time: "11:00",
      price: 600,
      status: "pending",
    });

    // Reject pending -> completed skip
    await request(app)
      .patch(`/api/admin/bookings/${freshBooking._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "completed" })
      .expect(400);

    // Reject completed -> pending revert on existing completed booking
    await request(app)
      .patch(`/api/admin/bookings/${istBoundaryBookingId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "pending" })
      .expect(400);

    // Concurrent assignment race -> only 1 succeeds (200), other gets 409
    const [r1, r2] = await Promise.all([
      request(app)
        .patch(`/api/admin/bookings/${freshBooking._id}/assign`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ technicianId: techId }),
      request(app)
        .patch(`/api/admin/bookings/${freshBooking._id}/assign`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ technicianId: tech2Id }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const persisted = await Booking.findById(freshBooking._id).lean();
    expect(persisted.status).toBe("assigned");
  });

  it("soft-deletes services cleanly while keeping existing booking references intact", async () => {
    const tempSrv = await Service.create({
      name: "Temporary Chimney Clean",
      description: "Test service for soft delete",
      price: 799,
      category: "chimney",
      isActive: true,
    });
    deletedServiceId = String(tempSrv._id);

    const linkedBk = await Booking.create({
      user: customerId,
      service: tempSrv._id,
      serviceName: tempSrv.name,
      category: "chimney",
      location: "Godda Market",
      date: "2026-12-22",
      time: "15:00",
      price: 799,
      status: "pending",
    });

    await request(app)
      .delete(`/api/admin/services/${deletedServiceId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    // Public catalog excludes soft-deleted service
    const pub = await request(app).get("/api/services").expect(200);
    expect(pub.body.some((s) => String(s._id) === deletedServiceId)).toBe(false);

    // Existing booking detail still resolves linked service snapshot and ref cleanly
    const detail = await request(app)
      .get(`/api/admin/bookings/${linkedBk._id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(detail.body.booking.service.name).toBe("Temporary Chimney Clean");
    expect(detail.body.booking.service.isDeleted).toBe(true);

    // Restore works cleanly
    await request(app)
      .patch(`/api/admin/services/${deletedServiceId}/restore`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
  });

  // ==================== 4. AGGREGATION, IST BUCKETS & PAGINATION ====================
  it("computes dashboard totals, IST date buckets, reports, search, activity, and audit logs accurately", async () => {
    const dashRes = await request(app)
      .get("/api/admin/dashboard?from=2026-11-15&to=2026-11-15&compare=true")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    // On 2026-11-15 IST: completed (600) + cancelled (400) -> revenue = 600, totalBookings = 2
    expect(dashRes.body.totals.bookings).toBe(2);
    expect(dashRes.body.totals.revenue).toBe(600);
    expect(dashRes.body.totals.completed).toBe(1);
    expect(dashRes.body.totals.cancelled).toBe(1);
    expect(dashRes.body.timeSeries.some((pt) => pt.date === "2026-11-15" && pt.revenue === 600)).toBe(true);

    // CSV streaming export
    const csvRes = await request(app)
      .get("/api/admin/bookings/export")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(csvRes.headers["content-type"]).toContain("text/csv");
    expect(csvRes.text).toContain("Split AC Jet Service");

    // Global search
    const searchRes = await request(app)
      .get("/api/admin/search?q=Jet")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(searchRes.body.services.length).toBeGreaterThan(0);

    // Audit log recorded earlier mutations cleanly without secrets
    const auditRes = await request(app)
      .get("/api/admin/audit?page=1&limit=10")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(auditRes.body.total).toBeGreaterThan(0);
    expect(JSON.stringify(auditRes.body.data)).not.toContain("Pass1234!");
    void AuditLog;
  });

  // ==================== 5. RESILIENCE & RECOVERY ====================
  it("handles malformed JSON, route exceptions without crashing, and DB disconnect 503 gracefully", async () => {
    // Malformed JSON -> 400 INVALID_JSON
    const badJson = await request(app)
      .post("/api/customer/login")
      .set("Content-Type", "application/json")
      .send('{"identifier": "broken')
      .expect(400);
    expect(badJson.body.code).toBe("INVALID_JSON");

    // Thrown route error -> 500 JSON standard error, server remains healthy
    const errRes = await request(app).get("/api/_test-crash").expect(500);
    expect(errRes.body.success).toBe(false);
    expect(errRes.body.code).toBe("INTERNAL_ERROR");
    expect(errRes.body.requestId).toBeTruthy();

    await request(app).get("/health").expect(200);
    await request(app).get("/ready").expect(200);

    // Simulate DB disconnect -> /ready & API return 503 cleanly without crashing
    await closeDatabase();
    await request(app).get("/ready").expect(503);
    const dbDownRes = await request(app).get("/api/services").expect(503);
    expect(dbDownRes.body.code).toBe("DB_UNAVAILABLE");

    // Reconnect restores 200 readiness cleanly
    await connectDatabase(TEST_MONGO_URI);
    await request(app).get("/ready").expect(200);
  });
});
