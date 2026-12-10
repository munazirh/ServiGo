require("dotenv").config();
const autocannon = require("autocannon");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

process.env.NODE_ENV = "production";
process.env.LOG_LEVEL = "error";
process.env.RATE_LIMIT_API_MAX = "100000";
process.env.JWT_SECRET = process.env.JWT_SECRET || "local_load_smoke_jwt_secret_32chars_ok";
const LOAD_URI = "mongodb://127.0.0.1:27017/servigo_load_test";

const { assertLocalMongoUri, connectDatabase, closeDatabase } = require("../config/db");
const { createApp } = require("../app");
const Customer = require("../models/customer");
const Service = require("../models/Service");
const Booking = require("../models/Booking");

async function runLoadBench(url, headers) {
  return new Promise((resolve, reject) => {
    autocannon(
      {
        url,
        connections: 15,
        duration: 5,
        headers,
      },
      (err, res) => {
        if (err) reject(err);
        else resolve(res);
      }
    );
  });
}

async function main() {
  assertLocalMongoUri(LOAD_URI);
  await connectDatabase(LOAD_URI);
  await mongoose.connection.dropDatabase();

  const hash = await bcrypt.hash("LoadTest123!", 10);
  const admin = await Customer.create({
    name: "Load Admin",
    email: "load-admin@test.local",
    phone: "+919111111111",
    password: hash,
    role: "admin",
    isApproved: true,
  });

  const cust = await Customer.create({
    name: "Load Customer",
    email: "load-cust@test.local",
    phone: "+919111111112",
    password: hash,
    role: "customer",
  });

  const srv = await Service.create({
    name: "Split AC Load Test",
    description: "Benchmark service",
    price: 599,
    category: "ac",
  });

  const now = Date.now();
  const docs = Array.from({ length: 150 }, (_, i) => ({
    user: cust._id,
    service: srv._id,
    serviceName: srv.name,
    category: i % 2 === 0 ? "ac" : "fridge",
    location: "Godda Sector 1",
    date: "2026-12-10",
    time: "10:00",
    price: 499 + (i % 4) * 100,
    paymentMethod: i % 3 === 0 ? "upi" : "cash",
    paymentStatus: i % 3 === 0 ? "paid" : "pending",
    status: i % 4 === 0 ? "completed" : i % 4 === 1 ? "assigned" : "pending",
    createdAt: new Date(now - (i % 28) * 86_400_000),
  }));
  await Booking.insertMany(docs);

  const token = jwt.sign(
    { id: String(admin._id), role: "admin" },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = server.address().port;
  const authHdr = { Authorization: `Bearer ${token}` };

  const [dashRes, listRes] = [
    await runLoadBench(`http://127.0.0.1:${port}/api/admin/dashboard?compare=true`, authHdr),
    await runLoadBench(`http://127.0.0.1:${port}/api/admin/bookings?page=1&limit=20`, authHdr),
  ];

  console.log("LOAD SMOKE RESULTS:", JSON.stringify({
    dashboard: {
      requests: dashRes.requests.total,
      rpsAvg: dashRes.requests.average,
      p95Ms: dashRes.latency.p97_5,
      p99Ms: dashRes.latency.p99,
      non2xx: dashRes.non2xx,
      errors: dashRes.errors,
    },
    bookingsList: {
      requests: listRes.requests.total,
      rpsAvg: listRes.requests.average,
      p95Ms: listRes.latency.p97_5,
      p99Ms: listRes.latency.p99,
      non2xx: listRes.non2xx,
      errors: listRes.errors,
    },
  }, null, 2));

  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  await new Promise((r) => setTimeout(r, 150));
  await mongoose.connection.dropDatabase();
  await closeDatabase();
}

main().catch(async (err) => {
  console.error("Load smoke failed:", err);
  await closeDatabase();
  process.exit(1);
});
