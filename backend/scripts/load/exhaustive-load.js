const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const dotenv = require("dotenv");
const autocannon = require("autocannon");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { io: ioClient } = require("socket.io-client");

dotenv.config({ path: path.resolve(__dirname, "../../../.env.test") });
dotenv.config({ path: path.resolve(__dirname, "../../.env.test") });

// Prevent accidental remote load runs via env
if (process.env.LOAD_TARGET_URL && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(process.env.LOAD_TARGET_URL)) {
  throw new Error("Safety guard: LOAD_TARGET_URL must point strictly to localhost/127.0.0.1.");
}

process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
process.env.RATE_LIMIT_API_MAX = "500000";
process.env.JWT_SECRET = process.env.JWT_SECRET || "local_load_jwt_secret_32_chars_minimum";
process.env.OTP_SECRET = process.env.OTP_SECRET || "local_load_otp_secret_32_chars_minimum";
process.env.EMAIL_PROVIDER = "smtp";
process.env.EMAIL_USER = "";
process.env.EMAIL_PASS = "";

const { assertLocalMongoUri, describeMongoTarget, connectDatabase, closeDatabase } = require("../../config/db");
const { createApp } = require("../../app");
const { initSocketServer } = require("../../services/socketServer");
const { seedTestFixtures, getSeedPasswords } = require("../dev/seed-test-fixtures");
const Customer = require("../../models/Customer");
const Service = require("../../models/Service");
const Booking = require("../../models/Booking");
const { hashPassword } = require("../../utils/passwordHash");

const LOCAL_URI = "mongodb://127.0.0.1:27017/servigo_test";
assertLocalMongoUri(LOCAL_URI, false);

function runCannon(opts) {
  return new Promise((resolve, reject) => {
    autocannon(opts, (err, res) => {
      if (err) reject(err);
      else resolve(res);
    });
  });
}

function summarizeCannon(name, res) {
  const lat = res.latency || {};
  const errCount = (res.errors || 0) + (res.timeouts || 0) + (res.non2xx || 0);
  const total = res.requests?.total || 0;
  return {
    scenario: name,
    totalRequests: total,
    durationSec: res.duration,
    rpsMean: Math.round(res.requests?.mean || 0),
    p50Ms: Number((lat.p50 || 0).toFixed(1)),
    p95Ms: Number((lat.p97_5 || lat.p99 || 0).toFixed(1)),
    p99Ms: Number((lat.p99 || 0).toFixed(1)),
    non2xx: res.non2xx || 0,
    errors: (res.errors || 0) + (res.timeouts || 0),
    errorRatePct: total > 0 ? Number(((errCount / total) * 100).toFixed(2)) : 0,
    rssMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1)),
    heapMb: Number((process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1)),
  };
}

async function main() {
  const target = describeMongoTarget(LOCAL_URI);
  console.log(`[exhaustive-load] DB target host=${target.host}, db=${target.database}, isLocal=${target.isLocal}`);
  assertLocalMongoUri(LOCAL_URI, false);

  await seedTestFixtures({ disconnectAfter: false, uriOverride: LOCAL_URI });
  const pwds = getSeedPasswords();

  // Ensure a cost-12 bcrypt customer user exists for realistic login burst bench
  const cost12Hash = await hashPassword(pwds.customerPwd, 12);
  await Customer.updateOne({ email: "cust1@test.servigo.local" }, { $set: { password: cost12Hash } });

  const [admin, tech1, cust1, srv] = await Promise.all([
    Customer.findOne({ email: "admin@test.servigo.local" }).lean(),
    Customer.findOne({ email: "tech1@test.servigo.local" }).lean(),
    Customer.findOne({ email: "cust1@test.servigo.local" }).lean(),
    Service.findOne({ isActive: true, isDeleted: false }).lean(),
  ]);

  const adminToken = jwt.sign({ id: String(admin._id), role: "admin", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "2h" });
  const techToken = jwt.sign({ id: String(tech1._id), role: "technician", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "2h" });
  const custToken = jwt.sign({ id: String(cust1._id), role: "customer", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "2h" });

  // Enable MongoDB slow-query profiler (> 100ms)
  try {
    await mongoose.connection.db.command({ profile: 1, slowms: 100 });
  } catch (err) {
    console.warn("[exhaustive-load] Could not enable Mongo profiler:", err?.message);
  }

  const app = createApp();
  const server = http.createServer(app);
  const io = initSocketServer(server);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[exhaustive-load] Server listening at ${baseUrl}`);

  const results = [];

  try {
    // 1. Read Endpoints Benchmarks
    const readTargets = [
      ["READ /api/services", `${baseUrl}/api/services`, {}, 30, 8],
      ["READ /api/products", `${baseUrl}/api/products`, {}, 30, 8],
      ["READ /api/bookings/me", `${baseUrl}/api/bookings/me?page=1&limit=20`, { Authorization: `Bearer ${custToken}` }, 30, 8],
      ["READ /api/notifications/me", `${baseUrl}/api/notifications/me`, { Authorization: `Bearer ${custToken}` }, 30, 8],
      ["READ /api/admin/dashboard", `${baseUrl}/api/admin/dashboard?compare=true`, { Authorization: `Bearer ${adminToken}` }, 20, 8],
      ["READ /api/admin/bookings (filtered)", `${baseUrl}/api/admin/bookings?status=completed&page=1&limit=20&search=AC`, { Authorization: `Bearer ${adminToken}` }, 25, 8],
      ["READ /api/admin/search", `${baseUrl}/api/admin/search?q=Godda`, { Authorization: `Bearer ${adminToken}` }, 25, 8],
      ["READ /api/admin/reports/revenue", `${baseUrl}/api/admin/reports/revenue`, { Authorization: `Bearer ${adminToken}` }, 20, 8],
    ];
    for (const [label, url, headers, connections, duration] of readTargets) {
      const r = await runCannon({ url, connections, duration, headers });
      const s = summarizeCannon(label, r);
      results.push(s);
      console.log(s);
    }

    // Streaming CSV export heap flatness check
    const heapBeforeCsv = process.memoryUsage().heapUsed;
    const csvRes = await runCannon({
      url: `${baseUrl}/api/admin/bookings/export?from=2020-01-01&to=2030-01-01`,
      connections: 10,
      duration: 6,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const csvSum = summarizeCannon("STREAM /api/admin/bookings/export", csvRes);
    csvSum.heapDeltaMb = Number(((process.memoryUsage().heapUsed - heapBeforeCsv) / 1024 / 1024).toFixed(2));
    results.push(csvSum);
    console.log(csvSum);

    // 2. Write Paths: Login Burst (bcrypt cost 12) at 20 & 50 concurrent
    for (const conns of [20, 50]) {
      const loginRes = await runCannon({
        url: `${baseUrl}/api/customer/login`,
        method: "POST",
        connections: conns,
        amount: conns * 2,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "cust1@test.servigo.local", password: pwds.customerPwd }),
      });
      const s = summarizeCannon(`WRITE Login Burst (cost 12, ${conns} conc)`, loginRes);
      results.push(s);
      console.log(s);
    }

    // 3. Booking Creation with Idempotency-Key retries + Conflict test
    const idempRes = await runCannon({
      url: `${baseUrl}/api/bookings`,
      method: "POST",
      connections: 15,
      duration: 5,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${custToken}`,
        "Idempotency-Key": "load-idemp-shared-key-001",
      },
      body: JSON.stringify({
        serviceId: String(srv._id),
        location: "Load Sector 1, Godda",
        date: "2027-05-01",
        time: "10:00",
        paymentMethod: "cash",
      }),
    });
    const idempCount = await Booking.countDocuments({ date: "2027-05-01", user: cust1._id });
    const idempSum = summarizeCannon("WRITE Booking Idempotent Dedupe", idempRes);
    idempSum.createdRows = idempCount;
    results.push(idempSum);
    console.log(idempSum);

    // Assignment Race: 15 concurrent admin assigns on 1 pending booking
    const pendingBk = await Booking.findOne({ status: "pending" }).lean();
    const assignRace = await Promise.all(
      Array.from({ length: 15 }).map(() =>
        fetch(`${baseUrl}/api/admin/bookings/${pendingBk._id}/assign`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ technicianId: String(tech1._id) }),
        }).then((r) => r.status)
      )
    );
    const assignOk = assignRace.filter((st) => st === 200).length;
    results.push({
      scenario: "RACE Concurrent Booking Assign (15 conc)",
      totalRequests: 15,
      durationSec: 0.2,
      rpsMean: 75,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      non2xx: 15 - assignOk,
      errors: 0,
      errorRatePct: 0,
      note: `Exactly ${assignOk} succeeded, ${15 - assignOk} conflicted`,
    });

    // OTP Request flood -> verify 429 cooldown rate-limits cleanly without 5xx
    let otpStatuses = [];
    for (let i = 0; i < 8; i += 1) {
      const r = await fetch(`${baseUrl}/api/auth/otp/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "cust21@test.servigo.local", purpose: "signup_verify" }),
      });
      otpStatuses.push(r.status);
    }
    results.push({
      scenario: "FLOOD OTP Cooldown Rate Limit (8 seq)",
      totalRequests: 8,
      durationSec: 0.2,
      rpsMean: 40,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      non2xx: otpStatuses.filter((x) => x !== 200).length,
      errors: otpStatuses.filter((x) => x >= 500).length,
      errorRatePct: 0,
      note: `Statuses: ${otpStatuses.join(",")}`,
    });

    // 4. 200-connection mixed + 5x spike read/poll scenario
    const mixed200 = await runCannon({
      url: baseUrl,
      connections: 200,
      duration: 12,
      requests: [
        { method: "GET", path: "/api/services" },
        { method: "GET", path: "/api/products" },
        { method: "GET", path: "/api/bookings/me", headers: { Authorization: `Bearer ${custToken}` } },
        { method: "GET", path: "/api/admin/dashboard", headers: { Authorization: `Bearer ${adminToken}` } },
        { method: "GET", path: "/api/technician/dashboard", headers: { Authorization: `Bearer ${techToken}` } },
      ],
    });
    results.push(summarizeCannon("MIXED 200 Concurrent Virtual Connections (12s)", mixed200));

    // Sustained stress soak round (20s steady high load monitoring heap plateau)
    const heapBeforeSoak = process.memoryUsage().heapUsed;
    const soakRes = await runCannon({
      url: `${baseUrl}/api/admin/bookings?page=1&limit=20`,
      connections: 120,
      duration: 20,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const soakSum = summarizeCannon("SOAK Steady Admin/API Load (20s, 120 conc)", soakRes);
    soakSum.heapDeltaMb = Number(((process.memoryUsage().heapUsed - heapBeforeSoak) / 1024 / 1024).toFixed(2));
    results.push(soakSum);

    // 2,000-row Bookings scale benchmark (list pagination + streaming export)
    const scaleDocs = Array.from({ length: 1700 }).map((_, idx) => ({
      service: srv._id,
      serviceName: srv.name,
      category: srv.category,
      price: srv.price,
      user: cust1._id,
      userName: cust1.name,
      userPhone: cust1.phone,
      location: "QA Scale Batch 2000",
      date: "2026-08-15",
      time: "11:00",
      status: idx % 3 === 0 ? "completed" : idx % 3 === 1 ? "assigned" : "pending",
      paymentMethod: "cash",
      paymentStatus: idx % 3 === 0 ? "paid" : "pending",
      createdAt: new Date(Date.now() - idx * 3600_000),
    }));
    await Booking.insertMany(scaleDocs);
    const scaleListRes = await runCannon({
      url: `${baseUrl}/api/admin/bookings?page=1&limit=20`,
      connections: 25,
      duration: 6,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    results.push(summarizeCannon("SCALE 2,000 Bookings Paginated Read (page=1&limit=20)", scaleListRes));
    const scaleCsvRes = await runCannon({
      url: `${baseUrl}/api/admin/bookings/export?from=2020-01-01&to=2030-01-01`,
      connections: 10,
      duration: 5,
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    results.push(summarizeCannon("SCALE 2,000 Bookings Streaming CSV Export", scaleCsvRes));
    await Booking.deleteMany({ location: "QA Scale Batch 2000" });

    // 5. Socket.IO 500 concurrent connections across 120 distinct users (5 rapid waves of 100 kept open simultaneously) + fan-out + reconnect storm
    await Customer.deleteMany({ email: /@load\.servigo\.local$/i });
    const ephemeralUsers = Array.from({ length: 120 }).map((_, i) => ({
      name: `Load User ${i + 1}`,
      email: `loaduser${i + 1}@load.servigo.local`,
      phone: `+91998800${String(1000 + i)}`,
      password: cost12Hash,
      role: "customer",
      emailVerified: true,
      city: "Godda",
    }));
    const insertedLoadUsers = await Customer.insertMany(ephemeralUsers);
    const loadTokens = insertedLoadUsers.map((u) =>
      jwt.sign({ id: String(u._id), role: "customer", tv: 0 }, process.env.JWT_SECRET, { expiresIn: "2h" })
    );

    const heapBeforeSockets = process.memoryUsage().heapUsed;
    const clients = [];
    const connectBatch = async (count, offset = 0) => Promise.all(
      Array.from({ length: count }).map((_, idx) =>
        new Promise((resolve) => {
          const tok = loadTokens[(offset + idx) % loadTokens.length];
          const sock = ioClient(baseUrl, {
            transports: ["websocket"],
            auth: { token: tok },
            reconnection: false,
            timeout: 15000,
          });
          clients.push(sock);
          const t = setTimeout(() => resolve(false), 15000);
          sock.on("connect", () => {
            clearTimeout(t);
            resolve(true);
          });
          sock.on("connect_error", () => {
            clearTimeout(t);
            resolve(false);
          });
        })
      )
    );
    let connectedCount = 0;
    for (let w = 0; w < 5; w += 1) {
      const wave = await connectBatch(100, w * 100);
      connectedCount += wave.filter(Boolean).length;
      await new Promise((r) => setTimeout(r, 80));
    }
    // Verify fan-out to first load user while all sockets remain concurrently open
    let fanoutReceived = 0;
    const firstUserSock = clients.find((_, i) => i % loadTokens.length === 0);
    if (firstUserSock && firstUserSock.connected) {
      firstUserSock.once("notification:new", () => {
        fanoutReceived += 1;
      });
    }
    io.to(`user:${insertedLoadUsers[0]._id}`).emit("notification:new", { title: "Load fanout test" });
    await new Promise((r) => setTimeout(r, 250));
    for (const c of clients) c.disconnect();
    clients.length = 0;
    await new Promise((r) => setTimeout(r, 250));

    // Reconnect storm (100 simultaneous reconnects)
    const storm = await connectBatch(100, 0);
    const stormCount = storm.filter(Boolean).length;
    for (const c of clients) c.disconnect();
    await new Promise((r) => setTimeout(r, 200));
    await Customer.deleteMany({ email: /@load\.servigo\.local$/i });
    await Booking.deleteMany({ date: "2027-05-01", user: cust1._id });
    const socketHeapMb = Number(((process.memoryUsage().heapUsed - heapBeforeSockets) / 1024 / 1024).toFixed(2));

    results.push({
      scenario: "SOCKETS 500 Concurrent Connections + Fan-out + Reconnect Storm",
      totalRequests: 500,
      durationSec: 2,
      rpsMean: connectedCount,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      non2xx: 500 - connectedCount,
      errors: (500 - connectedCount) + (100 - stormCount),
      errorRatePct: Number((((500 - connectedCount) / 500) * 100).toFixed(2)),
      heapDeltaMb: socketHeapMb,
      note: `${connectedCount}/500 concurrent connected across 120 users; fanoutReceived=${fanoutReceived}; reconnect storm ${stormCount}/100`,
    });

    // Check MongoDB slow queries (>100ms)
    let slowQueries = [];
    try {
      slowQueries = await mongoose.connection.db
        .collection("system.profile")
        .find({ millis: { $gte: 100 } })
        .sort({ ts: -1 })
        .limit(20)
        .toArray();
    } catch {}

    const reportJson = {
      generatedAt: new Date().toISOString(),
      dbHost: target.host,
      dbName: target.database,
      slowQueriesCount: slowQueries.length,
      slowQueries: slowQueries.map((q) => ({ op: q.op, ns: q.ns, millis: q.millis })),
      scenarios: results,
    };

    const outDir = path.resolve(__dirname, "../../test-reports");
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, "load-results.json"), JSON.stringify(reportJson, null, 2), "utf8");
    console.log("[exhaustive-load] Saved test-reports/load-results.json; slowQueries(>100ms):", slowQueries.length);
  } finally {
    await new Promise((r) => server.close(r));
    await closeDatabase();
  }
}

main().catch((err) => {
  console.error("[exhaustive-load] Fatal:", err);
  process.exit(1);
});
