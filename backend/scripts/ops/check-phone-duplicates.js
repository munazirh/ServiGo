require("dotenv").config();
const mongoose = require("mongoose");
const { assertLocalMongoUri, describeMongoTarget } = require("../../config/db");
const Customer = require("../../models/Customer");
const { normalizePhone } = require("../../utils/sanitize");

/**
 * Shared read-only phone format & canonical duplicate analyzer.
 * Used both standalone and as a safety gate inside create-indexes.js.
 */
async function analyzePhoneDuplicates() {
  const users = await Customer.find({}).select("_id role phone email").lean();
  const byCanonical = new Map();
  const byEmail = new Map();
  let nonCanonicalCount = 0;
  let emptyCount = 0;

  for (const u of users) {
    const cleanEmail = String(u.email || "").trim().toLowerCase();
    if (cleanEmail) {
      const list = byEmail.get(cleanEmail) || [];
      list.push(String(u._id));
      byEmail.set(cleanEmail, list);
    }

    const raw = String(u.phone || "").trim();
    if (!raw) {
      emptyCount += 1;
      continue;
    }
    const canonical = normalizePhone(raw);
    if (raw !== canonical) {
      nonCanonicalCount += 1;
    }
    const list = byCanonical.get(canonical) || [];
    list.push({ id: String(u._id), role: u.role, rawLen: raw.length });
    byCanonical.set(canonical, list);
  }

  const phoneCollisions = [...byCanonical.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([, list]) => list.map((item) => item.id));

  const emailCollisions = [...byEmail.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([, list]) => list);

  return {
    totalUsers: users.length,
    emptyPhones: emptyCount,
    nonCanonicalFormats: nonCanonicalCount,
    phoneCollisions,
    emailCollisions,
  };
}

/**
 * Read-only DRY-RUN diagnostic script to detect mixed phone formats and collisions.
 * Makes ZERO database modifications.
 */
async function run() {
  const approveOnline = process.argv.includes("--i-approve-online");
  const uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/servigo";

  assertLocalMongoUri(uri, approveOnline);
  const target = describeMongoTarget(uri);
  console.log(`Target DB (DRY-RUN READ ONLY): host=${target.host} db=${target.database} local=${target.isLocal}`);

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const summary = await analyzePhoneDuplicates();

  console.log("Phone Diagnostic Summary (READ-ONLY):", {
    totalUsers: summary.totalUsers,
    emptyPhones: summary.emptyPhones,
    nonCanonicalFormats: summary.nonCanonicalFormats,
    canonicalPhoneCollisions: summary.phoneCollisions.length,
    emailCollisions: summary.emailCollisions.length,
  });

  for (const ids of summary.phoneCollisions) {
    console.log(`  Phone collision across user IDs: ${ids.join(", ")}`);
  }
  for (const ids of summary.emailCollisions) {
    console.log(`  Email collision across user IDs: ${ids.join(", ")}`);
  }

  if (summary.phoneCollisions.length > 0 || summary.emailCollisions.length > 0) {
    process.exitCode = 1;
  }

  await mongoose.connection.close();
}

if (require.main === module) {
  run().catch((err) => {
    console.error("Phone check script failed:", err.message);
    process.exit(1);
  });
}

module.exports = { analyzePhoneDuplicates };
