require("dotenv").config();
const mongoose = require("mongoose");
const { assertLocalMongoUri, describeMongoTarget } = require("../../config/db");
const { analyzePhoneDuplicates } = require("./check-phone-duplicates");

// Register all models so schema indexes are loaded
const Customer = require("../../models/Customer");
const Booking = require("../../models/Booking");
const Service = require("../../models/Service");
const Product = require("../../models/Product");
const Ticket = require("../../models/Ticket");
const Notification = require("../../models/Notification");
const AuditLog = require("../../models/AuditLog");
const OtpToken = require("../../models/OtpToken");
const LoginAttempt = require("../../models/LoginAttempt");
const IdempotencyRecord = require("../../models/IdempotencyRecord");
const { Payment } = require("../../models/Payment");
const WebhookEvent = require("../../models/WebhookEvent");
const CashSettlement = require("../../models/CashSettlement");

const MODELS = [
  { name: "Customer", model: Customer },
  { name: "Booking", model: Booking },
  { name: "Service", model: Service },
  { name: "Product", model: Product },
  { name: "Ticket", model: Ticket },
  { name: "Notification", model: Notification },
  { name: "AuditLog", model: AuditLog },
  { name: "OtpToken", model: OtpToken },
  { name: "LoginAttempt", model: LoginAttempt },
  { name: "IdempotencyRecord", model: IdempotencyRecord },
  { name: "Payment", model: Payment },
  { name: "WebhookEvent", model: WebhookEvent },
  { name: "CashSettlement", model: CashSettlement },
];

function serializeKey(keyObj = {}) {
  return JSON.stringify(
    Object.entries(keyObj).map(([k, v]) => [k, v])
  );
}

function getExpectedIndexes(model) {
  const list = [{ key: serializeKey({ _id: 1 }), unique: false, sparse: false, ttl: undefined, label: "{_id:1}" }];
  for (const [spec, opts] of model.schema.indexes()) {
    list.push({
      key: serializeKey(spec),
      spec,
      unique: Boolean(opts?.unique),
      sparse: Boolean(opts?.sparse),
      ttl: opts?.expireAfterSeconds,
      label: JSON.stringify(spec),
    });
  }
  return list;
}

async function computeIndexDiff() {
  const diff = [];
  for (const { name, model } of MODELS) {
    const expected = getExpectedIndexes(model);
    let existingRaw = [];
    try {
      existingRaw = await model.collection.indexes();
    } catch {
      // Collection does not exist yet -> all non-_id indexes are missing
      existingRaw = [{ key: { _id: 1 } }];
    }

    const existingMap = new Map();
    for (const idx of existingRaw) {
      const k = serializeKey(idx.key);
      existingMap.set(k, {
        name: idx.name,
        key: k,
        unique: Boolean(idx.unique),
        sparse: Boolean(idx.sparse),
        ttl: idx.expireAfterSeconds,
      });
    }

    const missing = [];
    const matched = [];
    const mismatched = [];
    const extra = [];

    for (const exp of expected) {
      const found = existingMap.get(exp.key);
      if (!found) {
        missing.push(exp);
        continue;
      }
      const sameUnique = exp.key === serializeKey({ _id: 1 }) || exp.unique === found.unique;
      const sameSparse = exp.sparse === found.sparse;
      const sameTtl = exp.ttl === found.ttl;
      if (sameUnique && sameSparse && sameTtl) {
        matched.push(exp);
      } else {
        mismatched.push({ expected: exp, existing: found });
      }
    }

    const expectedKeys = new Set(expected.map((e) => e.key));
    for (const [k, ex] of existingMap.entries()) {
      if (!expectedKeys.has(k)) {
        extra.push(ex);
      }
    }

    diff.push({ name, model, expected, missing, matched, mismatched, extra });
  }
  return diff;
}

async function run({
  uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/servigo",
  dryRun = process.argv.includes("--dry-run"),
  approveOnline = process.argv.includes("--i-approve-online"),
  silent = false,
} = {}) {
  assertLocalMongoUri(uri, approveOnline);
  const target = describeMongoTarget(uri);
  if (!silent) {
    console.log(`Target DB: host=${target.host} db=${target.database} local=${target.isLocal}`);
  }

  const alreadyConnected = mongoose.connection.readyState === 1;
  if (!alreadyConnected) {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  }

  const [conflictSummary, beforeDiff] = await Promise.all([
    analyzePhoneDuplicates(),
    computeIndexDiff(),
  ]);

  if (!silent) {
    console.log("\n=== Expected vs Existing Index Diff ===");
    for (const item of beforeDiff) {
      console.log(
        `- ${item.name}: matched=${item.matched.length}, missing=${item.missing.length}, mismatched=${item.mismatched.length}, extra=${item.extra.length}`
      );
      for (const m of item.missing) {
        console.log(
          `    [MISSING] ${m.label} unique=${m.unique} sparse=${m.sparse}${m.ttl !== undefined ? ` ttl=${m.ttl}s` : ""}`
        );
      }
      for (const mm of item.mismatched) {
        console.log(
          `    [MISMATCH] ${mm.expected.label} expected(unique=${mm.expected.unique},sparse=${mm.expected.sparse},ttl=${mm.expected.ttl}) vs existing(unique=${mm.existing.unique},sparse=${mm.existing.sparse},ttl=${mm.existing.ttl})`
        );
      }
    }
  }

  const hasConflicts =
    conflictSummary.phoneCollisions.length > 0 || conflictSummary.emailCollisions.length > 0;

  if (dryRun) {
    if (!silent) {
      if (hasConflicts) {
        console.warn("\nWARNING: Duplicate email/phone conflicts detected (check-phone-duplicates):", {
          canonicalPhoneCollisions: conflictSummary.phoneCollisions.length,
          emailCollisions: conflictSummary.emailCollisions.length,
        });
      }
      console.log("\nDry run complete. No DB writes executed.");
    }
    if (!alreadyConnected) await mongoose.connection.close();
    return { dryRun: true, hasConflicts, conflictSummary, beforeDiff };
  }

  if (hasConflicts) {
    const err = new Error(
      `Refusing to create unique indexes: ${conflictSummary.phoneCollisions.length} canonical phone conflict(s), ${conflictSummary.emailCollisions.length} email conflict(s). Resolve duplicates first.`
    );
    err.code = "DUPLICATE_CONFLICT";
    if (!alreadyConnected) await mongoose.connection.close();
    throw err;
  }

  for (const { name, model } of MODELS) {
    // If legacy non-sparse phone_1 exists and no duplicate conflicts remain, drop it before recreating sparse unique phone_1
    const diffEntry = beforeDiff.find((d) => d.name === name);
    const phoneMismatch = diffEntry?.mismatched?.find(
      (m) => m.expected.key === serializeKey({ phone: 1 }) && m.existing.name
    );
    if (phoneMismatch) {
      await model.collection.dropIndex(phoneMismatch.existing.name);
      if (!silent) console.log(`Dropped stale non-sparse index ${phoneMismatch.existing.name} on ${name}`);
    }
    await model.createIndexes();
    if (!silent) console.log(`Synced indexes for ${name}`);
  }

  const afterDiff = await computeIndexDiff();
  if (!alreadyConnected) await mongoose.connection.close();
  if (!silent) console.log("All indexes created successfully.");
  return { dryRun: false, hasConflicts: false, conflictSummary, beforeDiff, afterDiff };
}

if (require.main === module) {
  run()
    .then(() => {
      // ensure exit code stays 0
    })
    .catch((err) => {
      console.error("Index script failed:", err.message);
      process.exit(1);
    });
}

module.exports = { run, computeIndexDiff, MODELS };
