require("dotenv").config();
const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const { assertLocalMongoUri, describeMongoTarget } = require("../../config/db");
const {
  isCloudinaryConfigured,
  uploadBufferToCloudinary,
} = require("../../services/cloudinaryService");
const Service = require("../../models/Service");
const Product = require("../../models/Product");

async function run() {
  const apply = process.argv.includes("--apply");
  const approveOnline = process.argv.includes("--i-approve-online");
  const uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/servigo";

  assertLocalMongoUri(uri, approveOnline);
  const target = describeMongoTarget(uri);
  console.log(`Target DB: host=${target.host} db=${target.database} mode=${apply ? "APPLY" : "DRY-RUN"}`);

  if (apply && !isCloudinaryConfigured()) {
    throw new Error("CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET must be set to --apply.");
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });

  const [services, products] = await Promise.all([
    Service.find({ isDeleted: { $ne: true }, image: /\/uploads\//, imagePublicId: { $in: ["", null] } }).lean(),
    Product.find({ isDeleted: { $ne: true }, images: /\/uploads\//, imagePublicId: { $in: ["", null] } }).lean(),
  ]);

  console.log(`Found ${services.length} services and ${products.length} products referencing local /uploads/ files.`);

  const uploadsDir = path.join(__dirname, "..", "..", "uploads");
  for (const srv of services) {
    const filename = path.basename(String(srv.image).split("?")[0]);
    const localPath = path.join(uploadsDir, filename);
    console.log(`- Service "${srv.name}" (${srv._id}) -> ${filename} (exists=${fs.existsSync(localPath)})`);
    if (apply && fs.existsSync(localPath)) {
      const buf = fs.readFileSync(localPath);
      const uploaded = await uploadBufferToCloudinary({ buffer: buf, kind: "services" });
      await Service.updateOne(
        { _id: srv._id },
        { $set: { image: uploaded.secureUrl, imagePublicId: uploaded.publicId } }
      );
      console.log(`  Uploaded -> ${uploaded.publicId}`);
    }
  }

  for (const prod of products) {
    const firstImg = prod.images?.[0] || "";
    const filename = path.basename(String(firstImg).split("?")[0]);
    const localPath = path.join(uploadsDir, filename);
    console.log(`- Product "${prod.name}" (${prod._id}) -> ${filename} (exists=${fs.existsSync(localPath)})`);
    if (apply && fs.existsSync(localPath)) {
      const buf = fs.readFileSync(localPath);
      const uploaded = await uploadBufferToCloudinary({ buffer: buf, kind: "products" });
      await Product.updateOne(
        { _id: prod._id },
        { $set: { "images.0": uploaded.secureUrl, imagePublicId: uploaded.publicId } }
      );
      console.log(`  Uploaded -> ${uploaded.publicId}`);
    }
  }

  await mongoose.connection.close();
  console.log(apply ? "Migration finished." : "Dry run finished (pass --apply to upload).");
}

run().catch((err) => {
  console.error("Migration script failed:", err.message);
  process.exit(1);
});
