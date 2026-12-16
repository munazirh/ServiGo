import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import http from "node:http";
import request from "supertest";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { io as clientIo } from "socket.io-client";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test_only_local_jwt_secret_key_32chars_ok";
const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/servigo_test_socket";

const { assertLocalMongoUri, connectDatabase, closeDatabase } = require("../config/db");
const { createApp } = require("../app");
const { initSocketServer, closeSocketServer } = require("../services/socketServer");
const Customer = require("../models/Customer");
const Service = require("../models/Service");
const Booking = require("../models/Booking");
const Notification = require("../models/Notification");

let app;
let server;
let baseUrl;
let activeSockets = [];

let adminToken;
let supportToken;
let techAToken;
let techBToken;
let customerToken;
let blockedToken;
let unapprovedTechToken;

let adminId;
let techAId;
let techBId;
let customerId;
let serviceId;

function connectSocket(token) {
  const sock = clientIo(baseUrl, {
    auth: token ? { token } : undefined,
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
  });
  activeSockets.push(sock);
  return sock;
}

function waitForConnect(sock, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("connect timeout")), timeoutMs);
    sock.once("connect", () => {
      clearTimeout(t);
      resolve();
    });
    sock.once("connect_error", (err) => {
      clearTimeout(t);
      reject(err);
    });
  });
}

function waitForEvent(sock, eventName, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${eventName}`)), timeoutMs);
    sock.once(eventName, (payload) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
}

function expectNoEvent(sock, eventNames, waitMs = 350) {
  return new Promise((resolve, reject) => {
    const handlers = [];
    const timer = setTimeout(() => {
      for (const [ev, fn] of handlers) sock.off(ev, fn);
      resolve();
    }, waitMs);
    for (const ev of eventNames) {
      const fn = (payload) => {
        clearTimeout(timer);
        for (const [e, f] of handlers) sock.off(e, f);
        reject(new Error(`Unexpected event "${ev}" received: ${JSON.stringify(payload)}`));
      };
      handlers.push([ev, fn]);
      sock.once(ev, fn);
    }
  });
}

describe("ServiGo Socket.IO Real-Time Targeting & Resilience Suite", () => {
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
    const [adminU, supportU, techAU, techBU, custU, blockedU, unapprovedU] =
      await Customer.insertMany([
        {
          name: "Socket Admin",
          email: "s.admin@test.local",
          phone: "+919100000001",
          password: hash,
          role: "admin",
          isApproved: true,
        },
        {
          name: "Socket Support",
          email: "s.support@test.local",
          phone: "+919100000002",
          password: hash,
          role: "support",
          isApproved: true,
        },
        {
          name: "Socket Tech Alpha",
          email: "s.techa@test.local",
          phone: "+919100000003",
          password: hash,
          role: "technician",
          isApproved: true,
          technicianProfile: { skills: ["AC"], city: "Godda" },
        },
        {
          name: "Socket Tech Beta",
          email: "s.techb@test.local",
          phone: "+919100000004",
          password: hash,
          role: "technician",
          isApproved: true,
          technicianProfile: { skills: ["AC"], city: "Godda" },
        },
        {
          name: "Socket Customer",
          email: "s.cust@test.local",
          phone: "+919100000005",
          password: hash,
          role: "customer",
          isApproved: true,
        },
        {
          name: "Socket Blocked",
          email: "s.blocked@test.local",
          phone: "+919100000006",
          password: hash,
          role: "customer",
          isBlocked: true,
        },
        {
          name: "Socket Pending Tech",
          email: "s.unapproved@test.local",
          phone: "+919100000007",
          password: hash,
          role: "technician",
          isApproved: false,
        },
      ]);

    adminId = String(adminU._id);
    techAId = String(techAU._id);
    techBId = String(techBU._id);
    customerId = String(custU._id);

    adminToken = jwt.sign({ id: adminId, role: "admin" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    supportToken = jwt.sign({ id: String(supportU._id), role: "support" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    techAToken = jwt.sign({ id: techAId, role: "technician" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    techBToken = jwt.sign({ id: techBId, role: "technician" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    customerToken = jwt.sign({ id: customerId, role: "customer" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    blockedToken = jwt.sign({ id: String(blockedU._id), role: "customer" }, process.env.JWT_SECRET, { expiresIn: "1h" });
    unapprovedTechToken = jwt.sign({ id: String(unapprovedU._id), role: "technician" }, process.env.JWT_SECRET, { expiresIn: "1h" });

    const srv = await Service.create({
      name: "AC Deep Jet Service",
      category: "AC",
      price: 599,
      description: "Full indoor & outdoor jet clean",
      duration: "60 mins",
      isActive: true,
    });
    serviceId = String(srv._id);
  });

  afterEach(() => {
    for (const sock of activeSockets) {
      try {
        sock.removeAllListeners();
        sock.disconnect();
      } catch {
        // ignore cleanup errors
      }
    }
    activeSockets = [];
  });

  afterAll(async () => {
    await closeSocketServer();
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.connection.dropDatabase();
    await closeDatabase();
  });

  it("rejects missing, invalid, expired, blocked, and unapproved handshake tokens", async () => {
    const expired = jwt.sign({ id: customerId, role: "customer" }, process.env.JWT_SECRET, { expiresIn: -10 });

    await expect(waitForConnect(connectSocket(null))).rejects.toThrow(/NO_TOKEN/);
    await expect(waitForConnect(connectSocket("not.a.jwt"))).rejects.toThrow(/INVALID_TOKEN/);
    await expect(waitForConnect(connectSocket(expired))).rejects.toThrow(/TOKEN_EXPIRED/);
    await expect(waitForConnect(connectSocket(blockedToken))).rejects.toThrow(/ACCOUNT_BLOCKED/);
    await expect(waitForConnect(connectSocket(unapprovedTechToken))).rejects.toThrow(/TECHNICIAN_UNAPPROVED/);

    const validSock = connectSocket(customerToken);
    await expect(waitForConnect(validSock)).resolves.toBeUndefined();
  });

  it("rejects Socket.IO connections from disallowed origins via shared CORS checker", async () => {
    const evilSock = clientIo(baseUrl, {
      auth: { token: customerToken },
      transports: ["polling", "websocket"],
      reconnection: false,
      forceNew: true,
      extraHeaders: { Origin: "https://evil-attacker.example.com" },
    });
    activeSockets.push(evilSock);
    await expect(waitForConnect(evilSock)).rejects.toThrow();

    const thirdPartyVercelSock = clientIo(baseUrl, {
      auth: { token: customerToken },
      transports: ["polling", "websocket"],
      reconnection: false,
      forceNew: true,
      extraHeaders: { Origin: "https://rogue-preview.vercel.app" },
    });
    activeSockets.push(thirdPartyVercelSock);
    await expect(waitForConnect(thirdPartyVercelSock)).rejects.toThrow();

    const allowedSock = clientIo(baseUrl, {
      auth: { token: customerToken },
      transports: ["polling", "websocket"],
      reconnection: false,
      forceNew: true,
      extraHeaders: { Origin: "https://servigo.me" },
    });
    activeSockets.push(allowedSock);
    await expect(waitForConnect(allowedSock)).resolves.toBeUndefined();
  });

  it("enforces strict room isolation across create -> assign -> reassign -> complete -> cancel", async () => {
    const adminSock = connectSocket(adminToken);
    const supportSock = connectSocket(supportToken);
    const techASock = connectSocket(techAToken);
    const techBSock = connectSocket(techBToken);
    const custSock = connectSocket(customerToken);

    await Promise.all([
      waitForConnect(adminSock),
      waitForConnect(supportSock),
      waitForConnect(techASock),
      waitForConnect(techBSock),
      waitForConnect(custSock),
    ]);

    // Client attempting to self-join admin room must have zero effect
    custSock.emit("join", "role:admin");

    // 1. Customer creates booking -> customer, admin, support notified; Tech A & B receive NOTHING
    const createCustP = waitForEvent(custSock, "notification:new");
    const createAdminP = waitForEvent(adminSock, "notification:new");
    const createSupportP = waitForEvent(supportSock, "booking:updated");
    const noTechA1 = expectNoEvent(techASock, ["notification:new", "booking:assigned", "booking:updated"]);
    const noTechB1 = expectNoEvent(techBSock, ["notification:new", "booking:assigned", "booking:updated"]);

    const createRes = await request(app)
      .post("/api/bookings")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        serviceId,
        location: "Main Road, Godda",
        date: "2027-01-15",
        time: "11:00",
        paymentMethod: "cash",
      });
    expect(createRes.status).toBe(201);
    const bookingId = String(createRes.body._id);

    const [custNotif, adminNotif] = await Promise.all([createCustP, createAdminP, createSupportP, noTechA1, noTechB1]);
    expect(custNotif.title).toContain("Booking Confirmed");
    expect(adminNotif.title).toContain("New Booking");

    // 2. Admin assigns booking to Tech A -> ONLY Tech A gets booking:assigned; Tech B receives NOTHING
    const assignTechAP = waitForEvent(techASock, "booking:assigned");
    const assignCustP = waitForEvent(custSock, "booking:updated");
    const noTechB2 = expectNoEvent(techBSock, ["notification:new", "booking:assigned", "booking:updated"]);

    const assignRes = await request(app)
      .patch(`/api/admin/bookings/${bookingId}/assign`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ technicianId: techAId });
    expect(assignRes.status).toBe(200);

    await Promise.all([assignTechAP, assignCustP, noTechB2]);

    // 3. Admin reassigns booking from Tech A to Tech B -> Tech A gets booking:unassigned; Tech B gets booking:assigned
    const unassignTechAP = waitForEvent(techASock, "booking:unassigned");
    const assignTechBP = waitForEvent(techBSock, "booking:assigned");
    const noExtraAssignA = expectNoEvent(techASock, ["booking:assigned"]);

    const reassignRes = await request(app)
      .patch(`/api/admin/bookings/${bookingId}/assign`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ technicianId: techBId });
    expect(reassignRes.status).toBe(200);

    const [unassignedPayload, assignedBPayload] = await Promise.all([
      unassignTechAP,
      assignTechBP,
      noExtraAssignA,
    ]);
    expect(unassignedPayload.bookingId).toBe(bookingId);
    expect(String(assignedBPayload.booking._id)).toBe(bookingId);

    // 4. Tech B completes booking -> customer gets booking:updated (completed); Tech A receives NOTHING
    const compCustP = waitForEvent(custSock, "booking:updated");
    const noTechA3 = expectNoEvent(techASock, ["notification:new", "booking:updated"]);

    await request(app)
      .post(`/api/bookings/${bookingId}/final-amount/confirm`)
      .set("Authorization", `Bearer ${techBToken}`)
      .send({})
      .expect(200);
    const sockCashRes = await request(app)
      .post(`/api/technician/bookings/${bookingId}/payments/cash`)
      .set("Authorization", `Bearer ${techBToken}`)
      .send({ note: "Cash collected on visit" })
      .expect(201);
    await request(app)
      .post(`/api/bookings/${bookingId}/payments/${sockCashRes.body.payment.id}/confirm-cash`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ decision: "confirm" })
      .expect(200);

    const compRes = await request(app)
      .patch(`/api/technician/bookings/${bookingId}/action`)
      .set("Authorization", `Bearer ${techBToken}`)
      .send({ action: "complete" });
    expect(compRes.status).toBe(200);

    const compPayload = await Promise.all([compCustP, noTechA3]).then(([c]) => c);
    expect(compPayload.status).toBe("completed");
  });

  it("persists notifications in DB when recipient is offline and serves REST mark-read / read-all safely", async () => {
    const b = await Booking.create({
      user: customerId,
      service: serviceId,
      serviceName: "AC Deep Jet Service",
      category: "AC",
      location: "Station Chowk, Godda",
      date: "2027-01-18",
      time: "15:00",
      price: 599,
      paymentMethod: "cash",
      status: "pending",
    });

    // Tech A is currently offline; assign job
    const res = await request(app)
      .patch(`/api/admin/bookings/${b._id}/assign`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ technicianId: techAId });
    expect(res.status).toBe(200);

    // Tech A fetches persisted DB notifications via REST
    const listRes = await request(app)
      .get("/api/notifications?page=1&limit=10")
      .set("Authorization", `Bearer ${techAToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.length).toBeGreaterThanOrEqual(1);

    const unreadRes = await request(app)
      .get("/api/notifications/unread-count")
      .set("Authorization", `Bearer ${techAToken}`);
    expect(unreadRes.status).toBe(200);
    expect(unreadRes.body.count).toBeGreaterThanOrEqual(1);

    const targetNotifId = String(listRes.body.data[0]._id);

    // Another user (Tech B) cannot mark Tech A's notification as read
    const forbiddenRead = await request(app)
      .patch(`/api/notifications/${targetNotifId}/read`)
      .set("Authorization", `Bearer ${techBToken}`);
    expect(forbiddenRead.status).toBe(404);

    // Read all via REST
    const readAllRes = await request(app)
      .patch("/api/notifications/read-all")
      .set("Authorization", `Bearer ${techAToken}`);
    expect(readAllRes.status).toBe(200);

    const unreadAfter = await request(app)
      .get("/api/notifications/unread-count")
      .set("Authorization", `Bearer ${techAToken}`);
    expect(unreadAfter.body.count).toBe(0);

    // Admin cancels booking -> customer gets cancelled notification
    const cancelRes = await request(app)
      .patch(`/api/admin/bookings/${b._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "cancelled", reason: "Customer rescheduled" });
    expect(cancelRes.status).toBe(200);

    const techNotifsAfterCancel = await Notification.find({ recipient: techAId }).lean();
    expect(techNotifsAfterCancel.some((n) => n.title.includes("Cancelled"))).toBe(true);
  });

  it("enforces socket rate limit and force-disconnects blocked users immediately", async () => {
    const custSock = connectSocket(customerToken);
    await waitForConnect(custSock);

    // Rate limit test: > 30 events within 10s returns RATE_LIMITED cleanly without crashing server
    const acks = [];
    for (let i = 0; i < 33; i++) {
      acks.push(
        new Promise((resolve) => {
          custSock.emit("notifications:markAllRead", (res) => resolve(res));
        })
      );
    }
    const results = await Promise.all(acks);
    expect(results.some((r) => r && r.code === "RATE_LIMITED")).toBe(true);

    // Blocking user force-emits session:force-logout and disconnects active socket
    const forceLogoutP = waitForEvent(custSock, "session:force-logout");
    const disconnectP = new Promise((resolve) => custSock.once("disconnect", resolve));

    const blockRes = await request(app)
      .patch(`/api/admin/users/${customerId}/block`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isBlocked: true });
    expect(blockRes.status).toBe(200);

    const [logoutPayload] = await Promise.all([forceLogoutP, disconnectP]);
    expect(logoutPayload.reason).toMatch(/suspended/i);

    // Restore unblocked state for cleanliness
    await request(app)
      .patch(`/api/admin/users/${customerId}/block`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isBlocked: false });
  });
});
