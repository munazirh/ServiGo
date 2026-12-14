const express = require("express");
const crypto = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs");
const { hashPassword } = require("../../utils/passwordHash");
const multer = require("multer");
const { z } = require("zod");

const Customer = require("../../models/Customer");
const Booking = require("../../models/Booking");
const Service = require("../../models/Service");
const Product = require("../../models/Product");
const Ticket = require("../../models/Ticket");
const AuditLog = require("../../models/AuditLog");

const auth = require("../../middleware/auth");
const requireRole = require("../../middleware/requireRole");
const { AppError, asyncHandler, uploadLimiter } = require("../../middleware/resilience");
const {
  isCloudinaryConfigured,
  verifyImageMagicBytes,
  verifyDocumentMagicBytes,
  uploadBufferToCloudinary,
  uploadPrivateDocumentToCloudinary,
  getSignedPrivateDocUrl,
  deleteFromCloudinaryBestEffort,
} = require("../../services/cloudinaryService");
const {
  validate,
  objectIdSchema,
  indianPhoneSchema,
  paginationQuerySchema,
} = require("../../middleware/validate");
const {
  createPortalNotification,
  notifyUser,
  notifyRoles,
  safeEmit,
  forceLogoutUser,
  sendSms,
  sendTechnicianAssigned,
  sendBookingCompleted,
  sendBookingCancelled,
} = require("../../services/notify");
const {
  normalizePhone,
  toLegacy10Digit,
  isValidIndianPhone,
  sanitizeUser,
  sanitizeProviderForList,
  maskAadhaar,
  escapeRegex,
  csvCell,
  resolveIstRange,
} = require("../../utils/sanitize");
const { isValidBookingTransition, getTransitionError } = require("../../utils/bookingTransitions");
const { recordAudit } = require("../../utils/audit");
const { clearDashboardCache } = require("../../services/adminDashboardService");
const { validateStrongPassword } = require("../../services/otpService");

const router = express.Router();
const staffOnly = requireRole("admin", "support");
const adminOnly = requireRole("admin");

// ------------------ Upload Hardening ------------------
const uploadsDir = path.join(__dirname, "..", "..", "uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
const privateDocsDir = path.join(__dirname, "..", "..", "private_uploads");
if (!fs.existsSync(privateDocsDir)) {
  fs.mkdirSync(privateDocsDir, { recursive: true });
}

function signPrivateFileToken({ providerId, docType, exp }) {
  const secret = process.env.OTP_SECRET || process.env.JWT_SECRET || "local_dev_doc_secret";
  return crypto
    .createHmac("sha256", secret)
    .update(`${providerId}|${docType}|${exp}`)
    .digest("hex");
}

const MIME_TO_EXT = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};
const ALLOWED_EXTS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".pdf"]);

const legacyImageMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 10 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = String(file.mimetype || "").toLowerCase();
    if (ALLOWED_EXTS.has(ext) && Boolean(MIME_TO_EXT[mime])) {
      return cb(null, true);
    }
    cb(new Error("Only image files are allowed (jpeg, jpg, png, gif, webp)"));
  },
});

function hasPaginationParams(query) {
  return (
    query.page !== undefined ||
    query.limit !== undefined ||
    query.paginated === "true" ||
    query.paginated === "1"
  );
}

const idParamSchema = z.object({ id: objectIdSchema });

const imageUploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 5 },
  fileFilter: (_req, file, cb) => {
    const allowedExts = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif"]);
    const allowedMimes = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/avif"]);
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = String(file.mimetype || "").toLowerCase();
    if (allowedExts.has(ext) && allowedMimes.has(mime)) {
      return cb(null, true);
    }
    cb(new Error("Only image or PDF files are allowed (jpeg, png, webp, avif)"));
  },
});


module.exports = { express, crypto, path, fs, hashPassword, multer, z, Customer, Booking, Service, Product, Ticket, AuditLog, auth, requireRole, AppError, asyncHandler, uploadLimiter, isCloudinaryConfigured, verifyImageMagicBytes, verifyDocumentMagicBytes, uploadBufferToCloudinary, uploadPrivateDocumentToCloudinary, getSignedPrivateDocUrl, deleteFromCloudinaryBestEffort, validate, objectIdSchema, indianPhoneSchema, paginationQuerySchema, createPortalNotification, notifyUser, notifyRoles, safeEmit, forceLogoutUser, sendSms, sendTechnicianAssigned, sendBookingCompleted, sendBookingCancelled, normalizePhone, toLegacy10Digit, isValidIndianPhone, sanitizeUser, sanitizeProviderForList, maskAadhaar, escapeRegex, csvCell, resolveIstRange, isValidBookingTransition, getTransitionError, recordAudit, clearDashboardCache, validateStrongPassword, router, staffOnly, adminOnly, uploadsDir, privateDocsDir, signPrivateFileToken, MIME_TO_EXT, ALLOWED_EXTS, legacyImageMemory, hasPaginationParams, idParamSchema, imageUploadMemory };
