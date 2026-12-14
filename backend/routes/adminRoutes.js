const express = require("express");
const crypto = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs");
const { hashPassword } = require("../utils/passwordHash");
const multer = require("multer");
const { z } = require("zod");

const Customer = require("../models/Customer");
const Booking = require("../models/Booking");
const Service = require("../models/Service");
const Product = require("../models/Product");
const Ticket = require("../models/Ticket");
const AuditLog = require("../models/AuditLog");

const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { AppError, asyncHandler, uploadLimiter } = require("../middleware/resilience");
const {
  isCloudinaryConfigured,
  verifyImageMagicBytes,
  verifyDocumentMagicBytes,
  uploadBufferToCloudinary,
  uploadPrivateDocumentToCloudinary,
  getSignedPrivateDocUrl,
  deleteFromCloudinaryBestEffort,
} = require("../services/cloudinaryService");
const {
  validate,
  objectIdSchema,
  indianPhoneSchema,
  paginationQuerySchema,
} = require("../middleware/validate");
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
} = require("../services/notify");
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
} = require("../utils/sanitize");
const { isValidBookingTransition, getTransitionError } = require("../utils/bookingTransitions");
const { recordAudit } = require("../utils/audit");
const { clearDashboardCache } = require("../services/adminDashboardService");
const { validateStrongPassword } = require("../services/otpService");

const router = express.Router();
const staffOnly = requireRole("admin", "support");
const adminOnly = requireRole("admin");

// ------------------ Upload Hardening ------------------
const uploadsDir = path.join(__dirname, "..", "uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
const privateDocsDir = path.join(__dirname, "..", "private_uploads");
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

// Admin image upload with Cloudinary (falls back to local /uploads when keys are unset)
router.post(
  "/uploads/image",
  auth,
  adminOnly,
  uploadLimiter,
  imageUploadMemory.single("image"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new AppError(400, "NO_FILE", "No image file uploaded.");
    }
    if (!verifyImageMagicBytes(req.file.buffer, req.file.mimetype)) {
      throw new AppError(400, "INVALID_IMAGE_CONTENT", "Uploaded file content does not match allowed image format.");
    }

    const kindRaw = String(req.query.kind || req.body?.kind || "services").toLowerCase();
    const kind = ["services", "products", "avatars"].includes(kindRaw) ? kindRaw : "services";

    let result;
    if (isCloudinaryConfigured()) {
      result = await uploadBufferToCloudinary({ buffer: req.file.buffer, kind });
    } else if (process.env.NODE_ENV === "production") {
      throw new AppError(
        503,
        "IMAGE_STORAGE_NOT_CONFIGURED",
        "Cloudinary image storage is required in production."
      );
    } else {
      const extMap = {
        "image/jpeg": ".jpg",
        "image/jpg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/avif": ".avif",
      };
      const ext = extMap[String(req.file.mimetype).toLowerCase()] || ".jpg";
      const randomName = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${ext}`;
      await fs.promises.writeFile(path.join(uploadsDir, randomName), req.file.buffer);
      const host = req.get("host") || "";
      const isLocalHost = host.includes("localhost") || host.includes("127.0.0.1");
      const proto = isLocalHost ? req.protocol : "https";
      const url = `${proto}://${host}/uploads/${randomName}`;
      result = {
        url,
        secureUrl: url,
        publicId: "",
        bytes: req.file.size,
        storage: "local",
      };
    }

    await recordAudit({
      req,
      action: "upload.image",
      entity: "upload",
      entityId: result.publicId || path.basename(result.url),
      meta: { kind, storage: result.storage, publicId: result.publicId || undefined },
    });

    res.json(result);
  })
);

const privateDocMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 5 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = String(file.mimetype || "").toLowerCase();
    if (ALLOWED_EXTS.has(ext) && Boolean(MIME_TO_EXT[mime])) {
      return cb(null, true);
    }
    cb(new Error("Only image or PDF files are allowed (jpeg, jpg, png, gif, webp, pdf)"));
  },
});

// Private technician verification document upload (authenticated Cloudinary or private_uploads; NEVER public /uploads)
router.post(
  "/uploads/document",
  auth,
  adminOnly,
  uploadLimiter,
  privateDocMemory.single("document"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new AppError(400, "NO_FILE", "No verification document uploaded.");
    }
    if (!verifyDocumentMagicBytes(req.file.buffer, req.file.mimetype)) {
      throw new AppError(400, "INVALID_FILE_CONTENT", "Document file signature does not match declared type.");
    }
    const docTypeRaw = String(req.query.docType || req.body?.docType || "id_proof").toLowerCase();
    const docType = docTypeRaw === "certificate" ? "certificate" : "id_proof";

    let result;
    if (isCloudinaryConfigured()) {
      result = await uploadPrivateDocumentToCloudinary({
        buffer: req.file.buffer,
        mime: req.file.mimetype,
        docType,
      });
    } else if (process.env.NODE_ENV === "production") {
      throw new AppError(
        503,
        "IMAGE_STORAGE_NOT_CONFIGURED",
        "Private Cloudinary document storage is required in production."
      );
    } else {
      const ext = MIME_TO_EXT[String(req.file.mimetype).toLowerCase()] || ".bin";
      const randomName = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${ext}`;
      await fs.promises.writeFile(path.join(privateDocsDir, randomName), req.file.buffer);
      result = {
        publicId: `private:${randomName}`,
        resourceType: ext === ".pdf" ? "raw" : "image",
        bytes: req.file.size,
        storage: "private_local",
      };
    }

    await recordAudit({
      req,
      action: "upload.private_document",
      entity: "upload",
      entityId: result.publicId,
      meta: { docType, storage: result.storage },
    });

    res.json({
      publicId: result.publicId,
      hasDocument: true,
      storage: result.storage,
    });
  })
);

// Short-lived signed URL target for local/legacy private verification files (never public static /uploads)
router.get(
  "/providers/:id/document-file",
  validate({
    params: idParamSchema,
    query: z.object({
      doc: z.enum(["idProof", "certificate"]),
      exp: z.coerce.number().int(),
      sig: z.string().min(32).max(128),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { doc, exp, sig } = req.validatedQuery;
    if (Math.floor(Date.now() / 1000) > exp) {
      throw new AppError(403, "SIGNED_URL_EXPIRED", "Signed document link has expired. Request a new one.");
    }
    const expectedSig = signPrivateFileToken({ providerId: req.params.id, docType: doc, exp });
    if (
      sig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expectedSig, "hex"))
    ) {
      throw new AppError(403, "INVALID_SIGNATURE", "Invalid document signature.");
    }

    const provider = await Customer.findOne({ _id: req.params.id, role: "technician" })
      .select("technicianProfile")
      .lean();
    if (!provider) {
      throw new AppError(404, "PROVIDER_NOT_FOUND", "Technician not found");
    }

    const tp = provider.technicianProfile || {};
    const pubId = doc === "certificate" ? tp.skillCertificatePublicId : tp.idProofPublicId;
    const rawUrl = doc === "certificate" ? tp.skillCertificateUrl : tp.idProofUrl;

    let filePath = "";
    if (pubId && pubId.startsWith("private:")) {
      const safeName = path.basename(pubId.slice("private:".length));
      filePath = path.join(privateDocsDir, safeName);
    } else if (rawUrl && rawUrl.includes("/uploads/")) {
      const safeName = path.basename(String(rawUrl).split("?")[0]);
      filePath = path.join(uploadsDir, safeName);
    }

    if (!filePath || !fs.existsSync(filePath)) {
      throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document file unavailable.");
    }

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    if (filePath.toLowerCase().endsWith(".pdf")) {
      res.setHeader("Content-Disposition", "attachment");
    }
    res.sendFile(filePath);
  })
);

// Legacy image-only endpoint: PDF / KYC documents MUST use POST /api/admin/uploads/document (private storage)
router.post(
  "/upload",
  auth,
  staffOnly,
  uploadLimiter,
  legacyImageMemory.single("image"),
  asyncHandler(async (req, res) => {
    const docHint = String(req.query.docType || req.body?.docType || req.body?.purpose || "").toLowerCase();
    const ext = path.extname(req.file?.originalname || "").toLowerCase();
    const mime = String(req.file?.mimetype || "").toLowerCase();

    if (
      mime === "application/pdf" ||
      ext === ".pdf" ||
      ["idproof", "id_proof", "certificate", "kyc", "document"].includes(docHint)
    ) {
      throw new AppError(
        410,
        "LEGACY_DOC_UPLOAD_DISABLED",
        "Legacy public document upload is disabled. Use POST /api/admin/uploads/document for private storage."
      );
    }

    if (!req.file) {
      throw new AppError(400, "NO_FILE", "No image file uploaded");
    }

    if (!verifyImageMagicBytes(req.file.buffer, mime)) {
      throw new AppError(
        400,
        "INVALID_IMAGE_CONTENT",
        "Uploaded file content does not match allowed image format."
      );
    }

    let imageUrl = "";
    let filename = "";
    let storageMode = "local";

    if (isCloudinaryConfigured()) {
      const uploaded = await uploadBufferToCloudinary({ buffer: req.file.buffer, kind: "services" });
      imageUrl = uploaded.secureUrl || uploaded.url;
      filename = uploaded.publicId;
      storageMode = uploaded.storage;
    } else if (process.env.NODE_ENV === "production") {
      throw new AppError(
        503,
        "IMAGE_STORAGE_NOT_CONFIGURED",
        "Cloudinary image storage is required in production."
      );
    } else {
      const safeExt = MIME_TO_EXT[mime] || ".jpg";
      filename = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${safeExt}`;
      await fs.promises.writeFile(path.join(uploadsDir, filename), req.file.buffer);
      const host = req.get("host") || "";
      const isLocalHost = host.includes("localhost") || host.includes("127.0.0.1");
      const proto = isLocalHost ? req.protocol : "https";
      imageUrl = `${proto}://${host}/uploads/${filename}`;
    }

    await recordAudit({
      req,
      action: "upload.create",
      entity: "upload",
      entityId: filename,
      after: { mimetype: mime, size: req.file.size, storage: storageMode },
    });

    res.json({
      message: "Image uploaded successfully",
      imageUrl,
      filename,
    });
  })
);

// All remaining /api/admin routes require JWT auth (+ role per route)
router.use(auth);

// ------------------ Analytics (Legacy + Admin Only) ------------------
router.get(
  "/analytics",
  adminOnly,
  asyncHandler(async (_req, res) => {
    const [
      totalServices,
      totalBookings,
      totalCustomers,
      totalTechnicians,
      pendingProviders,
      pendingBookings,
      assignedBookings,
      completedBookings,
      blockedUsers,
      revenueSummary,
    ] = await Promise.all([
      Service.countDocuments({ isDeleted: { $ne: true } }),
      Booking.countDocuments(),
      Customer.countDocuments({ role: { $in: ["customer", "user"] } }),
      Customer.countDocuments({ role: "technician" }),
      Customer.countDocuments({ role: "technician", isApproved: false }),
      Booking.countDocuments({ status: "pending" }),
      Booking.countDocuments({ status: "assigned" }),
      Booking.countDocuments({ status: "completed" }),
      Customer.countDocuments({ isBlocked: true }),
      Booking.aggregate([
        { $match: { paymentStatus: "paid", status: { $ne: "cancelled" } } },
        { $group: { _id: null, totalRevenue: { $sum: "$price" } } },
      ]).option({ maxTimeMS: 5000 }),
    ]);

    res.json({
      totalServices,
      totalBookings,
      totalCustomers,
      totalTechnicians,
      pendingProviders,
      pendingBookings,
      assignedBookings,
      completedBookings,
      blockedUsers,
      totalRevenue: revenueSummary[0]?.totalRevenue || 0,
    });
  })
);

// ------------------ Services Catalog ------------------
const serviceCreateSchema = z.object({
  name: z.string().trim().min(2, "Service name is required").max(120),
  description: z.string().trim().min(2, "Description is required").max(1000),
  category: z.string().trim().min(1, "Category is required").max(60),
  price: z.coerce.number().min(0, "Price must be >= 0"),
  etaMinutes: z.coerce.number().int().min(5).max(1440).default(60),
  image: z.string().trim().max(500).optional().default(""),
  imagePublicId: z.string().trim().max(260).optional().default(""),
});

const serviceUpdateSchema = serviceCreateSchema.partial();

router.get(
  "/services",
  staffOnly,
  validate({
    query: paginationQuerySchema.partial().extend({
      category: z.string().trim().max(60).optional(),
      active: z.enum(["true", "false"]).optional(),
      includeDeleted: z.enum(["true", "false"]).optional(),
      paginated: z.enum(["true", "false", "1"]).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const filter = {};
    if (q.includeDeleted !== "true") filter.isDeleted = { $ne: true };
    if (q.category && q.category !== "all") filter.category = q.category.toLowerCase();
    if (q.active === "true") filter.isActive = true;
    if (q.active === "false") filter.isActive = false;
    if (q.search) {
      const rx = new RegExp(escapeRegex(q.search), "i");
      filter.$or = [{ name: rx }, { category: rx }, { description: rx }];
    }

    if (!hasPaginationParams(req.query)) {
      const services = await Service.find(filter)
        .sort({ createdAt: -1, name: 1, _id: 1 })
        .limit(300)
        .lean();
      return res.json(services);
    }

    const page = q.page || 1;
    const limit = q.limit || 20;
    const sortDir = q.order === "asc" ? 1 : -1;
    const sortField = ["name", "price", "category", "createdAt"].includes(q.sort)
      ? q.sort
      : "createdAt";

    const [data, total] = await Promise.all([
      Service.find(filter)
        .sort({ [sortField]: sortDir, name: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Service.countDocuments(filter),
    ]);

    res.json({
      data,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  })
);

router.post(
  "/services",
  adminOnly,
  validate({ body: serviceCreateSchema }),
  asyncHandler(async (req, res) => {
    const service = await Service.create({
      name: req.body.name,
      description: req.body.description,
      category: req.body.category.toLowerCase(),
      price: req.body.price,
      etaMinutes: req.body.etaMinutes,
      image: req.body.image || "",
      imagePublicId: req.body.imagePublicId || "",
      isDeleted: false,
    });

    clearDashboardCache();
    await recordAudit({
      req,
      action: "service.create",
      entity: "service",
      entityId: service._id,
      after: { name: service.name, category: service.category, price: service.price },
    });

    res.status(201).json(service);
  })
);

router.put(
  "/services/:id",
  adminOnly,
  validate({ params: idParamSchema, body: serviceUpdateSchema }),
  asyncHandler(async (req, res) => {
    const existing = await Service.findOne({ _id: req.params.id, isDeleted: { $ne: true } }).lean();
    if (!existing) {
      throw new AppError(404, "SERVICE_NOT_FOUND", "Service not found");
    }

    const updateDoc = {};
    if (req.body.name !== undefined) updateDoc.name = req.body.name;
    if (req.body.description !== undefined) updateDoc.description = req.body.description;
    if (req.body.category !== undefined) updateDoc.category = req.body.category.toLowerCase();
    if (req.body.price !== undefined) updateDoc.price = req.body.price;
    if (req.body.etaMinutes !== undefined) updateDoc.etaMinutes = req.body.etaMinutes;
    if (req.body.image !== undefined) updateDoc.image = req.body.image;
    if (req.body.imagePublicId !== undefined) updateDoc.imagePublicId = req.body.imagePublicId;

    const service = await Service.findByIdAndUpdate(
      req.params.id,
      { $set: updateDoc },
      { new: true, runValidators: true }
    );

    // Best-effort cleanup of replaced Cloudinary asset after DB save succeeds
    if (
      existing.imagePublicId &&
      ((req.body.image !== undefined && req.body.image !== existing.image) ||
        (req.body.imagePublicId !== undefined && req.body.imagePublicId !== existing.imagePublicId))
    ) {
      void deleteFromCloudinaryBestEffort(existing.imagePublicId);
    }

    clearDashboardCache();
    await recordAudit({
      req,
      action: "service.update",
      entity: "service",
      entityId: service._id,
      before: { name: existing.name, price: existing.price },
      after: { name: service.name, price: service.price },
    });

    res.json(service);
  })
);

router.patch(
  "/services/:id/toggle",
  adminOnly,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const existing = await Service.findOne({ _id: req.params.id, isDeleted: { $ne: true } }).lean();
    if (!existing) {
      throw new AppError(404, "SERVICE_NOT_FOUND", "Service not found");
    }

    const service = await Service.findByIdAndUpdate(
      req.params.id,
      { $set: { isActive: !existing.isActive } },
      { new: true }
    );

    clearDashboardCache();
    await recordAudit({
      req,
      action: "service.toggle",
      entity: "service",
      entityId: service._id,
      before: { isActive: existing.isActive },
      after: { isActive: service.isActive },
    });

    res.json(service);
  })
);

router.delete(
  "/services/:id",
  adminOnly,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const service = await Service.findOneAndUpdate(
      { _id: req.params.id, isDeleted: { $ne: true } },
      { $set: { isDeleted: true, isActive: false, deletedAt: new Date() } },
      { new: true }
    );

    if (!service) {
      throw new AppError(404, "SERVICE_NOT_FOUND", "Service not found");
    }

    if (service.imagePublicId) {
      void deleteFromCloudinaryBestEffort(service.imagePublicId);
    }

    clearDashboardCache();
    await recordAudit({
      req,
      action: "service.soft_delete",
      entity: "service",
      entityId: service._id,
      before: { name: service.name },
      after: { isDeleted: true },
    });

    res.json({ message: "Service deleted successfully", service });
  })
);

router.patch(
  "/services/:id/restore",
  adminOnly,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const service = await Service.findOneAndUpdate(
      { _id: req.params.id, isDeleted: true },
      { $set: { isDeleted: false, isActive: true, deletedAt: null } },
      { new: true }
    );
    if (!service) {
      throw new AppError(404, "SERVICE_NOT_FOUND", "Deleted service not found");
    }
    clearDashboardCache();
    await recordAudit({
      req,
      action: "service.restore",
      entity: "service",
      entityId: service._id,
      after: { isDeleted: false, isActive: true },
    });
    res.json({ message: "Service restored", service });
  })
);

// ------------------ Products Management (Admin Only Paginated) ------------------
router.get(
  "/products",
  adminOnly,
  validate({
    query: paginationQuerySchema.extend({
      lowStock: z.enum(["true", "false"]).optional(),
      category: z.string().trim().max(80).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { page, limit, search, lowStock, category, sort, order } = req.validatedQuery;
    const filter = { isDeleted: { $ne: true } };
    if (lowStock === "true") filter.stock = { $lte: 5 };
    if (category && category !== "all") filter.category = category;
    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      filter.$or = [{ name: rx }, { category: rx }, { description: rx }];
    }

    const sortDir = order === "asc" ? 1 : -1;
    const sortField = ["name", "price", "stock", "createdAt"].includes(sort) ? sort : "createdAt";

    const [data, total, lowStockCount] = await Promise.all([
      Product.find(filter)
        .sort({ [sortField]: sortDir })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Product.countDocuments(filter),
      Product.countDocuments({ isDeleted: { $ne: true }, stock: { $lte: 5 } }),
    ]);

    res.json({
      data,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      lowStockCount,
    });
  })
);

router.patch(
  "/products/:id/restore",
  adminOnly,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, isDeleted: true },
      { $set: { isDeleted: false, deletedAt: null } },
      { new: true }
    );
    if (!product) {
      throw new AppError(404, "PRODUCT_NOT_FOUND", "Deleted product not found");
    }
    clearDashboardCache();
    await recordAudit({
      req,
      action: "product.restore",
      entity: "product",
      entityId: product._id,
      after: { isDeleted: false },
    });
    res.json({ message: "Product restored", product });
  })
);

// ------------------ Bookings Control & Bulk Operations ------------------
const bookingsQuerySchema = paginationQuerySchema.partial().extend({
  status: z.enum(["all", "pending", "assigned", "completed", "cancelled"]).optional(),
  technician: z.string().trim().max(40).optional(),
  customer: objectIdSchema.optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  paginated: z.enum(["true", "false", "1"]).optional(),
});

function buildBookingFilter(q) {
  const filter = {};
  if (q.status && q.status !== "all") filter.status = q.status;
  if (q.technician === "unassigned") {
    filter.technician = null;
  } else if (q.technician && q.technician !== "all") {
    if (!require("mongoose").Types.ObjectId.isValid(q.technician)) {
      throw new AppError(400, "INVALID_TECHNICIAN_ID", "Invalid technician filter ID");
    }
    filter.technician = q.technician;
  }
  if (q.customer) filter.user = q.customer;
  if (q.from || q.to) {
    const { currentStart, currentEnd } = resolveIstRange({ from: q.from, to: q.to, days: 30 });
    filter.createdAt = { $gte: currentStart, $lte: currentEnd };
  }
  if (q.search) {
    const rx = new RegExp(escapeRegex(q.search), "i");
    filter.$or = [{ serviceName: rx }, { category: rx }, { location: rx }, { "address.phone": rx }];
  }
  return filter;
}

router.get(
  "/bookings",
  staffOnly,
  validate({ query: bookingsQuerySchema }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const filter = buildBookingFilter(q);

    if (!hasPaginationParams(req.query)) {
      const bookings = await Booking.find(filter)
        .populate("user", "name email phone role isBlocked")
        .populate("service", "name category")
        .populate("technician", "name email technicianProfile.city")
        .sort({ createdAt: -1 })
        .limit(500)
        .lean();
      return res.json(bookings);
    }

    const page = q.page || 1;
    const limit = q.limit || 20;
    const sortDir = q.order === "asc" ? 1 : -1;
    const sortField = ["date", "price", "status", "createdAt"].includes(q.sort)
      ? q.sort
      : "createdAt";

    const [data, total, statusBuckets] = await Promise.all([
      Booking.find(filter)
        .populate("user", "name email phone role isBlocked")
        .populate("service", "name category")
        .populate("technician", "name email technicianProfile.city")
        .sort({ [sortField]: sortDir })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Booking.countDocuments(filter),
      Booking.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]).option({ maxTimeMS: 5000 }),
    ]);

    const counts = { pending: 0, assigned: 0, completed: 0, cancelled: 0 };
    for (const s of statusBuckets) counts[s._id] = s.count;

    res.json({
      data,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      counts,
    });
  })
);

router.get(
  "/bookings/export",
  staffOnly,
  validate({ query: bookingsQuerySchema }),
  asyncHandler(async (req, res) => {
    const filter = buildBookingFilter(req.validatedQuery);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="servigo-bookings-export.csv"');
    res.write("Booking ID,Service,Category,Location,Date,Time,Price,Payment Method,Payment Status,Status\n");

    const cursor = Booking.find(filter)
      .select("_id serviceName category location date time price paymentMethod paymentStatus status")
      .sort({ createdAt: -1 })
      .lean()
      .cursor();

    for await (const b of cursor) {
      const line = [
        b._id,
        b.serviceName,
        b.category,
        b.location,
        b.date,
        b.time || "",
        b.price,
        b.paymentMethod,
        b.paymentStatus,
        b.status,
      ]
        .map(csvCell)
        .join(",");
      res.write(`${line}\n`);
    }
    res.end();
  })
);

router.get(
  "/bookings/:id",
  staffOnly,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const [booking, audits] = await Promise.all([
      Booking.findById(req.params.id)
        .populate("user", "name email phone role isBlocked")
        .populate("service", "name category price etaMinutes isDeleted")
        .populate("technician", "name email phone technicianProfile.city technicianProfile.skills")
        .lean(),
      AuditLog.find({ entity: "booking", entityId: req.params.id })
        .sort({ createdAt: -1 })
        .limit(25)
        .lean(),
    ]);

    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found");
    }

    res.json({ booking, audits });
  })
);

router.patch(
  "/bookings/:id/notes",
  staffOnly,
  validate({
    params: idParamSchema,
    body: z.object({ internalNotes: z.string().trim().max(1000) }),
  }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findByIdAndUpdate(
      req.params.id,
      { $set: { internalNotes: req.body.internalNotes } },
      { new: true }
    ).lean();

    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found");
    }

    await recordAudit({
      req,
      action: "booking.notes",
      entity: "booking",
      entityId: booking._id,
      after: { internalNotesLength: req.body.internalNotes.length },
    });

    res.json({ message: "Internal notes updated", booking });
  })
);

router.patch(
  "/bookings/:id/status",
  staffOnly,
  validate({
    params: idParamSchema,
    body: z.object({
      status: z.enum(["pending", "assigned", "completed", "cancelled"]),
      reason: z.string().trim().max(300).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { status, reason } = req.body;
    const current = await Booking.findById(req.params.id).lean();
    if (!current) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found");
    }

    if (!isValidBookingTransition(current.status, status)) {
      throw new AppError(400, "INVALID_TRANSITION", getTransitionError(current.status, status));
    }

    const updated = await Booking.findOneAndUpdate(
      { _id: current._id, status: current.status },
      { $set: { status } },
      { new: true }
    ).populate("user", "name email phone");

    if (!updated) {
      throw new AppError(409, "CONCURRENT_MODIFICATION", "Booking status changed concurrently.");
    }

    clearDashboardCache();
    await recordAudit({
      req,
      action: "booking.status",
      entity: "booking",
      entityId: updated._id,
      before: { status: current.status },
      after: { status },
      meta: reason ? { reason } : {},
    });

    if (updated.user) {
      if (status === "completed" && current.status !== "completed") {
        const frontendBase = (process.env.FRONTEND_URL || "https://servigo.me").replace(/\/+$/, "");
        sendBookingCompleted({
          customerEmail: updated.user.email,
          customerName: updated.user.name,
          customerPhone: updated.user.phone,
          serviceName: updated.serviceName,
          price: updated.price,
          bookingId: updated._id,
          ratingUrl: `${frontendBase}/bookings?rating=${updated._id}`,
        }).catch(() => {});
      } else if (status === "cancelled" && current.status !== "cancelled") {
        sendBookingCancelled({
          customerEmail: updated.user.email,
          customerName: updated.user.name,
          customerPhone: updated.user.phone,
          serviceName: updated.serviceName,
          date: updated.date,
          time: updated.time,
          bookingId: updated._id,
          reason: reason || "Cancelled by admin",
        }).catch(() => {});
      }
    }

    const bId = String(updated._id);
    if (updated.user) {
      void notifyUser({
        recipientId: updated.user._id || updated.user,
        title:
          status === "completed"
            ? "Service Completed"
            : status === "cancelled"
              ? "Booking Cancelled"
              : "Booking Updated",
        message: `Your ${updated.serviceName} booking (${updated.date}) is now ${status}.`,
        type: "booking",
        entity: { kind: "booking", id: bId },
        deepLink: `#/customer/bookings/${bId}`,
        meta: { bookingId: bId },
        socketEvent: "booking:updated",
        socketPayload: { bookingId: bId, status },
      });
    }
    if (updated.technician) {
      void notifyUser({
        recipientId: updated.technician,
        title: status === "cancelled" ? "Assigned Job Cancelled" : "Job Status Updated",
        message: `${updated.serviceName} (${updated.date}) is now ${status}.`,
        type: "job",
        entity: { kind: "booking", id: bId },
        deepLink: "#/technician/jobs",
        meta: { bookingId: bId },
        socketEvent: status === "cancelled" ? "booking:unassigned" : "booking:updated",
        socketPayload: { bookingId: bId, status, serviceName: updated.serviceName },
      });
    }
    void notifyRoles({
      roles: ["admin", "support"],
      excludeUserId: req.user.id,
      domainEvent: "booking:updated",
      domainPayload: { bookingId: bId, status },
    });

    res.json(updated);
  })
);

// Staff payment verification endpoint (UPI / Card / Cash override)
router.patch(
  "/bookings/:id/payment",
  staffOnly,
  validate({
    params: idParamSchema,
    body: z.object({
      paymentStatus: z.enum(["pending", "paid", "failed"]),
      paymentMethod: z.enum(["upi", "card", "cash"]).optional(),
      paymentNote: z.string().trim().max(300).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const current = await Booking.findById(req.params.id).lean();
    if (!current) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found");
    }

    const { paymentStatus, paymentMethod, paymentNote } = req.body;
    const now = new Date();
    const updateSet = {
      paymentStatus,
      ...(paymentMethod ? { paymentMethod } : {}),
      ...(paymentNote !== undefined ? { paymentNote } : {}),
    };

    if (paymentStatus === "paid") {
      updateSet.paymentVerifiedBy = req.user.id;
      updateSet.paymentVerifiedAt = now;
      updateSet.paymentVerificationMethod = "staff_verified";
    } else {
      updateSet.paymentVerifiedBy = null;
      updateSet.paymentVerifiedAt = null;
      updateSet.paymentVerificationMethod = "none";
    }

    const updated = await Booking.findByIdAndUpdate(
      req.params.id,
      { $set: updateSet },
      { returnDocument: "after" }
    )
      .populate("user", "name email phone")
      .populate("paymentVerifiedBy", "name role");

    clearDashboardCache();
    await recordAudit({
      req,
      action: "booking.payment_verify",
      entity: "booking",
      entityId: updated._id,
      before: {
        paymentStatus: current.paymentStatus,
        paymentVerifiedAt: current.paymentVerifiedAt || null,
      },
      after: {
        paymentStatus: updated.paymentStatus,
        paymentVerificationMethod: updated.paymentVerificationMethod,
      },
      meta: paymentNote ? { paymentNote } : {},
    });

    const bId = String(updated._id);
    if (updated.user) {
      void notifyUser({
        recipientId: updated.user._id || updated.user,
        title: paymentStatus === "paid" ? "Payment Verified" : "Payment Status Updated",
        message:
          paymentStatus === "paid"
            ? `Payment of ₹${updated.price} for ${updated.serviceName} has been verified.`
            : `Payment status for ${updated.serviceName} is now ${paymentStatus}.`,
        type: "booking",
        entity: { kind: "booking", id: bId },
        deepLink: `#/customer/bookings/${bId}`,
        meta: { bookingId: bId, paymentStatus },
        socketEvent: "booking:updated",
        socketPayload: {
          bookingId: bId,
          paymentStatus: updated.paymentStatus,
          paymentVerifiedAt: updated.paymentVerifiedAt,
        },
      });
    }
    void notifyRoles({
      roles: ["admin", "support"],
      excludeUserId: req.user.id,
      domainEvent: "booking:updated",
      domainPayload: { bookingId: bId, paymentStatus: updated.paymentStatus },
    });

    res.json({ message: "Payment verification updated.", booking: updated });
  })
);

router.patch(
  "/bookings/:id/assign",
  staffOnly,
  validate({
    params: idParamSchema,
    body: z.object({ technicianId: objectIdSchema }),
  }),
  asyncHandler(async (req, res) => {
    const { technicianId } = req.body;

    const technician = await Customer.findOne({
      _id: technicianId,
      role: "technician",
      isApproved: true,
      isBlocked: false,
    })
      .select("_id name phone email")
      .lean();

    if (!technician) {
      throw new AppError(404, "TECHNICIAN_NOT_FOUND", "Approved technician not found");
    }

    const current = await Booking.findById(req.params.id).select("status technician").lean();
    if (!current) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found");
    }

    if (current.status === "completed" || current.status === "cancelled") {
      throw new AppError(
        409,
        "INVALID_ASSIGN_STATE",
        `Cannot assign technician to a ${current.status} booking.`
      );
    }

    // Atomic optimistic precondition prevents race double-assignments
    const precondition =
      current.status === "pending"
        ? { _id: current._id, status: "pending" }
        : { _id: current._id, status: "assigned", technician: current.technician };

    const booking = await Booking.findOneAndUpdate(
      precondition,
      {
        $set: {
          technician: technician._id,
          status: "assigned",
          technicianAction: "none",
        },
      },
      { new: true }
    ).populate("user", "name email phone");

    if (!booking) {
      throw new AppError(
        409,
        "CONCURRENT_ASSIGNMENT",
        "Booking was already assigned or modified concurrently."
      );
    }

    clearDashboardCache();
    await recordAudit({
      req,
      action: "booking.assign",
      entity: "booking",
      entityId: booking._id,
      before: { status: current.status, technician: current.technician ? String(current.technician) : null },
      after: { status: "assigned", technician: String(technician._id) },
    });

    const bId = String(booking._id);
    const prevTechId = current.technician ? String(current.technician) : null;
    const isReassign = Boolean(prevTechId && prevTechId !== String(technician._id));

    if (isReassign) {
      void notifyUser({
        recipientId: prevTechId,
        title: "Job Reassigned",
        message: `${booking.serviceName} (${booking.date}) was reassigned to another specialist.`,
        type: "job",
        entity: { kind: "booking", id: bId },
        deepLink: "#/technician/jobs",
        meta: { bookingId: bId },
        socketEvent: "booking:unassigned",
        socketPayload: { bookingId: bId, serviceName: booking.serviceName },
      });
    }

    await Promise.all([
      booking.user
        ? notifyUser({
            recipientId: booking.user._id,
            title: isReassign ? "Technician Updated" : "Technician Assigned",
            message: `${technician.name} has been assigned to your ${booking.serviceName} booking.`,
            type: "booking",
            entity: { kind: "booking", id: bId },
            deepLink: `#/customer/bookings/${bId}`,
            meta: { bookingId: bId, technicianId: String(technician._id) },
            socketEvent: "booking:updated",
            socketPayload: {
              bookingId: bId,
              status: "assigned",
              technician: { _id: technician._id, name: technician.name, phone: technician.phone },
            },
          })
        : Promise.resolve(),
      notifyUser({
        recipientId: technician._id,
        title: "New Job Assigned",
        message: `You have a new ${booking.serviceName} job assigned (${booking.date} · ${booking.time}). Please accept or reject.`,
        type: "job",
        entity: { kind: "booking", id: bId },
        deepLink: "#/technician/jobs",
        meta: { bookingId: bId, customerId: booking.user ? String(booking.user._id) : "" },
        socketEvent: "booking:assigned",
        socketPayload: { booking },
      }),
    ]).catch(() => {});

    void notifyRoles({
      roles: ["admin", "support"],
      excludeUserId: req.user.id,
      domainEvent: "booking:updated",
      domainPayload: { bookingId: bId, status: "assigned", technicianId: String(technician._id) },
    });

    if (booking.user) {
      if (technician.phone) {
        sendTechnicianAssigned({
          customerEmail: booking.user.email,
          customerName: booking.user.name,
          customerPhone: booking.user.phone,
          serviceName: booking.serviceName,
          technicianName: technician.name,
          technicianPhone: technician.phone,
          date: booking.date,
          time: booking.time,
          location: booking.location,
          bookingId: booking._id,
        }).catch(() => {});
      }
    }

    if (technician.phone) {
      sendSms({
        phone: technician.phone,
        text: `New job assigned: ${booking.serviceName}. Location: ${booking.location}. Date: ${booking.date} at ${booking.time}.`,
      }).catch(() => {});
    }

    res.json({ message: "Technician assigned successfully", booking });
  })
);

router.post(
  "/bookings/bulk",
  staffOnly,
  validate({
    body: z.object({
      ids: z.array(objectIdSchema).min(1).max(50),
      action: z.enum(["assign", "status"]),
      technicianId: objectIdSchema.optional(),
      status: z.enum(["pending", "assigned", "completed", "cancelled"]).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { ids, action, technicianId, status } = req.body;
    if (action === "assign" && !technicianId) {
      throw new AppError(400, "TECHNICIAN_REQUIRED", "technicianId is required for bulk assign");
    }
    if (action === "status" && !status) {
      throw new AppError(400, "STATUS_REQUIRED", "status is required for bulk status update");
    }

    let tech = null;
    if (action === "assign") {
      tech = await Customer.findOne({
        _id: technicianId,
        role: "technician",
        isApproved: true,
        isBlocked: false,
      })
        .select("_id name")
        .lean();
      if (!tech) {
        throw new AppError(404, "TECHNICIAN_NOT_FOUND", "Approved technician not found");
      }
    }

    const results = [];
    for (const id of ids) {
      const current = await Booking.findById(id).select("status technician").lean();
      if (!current) {
        results.push({ id, ok: false, code: "NOT_FOUND", message: "Booking not found" });
        continue;
      }

      if (action === "status") {
        if (!isValidBookingTransition(current.status, status)) {
          results.push({
            id,
            ok: false,
            code: "INVALID_TRANSITION",
            message: getTransitionError(current.status, status),
          });
          continue;
        }
        const updated = await Booking.findOneAndUpdate(
          { _id: id, status: current.status },
          { $set: { status } },
          { new: true }
        );
        if (!updated) {
          results.push({ id, ok: false, code: "CONFLICT", message: "Concurrent modification" });
          continue;
        }
        results.push({ id, ok: true });
        if (updated.user) {
          void notifyUser({
            recipientId: updated.user,
            title: "Booking Updated",
            message: `Your ${updated.serviceName} booking status is now ${status}.`,
            type: "booking",
            entity: { kind: "booking", id: String(updated._id) },
            deepLink: `#/customer/bookings/${updated._id}`,
            meta: { bookingId: String(updated._id) },
            socketEvent: "booking:updated",
            socketPayload: { bookingId: String(updated._id), status },
          });
        }
        if (updated.technician) {
          void notifyUser({
            recipientId: updated.technician,
            title: status === "cancelled" ? "Assigned Job Cancelled" : "Job Status Updated",
            message: `${updated.serviceName} (${updated.date}) updated to ${status}.`,
            type: "job",
            entity: { kind: "booking", id: String(updated._id) },
            deepLink: "#/technician/jobs",
            meta: { bookingId: String(updated._id) },
            socketEvent: status === "cancelled" ? "booking:unassigned" : "booking:updated",
            socketPayload: { bookingId: String(updated._id), status },
          });
        }
      } else {
        if (current.status === "completed" || current.status === "cancelled") {
          results.push({
            id,
            ok: false,
            code: "INVALID_STATE",
            message: `Booking is ${current.status}`,
          });
          continue;
        }
        const updated = await Booking.findOneAndUpdate(
          { _id: id, status: current.status },
          { $set: { technician: tech._id, status: "assigned", technicianAction: "none" } },
          { new: true }
        );
        if (!updated) {
          results.push({ id, ok: false, code: "CONFLICT", message: "Concurrent modification" });
          continue;
        }
        results.push({ id, ok: true });
        if (current.technician && String(current.technician) !== String(tech._id)) {
          safeEmit(`user:${String(current.technician)}`, "booking:unassigned", {
            bookingId: String(updated._id),
            serviceName: updated.serviceName,
          });
        }
        void notifyUser({
          recipientId: tech._id,
          title: "New Job Assigned",
          message: `You were assigned ${updated.serviceName} (${updated.date} · ${updated.time}).`,
          type: "job",
          entity: { kind: "booking", id: String(updated._id) },
          deepLink: "#/technician/jobs",
          meta: { bookingId: String(updated._id) },
          socketEvent: "booking:assigned",
          socketPayload: { booking: updated },
        });
        if (updated.user) {
          void notifyUser({
            recipientId: updated.user,
            title: "Technician Assigned",
            message: `${tech.name} has been assigned to your ${updated.serviceName} booking.`,
            type: "booking",
            entity: { kind: "booking", id: String(updated._id) },
            deepLink: `#/customer/bookings/${updated._id}`,
            meta: { bookingId: String(updated._id) },
            socketEvent: "booking:updated",
            socketPayload: { bookingId: String(updated._id), status: "assigned" },
          });
        }
      }
    }

    if (results.some((r) => r.ok)) {
      void notifyRoles({
        roles: ["admin", "support"],
        excludeUserId: req.user.id,
        domainEvent: "booking:updated",
        domainPayload: { bulkAction: action },
      });
    }

    const succeeded = results.filter((r) => r.ok).length;
    clearDashboardCache();
    await recordAudit({
      req,
      action: `booking.bulk_${action}`,
      entity: "booking",
      entityId: "batch",
      after: { count: ids.length, succeeded, failed: ids.length - succeeded },
    });

    res.json({
      processed: ids.length,
      succeeded,
      failed: ids.length - succeeded,
      results,
    });
  })
);

// ------------------ Technicians (Providers) ------------------
router.get(
  "/providers",
  staffOnly,
  validate({
    query: paginationQuerySchema.partial().extend({
      approved: z.enum(["true", "false"]).optional(),
      status: z.enum(["all", "approved", "pending", "suspended"]).optional(),
      paginated: z.enum(["true", "false", "1"]).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const filter = { role: "technician" };
    if (q.approved === "true") filter.isApproved = true;
    if (q.approved === "false") filter.isApproved = false;
    if (q.status === "approved") {
      filter.isApproved = true;
      filter.isBlocked = false;
    } else if (q.status === "pending") {
      filter.isApproved = false;
    } else if (q.status === "suspended") {
      filter.isBlocked = true;
    }
    if (q.search) {
      const rx = new RegExp(escapeRegex(q.search), "i");
      filter.$or = [{ name: rx }, { email: rx }, { phone: rx }, { "technicianProfile.city": rx }];
    }

    if (!hasPaginationParams(req.query)) {
      const providers = await Customer.find(filter)
        .select("-password")
        .sort({ createdAt: -1 })
        .limit(300)
        .lean();
      return res.json(providers.map(sanitizeProviderForList));
    }

    const page = q.page || 1;
    const limit = q.limit || 20;

    const [data, total, approvedCnt, pendingCnt, suspendedCnt] = await Promise.all([
      Customer.find(filter)
        .select("-password")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Customer.countDocuments(filter),
      Customer.countDocuments({ role: "technician", isApproved: true, isBlocked: false }),
      Customer.countDocuments({ role: "technician", isApproved: false }),
      Customer.countDocuments({ role: "technician", isBlocked: true }),
    ]);

    res.json({
      data: data.map(sanitizeProviderForList),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      counts: {
        all: approvedCnt + pendingCnt + suspendedCnt,
        approved: approvedCnt,
        pending: pendingCnt,
        suspended: suspendedCnt,
      },
    });
  })
);

// Generate short-lived signed URL for private technician verification documents (Admin only)
router.get(
  "/providers/:id/document-url",
  adminOnly,
  validate({
    params: idParamSchema,
    query: z.object({
      doc: z.enum(["idProof", "certificate"]),
    }),
  }),
  asyncHandler(async (req, res) => {
    const provider = await Customer.findOne({ _id: req.params.id, role: "technician" })
      .select("technicianProfile")
      .lean();
    if (!provider) {
      throw new AppError(404, "PROVIDER_NOT_FOUND", "Technician not found");
    }

    const { doc } = req.validatedQuery;
    const tp = provider.technicianProfile || {};
    const pubId = doc === "certificate" ? tp.skillCertificatePublicId : tp.idProofPublicId;
    const legacyUrl = doc === "certificate" ? tp.skillCertificateUrl : tp.idProofUrl;

    let signedUrl = "";
    const expiresInSeconds = 120;

    if (pubId && !pubId.startsWith("private:")) {
      signedUrl = getSignedPrivateDocUrl({ publicId: pubId, expiresInSec: expiresInSeconds });
    } else if ((pubId && pubId.startsWith("private:")) || (legacyUrl && legacyUrl.includes("/uploads/"))) {
      const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
      const sig = signPrivateFileToken({ providerId: String(provider._id), docType: doc, exp });
      const host = req.get("host") || "";
      const isLocalHost = host.includes("localhost") || host.includes("127.0.0.1");
      const proto = isLocalHost ? req.protocol : "https";
      const base = host ? `${proto}://${host}` : "";
      signedUrl = `${base}/api/admin/providers/${provider._id}/document-file?doc=${doc}&exp=${exp}&sig=${sig}`;
    } else if (legacyUrl && /^https?:\/\//i.test(legacyUrl)) {
      signedUrl = legacyUrl;
    }

    if (!signedUrl) {
      throw new AppError(404, "DOCUMENT_NOT_FOUND", "No uploaded document found for this field.");
    }

    await recordAudit({
      req,
      action: "provider.view_document",
      entity: "provider",
      entityId: provider._id,
      meta: { doc },
    });

    res.json({ url: signedUrl, expiresInSeconds });
  })
);

router.get(
  "/providers/:id",
  adminOnly,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const provider = await Customer.findOne({ _id: req.params.id, role: "technician" })
      .select("-password")
      .lean();
    if (!provider) {
      throw new AppError(404, "PROVIDER_NOT_FOUND", "Technician not found");
    }

    const jobs = await Booking.find({ technician: provider._id })
      .select("serviceName status price rating date createdAt")
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    const completed = jobs.filter((j) => j.status === "completed");
    const rated = completed.filter((j) => typeof j.rating === "number" && j.rating > 0);
    const earnings = completed.reduce((s, j) => s + (j.price || 0), 0);

    res.json({
      provider: sanitizeProviderForList(provider),
      stats: {
        totalJobs: jobs.length,
        completedJobs: completed.length,
        activeJobs: jobs.filter((j) => j.status === "assigned").length,
        earnings,
        avgRating: rated.length
          ? Number((rated.reduce((s, j) => s + j.rating, 0) / rated.length).toFixed(1))
          : null,
      },
      recentJobs: jobs.slice(0, 15),
    });
  })
);

const createProviderSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(80),
  email: z.string().trim().email("Valid email is required").max(120),
  phone: indianPhoneSchema,
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  skills: z.array(z.string().trim().min(1).max(60)).max(20).optional().default([]),
  city: z.string().trim().max(80).optional().default(""),
  experienceYears: z.coerce.number().min(0).max(70).optional().default(0),
  aadhaarNumber: z.string().trim().max(30).optional().default(""),
  panNumber: z.string().trim().max(20).optional().default(""),
  idProofUrl: z.string().trim().max(500).optional().default(""),
  idProofPublicId: z.string().trim().max(260).optional().default(""),
  skillCertificateUrl: z.string().trim().max(500).optional().default(""),
  skillCertificatePublicId: z.string().trim().max(260).optional().default(""),
  documentsVerified: z.boolean(),
  verificationNotes: z.string().trim().max(500).optional().default(""),
});

router.post(
  "/providers",
  adminOnly,
  validate({ body: createProviderSchema }),
  asyncHandler(async (req, res) => {
    const b = req.body;
    const phone = normalizePhone(b.phone);
    if (!isValidIndianPhone(phone)) {
      throw new AppError(400, "INVALID_PHONE", "Phone must be 10 digits or +91 followed by 10 digits.");
    }
    if (!b.aadhaarNumber && !b.idProofUrl && !b.idProofPublicId) {
      throw new AppError(
        400,
        "ID_REQUIRED",
        "Please provide the technician's Government ID number or upload an ID proof document."
      );
    }
    if (b.documentsVerified !== true) {
      throw new AppError(
        400,
        "VERIFICATION_REQUIRED",
        "Please confirm all technician documents have been verified before creating the account."
      );
    }

    const email = b.email.toLowerCase();
    const pwdErr = validateStrongPassword(b.password, { email, phone });
    if (pwdErr) {
      throw new AppError(400, "WEAK_PASSWORD", pwdErr);
    }
    const existing = await Customer.findOne({ $or: [{ email }, { phone }] }).lean();
    if (existing) {
      throw new AppError(409, "USER_EXISTS", "An account with this email or mobile number already exists.");
    }

    const hashedPassword = await hashPassword(b.password, 12);
    const technician = await Customer.create({
      name: b.name,
      email,
      phone,
      password: hashedPassword,
      role: "technician",
      isApproved: true,
      technicianProfile: {
        skills: b.skills,
        city: b.city,
        experienceYears: b.experienceYears,
        aadhaarNumber: maskAadhaar(b.aadhaarNumber),
        panNumber: b.panNumber,
        idProofUrl: b.idProofUrl,
        idProofPublicId: b.idProofPublicId,
        skillCertificateUrl: b.skillCertificateUrl,
        skillCertificatePublicId: b.skillCertificatePublicId,
        documentsVerified: true,
        verificationNotes: b.verificationNotes,
      },
    });

    clearDashboardCache();
    await recordAudit({
      req,
      action: "provider.create",
      entity: "provider",
      entityId: technician._id,
      after: { name: technician.name, city: b.city },
    });

    res.status(201).json({
      message: "Technician documents verified and account created.",
      technician: sanitizeProviderForList(technician),
    });
  })
);

router.patch(
  "/providers/:id/approval",
  adminOnly,
  validate({
    params: idParamSchema,
    body: z.object({ isApproved: z.boolean() }),
  }),
  asyncHandler(async (req, res) => {
    const existing = await Customer.findOne({ _id: req.params.id, role: "technician" })
      .select("-password")
      .lean();
    if (!existing) {
      throw new AppError(404, "PROVIDER_NOT_FOUND", "Provider not found");
    }

    const provider = await Customer.findByIdAndUpdate(
      req.params.id,
      { $set: { isApproved: req.body.isApproved } },
      { new: true }
    ).select("-password");

    clearDashboardCache();
    await recordAudit({
      req,
      action: "provider.approval",
      entity: "provider",
      entityId: provider._id,
      before: { isApproved: existing.isApproved },
      after: { isApproved: provider.isApproved },
    });

    if (provider.isApproved) {
      void notifyUser({
        recipientId: provider._id,
        title: "Account Approved",
        message: "Your technician profile has been approved! You can now receive job assignments.",
        type: "system",
        entity: { kind: "technician", id: String(provider._id) },
        deepLink: "#/technician/jobs",
      });
    } else {
      forceLogoutUser(provider._id, "Your technician verification is paused or under review.");
    }
    void notifyRoles({
      roles: ["admin", "support"],
      excludeUserId: req.user.id,
      domainEvent: "provider:updated",
      domainPayload: { providerId: String(provider._id), isApproved: provider.isApproved },
    });

    res.json({
      message: `Provider ${req.body.isApproved ? "approved" : "rejected"}`,
      provider: sanitizeUser(provider),
    });
  })
);

// ------------------ Customers & Staff ------------------
router.get(
  "/users",
  staffOnly,
  validate({
    query: paginationQuerySchema.partial().extend({
      role: z.enum(["all", "customer", "user", "technician", "support"]).optional(),
      blocked: z.enum(["true", "false"]).optional(),
      paginated: z.enum(["true", "false", "1"]).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const filter = {};
    if (q.role && q.role !== "all") {
      filter.role = q.role === "customer" ? { $in: ["customer", "user"] } : q.role;
    } else {
      filter.role = { $in: ["customer", "user", "technician", "support"] };
    }
    if (q.blocked === "true") filter.isBlocked = true;
    if (q.blocked === "false") filter.isBlocked = false;
    if (q.search) {
      const rx = new RegExp(escapeRegex(q.search), "i");
      filter.$or = [{ name: rx }, { email: rx }, { phone: rx }];
    }

    if (!hasPaginationParams(req.query)) {
      const users = await Customer.find(filter)
        .select("-password")
        .sort({ createdAt: -1 })
        .limit(300)
        .lean();
      return res.json(users);
    }

    const page = q.page || 1;
    const limit = q.limit || 20;
    const [data, total] = await Promise.all([
      Customer.find(filter)
        .select("-password")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Customer.countDocuments(filter),
    ]);

    res.json({
      data,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  })
);

router.get(
  "/users/:id/360",
  staffOnly,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const user = await Customer.findById(req.params.id).select("-password").lean();
    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", "User not found");
    }

    const [bookings, tickets] = await Promise.all([
      Booking.find({ user: user._id })
        .populate("service", "name category price")
        .populate("technician", "name phone")
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      Ticket.find({ createdBy: user._id }).sort({ createdAt: -1 }).limit(30).lean(),
    ]);

    const lifetimeSpend = bookings
      .filter((b) => b.status !== "cancelled")
      .reduce((s, b) => s + (b.price || 0), 0);

    res.json({
      user: sanitizeUser(user),
      stats: {
        totalOrders: bookings.length,
        lifetimeSpend,
        lastBookingDate: bookings[0]?.date || null,
        totalTickets: tickets.length,
      },
      bookings,
      tickets,
    });
  })
);

router.patch(
  "/users/:id/block",
  adminOnly,
  validate({
    params: idParamSchema,
    body: z.object({ isBlocked: z.boolean() }),
  }),
  asyncHandler(async (req, res) => {
    const target = await Customer.findById(req.params.id).select("-password").lean();
    if (!target) {
      throw new AppError(404, "USER_NOT_FOUND", "User not found");
    }
    if (target.role === "admin") {
      throw new AppError(400, "CANNOT_BLOCK_ADMIN", "Cannot block admin account");
    }

    const updated = await Customer.findByIdAndUpdate(
      req.params.id,
      { $set: { isBlocked: req.body.isBlocked } },
      { new: true }
    ).select("-password");

    clearDashboardCache();
    await recordAudit({
      req,
      action: req.body.isBlocked ? "user.block" : "user.unblock",
      entity: "user",
      entityId: updated._id,
      before: { isBlocked: target.isBlocked },
      after: { isBlocked: updated.isBlocked },
    });

    if (updated.isBlocked) {
      forceLogoutUser(updated._id, "Your account has been suspended by an administrator.");
    } else {
      void notifyUser({
        recipientId: updated._id,
        title: "Account Restored",
        message: "Your ServiGo account access has been restored.",
        type: "system",
        entity: { kind: "user", id: String(updated._id) },
      });
    }
    void notifyRoles({
      roles: ["admin"],
      excludeUserId: req.user.id,
      domainEvent: "user:updated",
      domainPayload: { userId: String(updated._id), isBlocked: updated.isBlocked },
    });

    res.json({
      message: `${req.body.isBlocked ? "Blocked" : "Unblocked"} successfully`,
      user: sanitizeUser(updated),
    });
  })
);

const createSupportSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(80),
  phone: indianPhoneSchema,
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  email: z.string().trim().email().max(120).optional().or(z.literal("")),
});

router.post(
  "/staff/support",
  adminOnly,
  validate({ body: createSupportSchema }),
  asyncHandler(async (req, res) => {
    const phone = normalizePhone(req.body.phone);
    if (!isValidIndianPhone(phone)) {
      throw new AppError(400, "INVALID_PHONE", "Phone must be 10 digits or +91 followed by 10 digits");
    }

    const email = req.body.email ? req.body.email.toLowerCase() : "";
    const pwdErr = validateStrongPassword(req.body.password, { email, phone });
    if (pwdErr) {
      throw new AppError(400, "WEAK_PASSWORD", pwdErr);
    }
    const existing = await Customer.findOne({
      $or: [{ phone }, ...(email ? [{ email }] : [])],
    }).lean();
    if (existing) {
      throw new AppError(409, "SUPPORT_EXISTS", "Support account already exists for this phone/email");
    }

    const hashedPassword = await hashPassword(req.body.password, 12);
    const supportUser = await Customer.create({
      name: req.body.name,
      email: email || `${phone.replace("+", "")}@support.servigo.local`,
      phone,
      password: hashedPassword,
      role: "support",
      isApproved: true,
      isBlocked: false,
    });

    await recordAudit({
      req,
      action: "staff.support_create",
      entity: "staff",
      entityId: supportUser._id,
      after: { name: supportUser.name, role: "support" },
    });

    res.status(201).json({
      message: "Support account created",
      user: sanitizeUser({
        _id: supportUser._id,
        name: supportUser.name,
        phone: supportUser.phone,
        email: supportUser.email,
        role: supportUser.role,
      }),
    });
  })
);

// ------------------ Support Desk Customer Search & Caller Booking ------------------
router.get(
  "/support/customers/search",
  staffOnly,
  asyncHandler(async (req, res) => {
    const query = String(req.query.query || "").trim();
    if (!query || query.length > 80) {
      return res.json([]);
    }

    const normalized = query.includes("@") ? query.toLowerCase() : normalizePhone(query);
    const digits = toLegacy10Digit(normalized);
    const filter = query.includes("@")
      ? { email: { $regex: escapeRegex(normalized), $options: "i" } }
      : {
          $or: [
            { phone: normalized },
            { phone: digits },
            ...(digits.length >= 3 ? [{ phone: { $regex: `${escapeRegex(digits)}$` } }] : []),
          ],
        };

    const users = await Customer.find(filter)
      .select("name email phone role isBlocked isApproved")
      .limit(10)
      .sort({ createdAt: -1 })
      .lean();

    res.json(users);
  })
);

router.get(
  "/support/customers/profile",
  staffOnly,
  asyncHandler(async (req, res) => {
    const query = String(req.query.query || "").trim();
    if (!query) {
      throw new AppError(400, "QUERY_REQUIRED", "query is required");
    }

    const normalized = query.includes("@") ? query.toLowerCase() : normalizePhone(query);
    const filter = query.includes("@")
      ? { email: normalized }
      : { $or: [{ phone: normalized }, { phone: toLegacy10Digit(normalized) }] };

    const customer = await Customer.findOne(filter).select("-password").lean();
    if (!customer) {
      throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
    }

    const bookings = await Booking.find({ user: customer._id })
      .populate("service", "name category price")
      .populate("technician", "name phone")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json({ customer, bookings });
  })
);

const callerBookingSchema = z.object({
  customerPhone: indianPhoneSchema,
  customerEmail: z.string().trim().email().max(120).optional().or(z.literal("")),
  customerName: z.string().trim().max(80).optional().default(""),
  serviceId: objectIdSchema,
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  time: z.string().trim().max(20).optional().default(""),
  location: z.string().trim().max(300).optional(),
  address: z.record(z.string(), z.any()).optional(),
  paymentMethod: z.enum(["cash", "upi", "card"]).default("cash"),
});

router.post(
  "/support/bookings/caller",
  staffOnly,
  validate({ body: callerBookingSchema }),
  asyncHandler(async (req, res) => {
    const b = req.body;
    const phone = normalizePhone(b.customerPhone);
    if (!isValidIndianPhone(phone)) {
      throw new AppError(400, "INVALID_PHONE", "Phone must be 10 digits or +91 followed by 10 digits");
    }

    const service = await Service.findOne({
      _id: b.serviceId,
      isDeleted: { $ne: true },
      isActive: true,
    }).lean();
    if (!service) {
      throw new AppError(404, "SERVICE_NOT_AVAILABLE", "Service not available");
    }

    const resolvedTime = String(b.time || "").trim() || "10:00";
    if (!/^(\d{2}:\d{2}|\d{1,2}:\d{2}\s?(AM|PM))$/i.test(resolvedTime)) {
      throw new AppError(400, "INVALID_TIME", "Invalid time format");
    }

    const requestedDateTime = new Date(`${b.date}T${resolvedTime}`);
    if (Number.isNaN(requestedDateTime.getTime())) {
      throw new AppError(400, "INVALID_DATETIME", "Invalid date/time format");
    }
    if (requestedDateTime < new Date()) {
      throw new AppError(400, "PAST_BOOKING", "Past date/time booking is not allowed");
    }

    const locationFromAddress = [
      b.address?.addressLine1,
      b.address?.addressLine2,
      b.address?.landmark,
      b.address?.city,
      b.address?.state,
      b.address?.pincode,
    ]
      .filter(Boolean)
      .join(", ");
    const resolvedLocation = (locationFromAddress || b.location || "").trim();
    if (!resolvedLocation) {
      throw new AppError(400, "LOCATION_REQUIRED", "Location or address is required");
    }

    const email = String(b.customerEmail || "").trim().toLowerCase();
    let customer = await Customer.findOne({
      $or: [
        { phone },
        { phone: toLegacy10Digit(phone) },
        ...(email ? [{ email }] : []),
      ],
    });

    if (!customer) {
      const generatedPassword = await hashPassword(crypto.randomBytes(12).toString("hex"), 12);
      const fallbackEmail = email || `${phone.replace("+", "")}.${Date.now()}@servigo.local`;
      customer = await Customer.create({
        name: b.customerName || `Caller ${phone.slice(-4)}`,
        email: fallbackEmail,
        phone,
        password: generatedPassword,
        role: "customer",
        isApproved: true,
        isBlocked: false,
      });
    }

    if (customer.isBlocked) {
      throw new AppError(403, "CUSTOMER_BLOCKED", "Customer account is blocked");
    }

    const booking = await Booking.create({
      user: customer._id,
      service: service._id,
      serviceName: service.name,
      category: service.category,
      location: resolvedLocation,
      address: b.address || {},
      date: b.date,
      time: resolvedTime,
      price: service.price,
      paymentMethod: b.paymentMethod,
      paymentStatus: "pending",
      paymentVerificationMethod: "none",
      status: "pending",
    });

    clearDashboardCache();
    await recordAudit({
      req,
      action: "booking.caller_create",
      entity: "booking",
      entityId: booking._id,
      after: { serviceName: service.name, price: service.price },
    });

    const populatedBooking = await Booking.findById(booking._id)
      .populate("user", "name email phone")
      .populate("service", "name category price")
      .lean();

    void Promise.all([
      notifyUser({
        recipientId: customer._id,
        title: "Booking Created by Service Desk",
        message: `Your ${service.name} booking was created for ${b.date} at ${resolvedTime}.`,
        type: "booking",
        entity: { kind: "booking", id: String(booking._id) },
        deepLink: `#/customer/bookings/${booking._id}`,
        meta: { bookingId: String(booking._id) },
        socketEvent: "booking:updated",
        socketPayload: { booking: populatedBooking },
      }),
      notifyRoles({
        roles: ["admin", "support"],
        excludeUserId: req.user.id,
        domainEvent: "booking:updated",
        domainPayload: { bookingId: String(booking._id), status: "pending", callerBooking: true },
      }),
    ]);

    sendSms({
      phone: customer.phone,
      text: `ServiGo booking confirmed: ${service.name} on ${b.date} at ${resolvedTime}.`,
    }).catch(() => {});

    res.status(201).json({
      message: "Caller booking created successfully.",
      booking: populatedBooking,
    });
  })
);

// ------------------ Standardized Admin Tickets Alias Routes ------------------
router.get(
  "/tickets",
  staffOnly,
  validate({
    query: paginationQuerySchema.extend({
      status: z.enum(["all", "open", "in_progress", "resolved", "closed"]).optional(),
      priority: z.enum(["all", "low", "medium", "high", "urgent"]).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { page, limit, search, status, priority } = req.validatedQuery;
    const filter = {};
    if (status && status !== "all") filter.status = status;
    if (priority && priority !== "all") filter.priority = priority;
    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      filter.$or = [{ title: rx }, { description: rx }, { category: rx }];
    }

    const [data, total, openCount] = await Promise.all([
      Ticket.find(filter)
        .populate("createdBy", "name email phone")
        .populate("resolvedBy", "name")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Ticket.countDocuments(filter),
      Ticket.countDocuments({ status: { $in: ["open", "in_progress"] } }),
    ]);

    res.json({
      data,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      openCount,
    });
  })
);

module.exports = router;
