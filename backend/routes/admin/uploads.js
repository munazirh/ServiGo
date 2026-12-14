const { crypto, path, fs, multer, z, Customer, auth, AppError, asyncHandler, uploadLimiter, isCloudinaryConfigured, verifyImageMagicBytes, verifyDocumentMagicBytes, uploadBufferToCloudinary, uploadPrivateDocumentToCloudinary, validate, recordAudit, router, staffOnly, adminOnly, uploadsDir, privateDocsDir, signPrivateFileToken, MIME_TO_EXT, ALLOWED_EXTS, legacyImageMemory, idParamSchema, imageUploadMemory } = require("./shared");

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
