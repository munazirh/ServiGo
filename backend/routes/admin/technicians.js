const { hashPassword, z, Customer, Booking, AppError, asyncHandler, getSignedPrivateDocUrl, validate, indianPhoneSchema, paginationQuerySchema, notifyUser, notifyRoles, forceLogoutUser, normalizePhone, isValidIndianPhone, sanitizeUser, sanitizeProviderForList, maskAadhaar, escapeRegex, recordAudit, clearDashboardCache, validateStrongPassword, router, staffOnly, adminOnly, signPrivateFileToken, hasPaginationParams, idParamSchema } = require("./shared");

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
