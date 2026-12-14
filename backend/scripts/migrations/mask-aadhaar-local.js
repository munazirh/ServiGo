require("dotenv").config();
const mongoose = require("mongoose");
const { assertLocalMongoUri, describeMongoTarget } = require("../../config/db");
const Customer = require("../../models/customer");
const { maskAadhaar } = require("../../utils/sanitize");

/**
 * Dry-run script to inspect legacy unmasked Aadhaar numbers locally.
 * Intentionally refuses non-local DBs and performs zero writes unless --apply is passed locally.
 */
async function run() {
  const apply = process.argv.includes("--apply");
  const approveOnline = process.argv.includes("--i-approve-online");
  const uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/servigo";

  assertLocalMongoUri(uri, approveOnline);
  const target = describeMongoTarget(uri);
  console.log(`Target DB: host=${target.host} db=${target.database} local=${target.isLocal} mode=${apply ? "APPLY" : "DRY-RUN"}`);

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });

  const technicians = await Customer.find({
    "technicianProfile.aadhaarNumber": { $exists: true, $ne: "" },
  })
    .select("_id role technicianProfile.aadhaarNumber")
    .lean();

  let needsMaskCount = 0;
  for (const t of technicians) {
    const raw = String(t.technicianProfile?.aadhaarNumber || "");
    const masked = maskAadhaar(raw);
    if (raw !== masked) {
      needsMaskCount += 1;
      console.log(`- User ${t._id}: unmasked pattern detected -> will mask to "${masked}"`);
      if (apply) {
        await Customer.updateOne(
          { _id: t._id },
          { $set: { "technicianProfile.aadhaarNumber": masked } }
        );
      }
    }
  }

  console.log(`Summary: ${needsMaskCount} records require masking out of ${technicians.length} with Aadhaar data.`);
  await mongoose.connection.close();
}

run().catch((err) => {
  console.error("Mask script failed:", err.message);
  process.exit(1);
});
