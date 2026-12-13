require("dotenv").config();
const mongoose = require("mongoose");
const { assertLocalMongoUri, describeMongoTarget } = require("../config/db");

// Register all models so schema indexes are loaded
const Customer = require("../models/customer");
const Booking = require("../models/Booking");
const Service = require("../models/Service");
const Product = require("../models/product");
const Ticket = require("../models/Ticket");
const Notification = require("../models/Notification");
const AuditLog = require("../models/AuditLog");
const OtpToken = require("../models/OtpToken");
const LoginAttempt = require("../models/LoginAttempt");
const IdempotencyRecord = require("../models/IdempotencyRecord");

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
];

async function run() {
  const approveOnline = process.argv.includes("--i-approve-online");
  const dryRun = process.argv.includes("--dry-run");
  const uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/servigo";

  assertLocalMongoUri(uri, approveOnline);
  const target = describeMongoTarget(uri);
  console.log(`Target DB: host=${target.host} db=${target.database} local=${target.isLocal}`);

  console.log("\nPlanned Schema Indexes:");
  for (const { name, model } of MODELS) {
    console.log(
      `- ${name}:`,
      JSON.stringify(
        model.schema
          .indexes()
          .map(([spec, opts]) => ({ spec, unique: !!opts?.unique, sparse: !!opts?.sparse, ttl: opts?.expireAfterSeconds }))
      )
    );
  }

  if (dryRun) {
    console.log("\nDry run complete. No DB writes executed.");
    return;
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });

  // Pre-check duplicates before syncing unique indexes
  const [dupEmails, dupPhones] = await Promise.all([
    Customer.aggregate([
      { $group: { _id: "$email", count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
    ]),
    Customer.aggregate([
      { $match: { phone: { $exists: true, $nin: [null, ""] } } },
      { $group: { _id: "$phone", count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
    ]),
  ]);

  if (dupEmails.length > 0 || dupPhones.length > 0) {
    console.error("Duplicate conflict detected BEFORE index creation:", {
      duplicateEmails: dupEmails.length,
      duplicatePhones: dupPhones.length,
    });
    process.exitCode = 1;
    await mongoose.connection.close();
    return;
  }

  for (const { name, model } of MODELS) {
    await model.createIndexes();
    console.log(`Synced indexes for ${name}`);
  }

  await mongoose.connection.close();
  console.log("All indexes created successfully.");
}

run().catch((err) => {
  console.error("Index script failed:", err.message);
  process.exit(1);
});
