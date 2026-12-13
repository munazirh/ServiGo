require("dotenv").config();
const mongoose = require("mongoose");
const { assertLocalMongoUri, describeMongoTarget } = require("../config/db");
const Customer = require("../models/customer");
const { normalizePhone } = require("../utils/sanitize");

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

  const users = await Customer.find({}).select("_id role phone").lean();
  const byCanonical = new Map();
  let nonCanonicalCount = 0;
  let emptyCount = 0;

  for (const u of users) {
    const raw = String(u.phone || "").trim();
    if (!raw) {
      emptyCount += 1;
      continue;
    }
    const canonical = normalizePhone(raw);
    if (raw !== canonical) {
      nonCanonicalCount += 1;
      console.log(`- Non-canonical format: id=${u._id} role=${u.role} rawLen=${raw.length}`);
    }
    const list = byCanonical.get(canonical) || [];
    list.push(String(u._id));
    byCanonical.set(canonical, list);
  }

  const duplicates = [...byCanonical.entries()].filter(([, ids]) => ids.length > 1);
  console.log("Phone Diagnostic Summary (READ-ONLY):", {
    totalUsers: users.length,
    emptyPhones: emptyCount,
    nonCanonicalFormats: nonCanonicalCount,
    canonicalCollisions: duplicates.length,
  });

  for (const [, ids] of duplicates) {
    console.log(`  Collision across user IDs: ${ids.join(", ")}`);
  }

  await mongoose.connection.close();
}

run().catch((err) => {
  console.error("Phone check script failed:", err.message);
  process.exit(1);
});
