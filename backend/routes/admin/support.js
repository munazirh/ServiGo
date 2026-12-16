const { crypto, hashPassword, z, Customer, Booking, Service, AppError, asyncHandler, validate, objectIdSchema, indianPhoneSchema, notifyUser, notifyRoles, sendSms, normalizePhone, toLegacy10Digit, isValidIndianPhone, escapeRegex, recordAudit, clearDashboardCache, router, staffOnly } = require("./shared");
const { ensureBookingBaseCharge, recomputeBookingTotals } = require("../../services/bookingLedgerService");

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
    const roleFilter = { role: { $in: ["customer", "user"] } };
    const filter = query.includes("@")
      ? { ...roleFilter, email: { $regex: escapeRegex(normalized), $options: "i" } }
      : {
          ...roleFilter,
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

    await ensureBookingBaseCharge(booking);
    await recomputeBookingTotals(booking._id);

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
