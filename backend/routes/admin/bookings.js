const { z, Customer, Booking, AuditLog, AppError, asyncHandler, validate, objectIdSchema, paginationQuerySchema, notifyUser, notifyRoles, safeEmit, sendSms, sendTechnicianAssigned, sendBookingCompleted, sendBookingCancelled, escapeRegex, csvCell, resolveIstRange, isValidBookingTransition, getTransitionError, recordAudit, clearDashboardCache, router, staffOnly, hasPaginationParams, idParamSchema } = require("./shared");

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
  const filter = {
    paymentStatus: { $ne: "failed" },
  };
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
        { $match: { paymentStatus: { $ne: "failed" } } },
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
      overrideReason: z.string().trim().min(5).max(300).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { status, reason, overrideReason } = req.body;
    const current = await Booking.findById(req.params.id).lean();
    if (!current) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found");
    }

    if (!isValidBookingTransition(current.status, status)) {
      throw new AppError(400, "INVALID_TRANSITION", getTransitionError(current.status, status));
    }

    const {
      isLegacyBookingWithoutLedger,
      recomputeBookingTotals,
    } = require("../../services/bookingLedgerService");
    const { getPaymentsConfig } = require("../../config/payments");
    const { emitPaymentRealtime } = require("../../services/paymentLifecycleService");
    const cfg = getPaymentsConfig();

    if (status === "completed" && !isLegacyBookingWithoutLedger(current) && cfg.requirePaidBeforeComplete) {
      const ledger = await recomputeBookingTotals(current._id);
      if (!ledger.booking.finalAmountConfirmedAt || ledger.totals.duePaise > 0) {
        if (!overrideReason) {
          throw new AppError(
            409,
            "PAYMENT_INCOMPLETE_OVERRIDE_REQUIRED",
            "Booking has unconfirmed final amount or unpaid due. Provide overrideReason (min 5 chars) to force complete."
          );
        }
        await recordAudit({
          req,
          action: "BOOKING_COMPLETE_ADMIN_OVERRIDE",
          entity: "booking",
          entityId: current._id,
          after: { overrideReason, duePaise: ledger.totals.duePaise },
        });
      }
    }

    const updated = await Booking.findOneAndUpdate(
      { _id: current._id, status: current.status },
      { $set: { status, ...(status === "cancelled" && reason ? { cancelReason: reason } : {}) } },
      { returnDocument: "after" }
    ).populate("user", "name email phone");

    if (updated && status === "cancelled") {
      const summary = await recomputeBookingTotals(updated._id);
      await emitPaymentRealtime({ bookingId: updated._id, summary });
    }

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
      paymentMethod: z.enum(["upi", "card", "netbanking", "wallet", "emi", "paylater", "cash"]).optional(),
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

    if (paymentStatus === "paid") {
      const {
        isLegacyBookingWithoutLedger,
        recomputeBookingTotals,
      } = require("../../services/bookingLedgerService");
      const { Payment } = require("../../models/Payment");
      const { emitPaymentRealtime } = require("../../services/paymentLifecycleService");
      if (!isLegacyBookingWithoutLedger(updated)) {
        const ledger = await recomputeBookingTotals(updated._id);
        if (ledger.totals.duePaise > 0) {
          const effMethod = (paymentMethod || updated.paymentMethod) === "cash" ? "cash" : "manual";
          const createdPay = await Payment.create({
            booking: updated._id,
            customer: updated.user?._id || updated.user,
            collectedBy: req.user.id,
            collectedByRole: req.user.role,
            purpose: "manual",
            method: effMethod,
            amountPaise: ledger.totals.duePaise,
            currency: "INR",
            status: "succeeded",
            dueVersion: updated.dueVersion || 1,
            note: paymentNote || "Staff verified payment",
            cash:
              effMethod === "cash"
                ? { confirmedByCustomer: true, confirmedAt: now, technicianNote: paymentNote || "" }
                : {},
            history: [
              {
                from: "",
                to: "succeeded",
                at: now,
                actorId: req.user.id,
                actorRole: req.user.role,
                note: paymentNote || "Staff verified via payment action",
              },
            ],
          });
          const refreshed = await recomputeBookingTotals(updated._id);
          await emitPaymentRealtime({ bookingId: updated._id, payment: createdPay, summary: refreshed });
        }
      }
    }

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
