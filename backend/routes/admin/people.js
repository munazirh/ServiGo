const { hashPassword, z, Customer, Booking, Ticket, AppError, asyncHandler, validate, indianPhoneSchema, paginationQuerySchema, notifyUser, notifyRoles, forceLogoutUser, normalizePhone, isValidIndianPhone, sanitizeUser, escapeRegex, recordAudit, clearDashboardCache, validateStrongPassword, router, staffOnly, adminOnly, hasPaginationParams, idParamSchema } = require("./shared");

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
