const { z, Product, AppError, asyncHandler, validate, paginationQuerySchema, escapeRegex, recordAudit, clearDashboardCache, router, adminOnly, idParamSchema } = require("./shared");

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
