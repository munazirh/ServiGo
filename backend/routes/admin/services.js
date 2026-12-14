const { z, Service, AppError, asyncHandler, deleteFromCloudinaryBestEffort, validate, paginationQuerySchema, escapeRegex, recordAudit, clearDashboardCache, router, staffOnly, adminOnly, hasPaginationParams, idParamSchema } = require("./shared");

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
