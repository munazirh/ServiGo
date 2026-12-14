require("dotenv").config();
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const { assertLocalMongoUri, describeMongoTarget } = require("../../config/db");
const Customer = require("../../models/Customer");
const {
  isCloudinaryConfigured,
  verifyDocumentMagicBytes,
  uploadPrivateDocumentToCloudinary,
} = require("../../services/cloudinaryService");

const UPLOADS_DIR = path.join(__dirname, "..", "..", "uploads");
const PRIVATE_DIR = path.join(__dirname, "..", "..", "private_uploads");

const EXT_TO_MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

function resolveLocalUploadPath(rawUrl = "") {
  const str = String(rawUrl || "").trim();
  if (!str) return "";
  const idx = str.indexOf("/uploads/");
  if (idx === -1) return "";
  const rel = str.slice(idx + "/uploads/".length).split("?")[0];
  const base = path.basename(rel);
  if (!base || base === "." || base === "..") return "";
  return path.join(UPLOADS_DIR, base);
}

async function migrateSingleField({ filePath, docType, apply }) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { status: "missing_on_disk", filePath };
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = EXT_TO_MIME[ext];
  if (!mime) {
    return { status: "unsupported_extension", filePath };
  }
  const buffer = await fs.promises.readFile(filePath);
  if (!verifyDocumentMagicBytes(buffer, mime)) {
    return { status: "invalid_magic_bytes", filePath };
  }

  if (!apply) {
    return {
      status: "would_migrate",
      filePath,
      targetStorage: isCloudinaryConfigured() ? "cloudinary_authenticated" : "private_local",
      bytes: buffer.length,
    };
  }

  if (isCloudinaryConfigured()) {
    const uploaded = await uploadPrivateDocumentToCloudinary({ buffer, mime, docType });
    return {
      status: "migrated",
      filePath,
      publicId: uploaded.publicId,
      storage: uploaded.storage,
    };
  }

  if (!fs.existsSync(PRIVATE_DIR)) {
    fs.mkdirSync(PRIVATE_DIR, { recursive: true });
  }
  const randomName = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${ext}`;
  await fs.promises.writeFile(path.join(PRIVATE_DIR, randomName), buffer);
  return {
    status: "migrated",
    filePath,
    publicId: `private:${randomName}`,
    storage: "private_local",
  };
}

/**
 * Dry-run by default. Pass --apply to copy/upload legacy /uploads KYC documents
 * to private storage, update idProofPublicId / skillCertificatePublicId, and
 * list old /uploads files for manual deletion (NEVER auto-deletes files).
 */
async function runMigration({
  uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/servigo",
  apply = process.argv.includes("--apply"),
  approveOnline = process.argv.includes("--i-approve-online"),
  silent = false,
} = {}) {
  assertLocalMongoUri(uri, approveOnline);
  const target = describeMongoTarget(uri);
  if (!silent) {
    console.log(
      `Target DB: host=${target.host} db=${target.database} local=${target.isLocal} mode=${apply ? "APPLY" : "DRY-RUN"}`
    );
  }

  const alreadyConnected = mongoose.connection.readyState === 1;
  if (!alreadyConnected) {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  }

  const providers = await Customer.find({
    role: "technician",
    $or: [
      { "technicianProfile.idProofUrl": /\/uploads\//i },
      { "technicianProfile.skillCertificateUrl": /\/uploads\//i },
    ],
  })
    .select("_id name technicianProfile")
    .lean();

  const summary = {
    scanned: providers.length,
    migratedFields: 0,
    wouldMigrateFields: 0,
    missingFiles: [],
    oldFilesToDeleteManually: [],
  };

  for (const prov of providers) {
    const tp = prov.technicianProfile || {};
    const updates = {};

    if (tp.idProofUrl && /\/uploads\//i.test(tp.idProofUrl) && !tp.idProofPublicId) {
      const localPath = resolveLocalUploadPath(tp.idProofUrl);
      const res = await migrateSingleField({ filePath: localPath, docType: "id_proof", apply });
      if (res.status === "migrated") {
        updates["technicianProfile.idProofPublicId"] = res.publicId;
        updates["technicianProfile.idProofUrl"] = "";
        summary.migratedFields += 1;
        summary.oldFilesToDeleteManually.push(localPath);
      } else if (res.status === "would_migrate") {
        summary.wouldMigrateFields += 1;
        summary.oldFilesToDeleteManually.push(localPath);
      } else {
        summary.missingFiles.push({ providerId: String(prov._id), field: "idProofUrl", reason: res.status, localPath });
      }
    }

    if (
      tp.skillCertificateUrl &&
      /\/uploads\//i.test(tp.skillCertificateUrl) &&
      !tp.skillCertificatePublicId
    ) {
      const localPath = resolveLocalUploadPath(tp.skillCertificateUrl);
      const res = await migrateSingleField({ filePath: localPath, docType: "certificate", apply });
      if (res.status === "migrated") {
        updates["technicianProfile.skillCertificatePublicId"] = res.publicId;
        updates["technicianProfile.skillCertificateUrl"] = "";
        summary.migratedFields += 1;
        summary.oldFilesToDeleteManually.push(localPath);
      } else if (res.status === "would_migrate") {
        summary.wouldMigrateFields += 1;
        summary.oldFilesToDeleteManually.push(localPath);
      } else {
        summary.missingFiles.push({
          providerId: String(prov._id),
          field: "skillCertificateUrl",
          reason: res.status,
          localPath,
        });
      }
    }

    if (apply && Object.keys(updates).length > 0) {
      await Customer.updateOne({ _id: prov._id }, { $set: updates });
    }
  }

  if (!silent) {
    console.log("KYC Private Migration Summary:", {
      mode: apply ? "APPLY" : "DRY-RUN",
      scannedProviders: summary.scanned,
      wouldMigrateFields: summary.wouldMigrateFields,
      migratedFields: summary.migratedFields,
      missingOrSkipped: summary.missingFiles.length,
    });
    if (summary.oldFilesToDeleteManually.length > 0) {
      console.log(
        apply
          ? "Legacy /uploads files migrated to private storage — verify backups and delete these old files manually:"
          : "Legacy /uploads files queued for migration (will NOT be auto-deleted):"
      );
      for (const f of summary.oldFilesToDeleteManually) {
        console.log(`  - ${f}`);
      }
    }
  }

  if (!alreadyConnected) {
    await mongoose.connection.close();
  }
  return summary;
}

if (require.main === module) {
  runMigration().catch((err) => {
    console.error("KYC migration failed:", err.message);
    process.exit(1);
  });
}

module.exports = { runMigration, resolveLocalUploadPath };
