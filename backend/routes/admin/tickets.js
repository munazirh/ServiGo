const { z, Ticket, asyncHandler, validate, paginationQuerySchema, escapeRegex, router, staffOnly } = require("./shared");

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
