const crypto = require("node:crypto");
const cloudinary = require("cloudinary").v2;
const { logger } = require("../config/logger");

function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );
}

function configureCloudinary() {
  if (!isCloudinaryConfigured()) return false;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  return true;
}

function verifyImageMagicBytes(buffer, mime) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  const m = String(mime || "").toLowerCase();

  // JPEG: FF D8 FF
  if (m === "image/jpeg" || m === "image/jpg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (m === "image/png") {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  // GIF: GIF87a / GIF89a
  if (m === "image/gif") {
    const hdr = buffer.subarray(0, 6).toString("ascii");
    return hdr === "GIF87a" || hdr === "GIF89a";
  }
  // WEBP: RIFF....WEBP
  if (m === "image/webp") {
    return (
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  // AVIF: ....ftypavif / ....ftypavis
  if (m === "image/avif") {
    const header = buffer.subarray(4, 16).toString("ascii");
    return header.includes("ftypavif") || header.includes("ftypavis") || header.includes("ftypmif1");
  }
  return false;
}

function verifyDocumentMagicBytes(buffer, mime) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) return false;
  const m = String(mime || "").toLowerCase();
  if (m === "application/pdf") {
    return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  return verifyImageMagicBytes(buffer, m);
}

function uploadBufferToCloudinary({ buffer, kind = "services" }) {
  if (!configureCloudinary()) {
    throw new Error("Cloudinary environment variables are not configured.");
  }

  const folderMap = {
    services: "servigo/services",
    products: "servigo/products",
    avatars: "servigo/avatars",
  };
  const folder = folderMap[kind] || "servigo/services";
  const publicId = `img-${Date.now()}-${crypto.randomBytes(8).toString("hex")}`;

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        resource_type: "image",
        transformation: [
          { width: 1600, height: 1600, crop: "limit", quality: "auto", fetch_format: "auto" },
        ],
      },
      (err, result) => {
        if (err) return reject(err);
        resolve({
          url: result.secure_url || result.url,
          secureUrl: result.secure_url || result.url,
          publicId: result.public_id,
          width: result.width,
          height: result.height,
          bytes: result.bytes,
          storage: "cloudinary",
        });
      }
    );
    stream.end(buffer);
  });
}

function uploadPrivateDocumentToCloudinary({ buffer, mime, docType = "id_proof" }) {
  if (!configureCloudinary()) {
    throw new Error("Cloudinary environment variables are not configured.");
  }
  const isPdf = String(mime || "").toLowerCase() === "application/pdf";
  const resourceType = isPdf ? "raw" : "image";
  const folder = docType === "certificate" ? "servigo/private/certs" : "servigo/private/ids";
  const publicId = `doc-${Date.now()}-${crypto.randomBytes(8).toString("hex")}${isPdf ? ".pdf" : ""}`;

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        resource_type: resourceType,
        type: "authenticated",
      },
      (err, result) => {
        if (err) return reject(err);
        resolve({
          publicId: result.public_id,
          resourceType,
          bytes: result.bytes,
          storage: "cloudinary_authenticated",
        });
      }
    );
    stream.end(buffer);
  });
}

function getSignedPrivateDocUrl({ publicId, resourceType, expiresInSec = 120 }) {
  if (!publicId || !configureCloudinary()) return "";
  const resolvedType = resourceType || (publicId.toLowerCase().endsWith(".pdf") ? "raw" : "image");
  const expiresAt = Math.floor(Date.now() / 1000) + Math.max(30, expiresInSec);
  return cloudinary.url(publicId, {
    type: "authenticated",
    resource_type: resolvedType,
    sign_url: true,
    secure: true,
    expires_at: expiresAt,
  });
}

async function deleteFromCloudinaryBestEffort(publicId, options = {}) {
  if (!publicId || !configureCloudinary()) return;
  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: options.resourceType || "image",
      ...(options.type ? { type: options.type } : {}),
    });
  } catch (err) {
    logger.warn({ err: err?.message, publicId }, "Best-effort Cloudinary asset deletion failed");
  }
}

module.exports = {
  cloudinary,
  isCloudinaryConfigured,
  verifyImageMagicBytes,
  verifyDocumentMagicBytes,
  uploadBufferToCloudinary,
  uploadPrivateDocumentToCloudinary,
  getSignedPrivateDocUrl,
  deleteFromCloudinaryBestEffort,
};
