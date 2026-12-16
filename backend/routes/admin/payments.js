const {
  z,
  Customer,
  Booking,
  AppError,
  asyncHandler,
  validate,
  objectIdSchema,
  paginationQuerySchema,
  notifyUser,
  csvCell,
  escapeRegex,
  resolveIstRange,
  recordAudit,
  clearDashboardCache,
  router,
  staffOnly,
  adminOnly,
} = require("./shared");
const { Payment, PAYMENT_STATUSES, PAYMENT_METHODS } = require("../../models/Payment");
const WebhookEvent = require("../../models/WebhookEvent");
const CashSettlement = require("../../models/CashSettlement");
const {
  toPaise,
  toInr,
  ensureBookingBaseCharge,
  recomputeBookingTotals,
  maskPaymentForViewer,
} = require("../../services/bookingLedgerService");
const {
  transitionPaymentStatus,
  emitPaymentRealtime,
  recheckPaymentStatus,
  issueRefund,
} = require("../../services/paymentLifecycleService");
const { isRazorpayConfigured, isWebhookConfigured, isQrEnabled, getPaymentsConfig } = require("../../config/payments");

const listPaymentsQuerySchema = paginationQuerySchema.extend({
  status: z.string().trim().optional().default("all"),
  method: z.string().trim().optional().default("all"),
  needsReview: z.enum(["all", "true", "false"]).optional().default("all"),
  bookingId: objectIdSchema.optional(),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  search: z.string().trim().max(100).optional().default(""),
});

function buildPaymentFilter(q) {
  const filter = {};
  if (q.status && q.status !== "all" && PAYMENT_STATUSES.includes(q.status)) {
    filter.status = q.status;
  }
  if (q.method && q.method !== "all" && PAYMENT_METHODS.includes(q.method)) {
    filter.method = q.method;
  }
  if (q.needsReview === "true") filter.needsReview = true;
  if (q.needsReview === "false") filter.needsReview = false;
  if (q.bookingId) filter.booking = q.bookingId;

  if (q.from || q.to) {
    const { currentStart, currentEnd } = resolveIstRange({ from: q.from, to: q.to, days: 30 });
    filter.createdAt = { $gte: currentStart, $lte: currentEnd };
  }

  if (q.search) {
    const safe = escapeRegex(q.search);
    filter.$or = [
      { "razorpay.orderId": { $regex: safe, $options: "i" } },
      { "razorpay.paymentId": { $regex: safe, $options: "i" } },
      { note: { $regex: safe, $options: "i" } },
      { failureReason: { $regex: safe, $options: "i" } },
    ];
  }
  return filter;
}

router.get(
  "/payments",
  staffOnly,
  validate({ query: listPaymentsQuerySchema }),
  asyncHandler(async (req, res) => {
    const { page = 1, limit = 20 } = req.query;
    const filter = buildPaymentFilter(req.query);
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Payment.find(filter)
        .populate("booking", "serviceName status price date time paymentMethod paymentState totals")
        .populate("customer", "name phone email")
        .populate("collectedBy", "name phone role")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Payment.countDocuments(filter),
    ]);

    res.json({
      items: items.map((p) => ({
        ...maskPaymentForViewer(p, req.user.role),
        bookingInfo: p.booking
          ? {
              id: String(p.booking._id),
              serviceName: p.booking.serviceName,
              status: p.booking.status,
              date: p.booking.date,
              time: p.booking.time,
              paymentState: p.booking.paymentState,
              totals: p.booking.totals,
            }
          : null,
        customerInfo: p.customer
          ? {
              id: String(p.customer._id),
              name: p.customer.name,
              phone: p.customer.phone,
            }
          : null,
        collectedByInfo: p.collectedBy
          ? {
              id: String(p.collectedBy._id),
              name: p.collectedBy.name,
              role: p.collectedBy.role,
            }
          : null,
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  })
);

router.get(
  "/payments/export",
  adminOnly,
  validate({ query: listPaymentsQuerySchema }),
  asyncHandler(async (req, res) => {
    const filter = buildPaymentFilter(req.query);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="servigo-payments-${new Date().toISOString().slice(0, 10)}.csv"`
    );

    const headers = [
      "Payment ID",
      "Booking ID",
      "Service",
      "Customer",
      "Phone",
      "Method",
      "Purpose",
      "Amount (INR)",
      "Status",
      "Needs Review",
      "Razorpay Order ID",
      "Razorpay Payment ID",
      "Created At",
    ];
    res.write(headers.map(csvCell).join(",") + "\n");

    const cursor = Payment.find(filter)
      .populate("booking", "serviceName")
      .populate("customer", "name phone")
      .sort({ createdAt: -1 })
      .limit(10000)
      .lean()
      .cursor();

    for await (const p of cursor) {
      const row = [
        String(p._id),
        String(p.booking?._id || p.booking || ""),
        p.booking?.serviceName || "",
        p.customer?.name || "",
        p.customer?.phone || "",
        p.method,
        p.purpose,
        toInr(p.amountPaise),
        p.status,
        p.needsReview ? "YES" : "NO",
        p.razorpay?.orderId || "",
        p.razorpay?.paymentId || "",
        p.createdAt ? new Date(p.createdAt).toISOString() : "",
      ];
      res.write(row.map(csvCell).join(",") + "\n");
    }
    res.end();
  })
);

router.get(
  "/payments/reconciliation",
  staffOnly,
  asyncHandler(async (req, res) => {
    const [flagged, pendingOnline, webhookEvents, countsAgg] = await Promise.all([
      Payment.find({
        $or: [{ needsReview: true }, { status: "on_hold" }],
      })
        .populate("booking", "serviceName status date paymentState")
        .populate("customer", "name phone")
        .sort({ updatedAt: -1 })
        .limit(50)
        .lean(),
      Payment.find({
        method: { $in: ["online_upi", "online_other"] },
        status: { $in: ["pending", "verifying"] },
      })
        .populate("booking", "serviceName status date")
        .populate("customer", "name phone")
        .sort({ updatedAt: -1 })
        .limit(50)
        .lean(),
      WebhookEvent.find().sort({ receivedAt: -1 }).limit(30).lean(),
      Payment.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
            amountPaise: { $sum: "$amountPaise" },
          },
        },
      ]),
    ]);

    res.json({
      gateway: {
        configured: isRazorpayConfigured(),
        webhookConfigured: isWebhookConfigured(),
        qrEnabled: isQrEnabled(),
        rules: getPaymentsConfig(),
      },
      summaryByStatus: countsAgg.map((r) => ({
        status: r._id,
        count: r.count,
        amountPaise: r.amountPaise,
      })),
      flagged: flagged.map((p) => ({
        ...maskPaymentForViewer(p, req.user.role),
        bookingInfo: p.booking ? { id: String(p.booking._id), serviceName: p.booking.serviceName } : null,
        customerInfo: p.customer ? { id: String(p.customer._id), name: p.customer.name, phone: p.customer.phone } : null,
      })),
      pendingOnline: pendingOnline.map((p) => ({
        ...maskPaymentForViewer(p, req.user.role),
        bookingInfo: p.booking ? { id: String(p.booking._id), serviceName: p.booking.serviceName } : null,
        customerInfo: p.customer ? { id: String(p.customer._id), name: p.customer.name, phone: p.customer.phone } : null,
      })),
      recentWebhooks: webhookEvents.map((w) => ({
        id: String(w._id),
        eventId: w.eventId,
        type: w.type,
        status: w.status,
        errorMessage: w.errorMessage || "",
        receivedAt: w.receivedAt,
        processedAt: w.processedAt,
      })),
    });
  })
);

router.get(
  "/payments/:id",
  staffOnly,
  validate({ params: z.object({ id: objectIdSchema }) }),
  asyncHandler(async (req, res) => {
    const p = await Payment.findById(req.params.id)
      .populate("booking", "serviceName status price date time paymentMethod paymentState totals charges")
      .populate("customer", "name phone email")
      .populate("collectedBy", "name phone role")
      .lean();
    if (!p) {
      throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
    }
    res.json({
      ...maskPaymentForViewer(p, req.user.role),
      bookingInfo: p.booking || null,
      customerInfo: p.customer || null,
      collectedByInfo: p.collectedBy || null,
    });
  })
);

router.post(
  "/payments/:id/recheck",
  staffOnly,
  validate({ params: z.object({ id: objectIdSchema }) }),
  asyncHandler(async (req, res) => {
    const result = await recheckPaymentStatus({
      paymentId: req.params.id,
      actorId: req.user.id,
      actorRole: req.user.role,
      req,
    });
    clearDashboardCache();
    res.json({
      message: `Payment status is ${result.state}.`,
      payment: maskPaymentForViewer(result.payment, req.user.role),
      totals: result.totals,
      state: result.state,
    });
  })
);

const refundSchema = z
  .object({
    amountPaise: z.number().int().positive().optional(),
    reason: z.string().trim().min(3, "Refund reason is required").max(300),
  })
  .strict();

router.post(
  "/payments/:id/refund",
  adminOnly,
  validate({
    params: z.object({ id: objectIdSchema }),
    body: refundSchema,
  }),
  asyncHandler(async (req, res) => {
    const result = await issueRefund({
      paymentId: req.params.id,
      amountPaise: req.body.amountPaise,
      reason: req.body.reason,
      actorId: req.user.id,
      actorRole: req.user.role,
      req,
    });
    clearDashboardCache();
    res.json({
      message: "Refund processed cleanly.",
      payment: maskPaymentForViewer(result.payment, "admin"),
      totals: result.totals,
      paymentState: result.booking.paymentState,
    });
  })
);

const overridePaymentSchema = z
  .object({
    decision: z.enum(["mark_succeeded", "mark_failed", "resolve_hold"]),
    reason: z.string().trim().min(5, "Audit reason (min 5 chars) is required").max(300),
  })
  .strict();

router.post(
  "/payments/:id/override",
  adminOnly,
  validate({
    params: z.object({ id: objectIdSchema }),
    body: overridePaymentSchema,
  }),
  asyncHandler(async (req, res) => {
    const payment = await Payment.findById(req.params.id);
    if (!payment) {
      throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
    }

    const { decision, reason } = req.body;
    const prevStatus = payment.status;
    let targetStatus = payment.status;
    const setFields = {
      needsReview: false,
      "cash.adminDecisionReason": reason,
    };

    if (decision === "mark_succeeded") {
      targetStatus = "succeeded";
      if (payment.method === "cash") {
        setFields["cash.confirmedByCustomer"] = true;
        setFields["cash.confirmedAt"] = new Date();
      }
      setFields.failureReason = "";
    } else if (decision === "mark_failed") {
      targetStatus = "failed";
      setFields.failureReason = reason;
    } else {
      // resolve_hold clears review flag and settles to succeeded if received or failed otherwise
      targetStatus = payment.razorpay?.amountReceivedPaise > 0 ? "succeeded" : "failed";
    }

    if (prevStatus !== targetStatus) {
      const resTrans = await transitionPaymentStatus({
        paymentId: payment._id,
        fromStatuses: [prevStatus],
        toStatus: targetStatus,
        actorId: req.user.id,
        actorRole: "admin",
        note: `Admin override (${decision}): ${reason}`,
        setFields,
      });
      if (!resTrans.updated && !resTrans.alreadyInTarget) {
        throw new AppError(
          409,
          "OVERRIDE_INVALID_STATE",
          `Cannot override payment from status "${prevStatus}" to "${targetStatus}".`
        );
      }
    } else {
      await Payment.updateOne({ _id: payment._id }, { $set: setFields });
    }

    const freshPayment = await Payment.findById(payment._id).lean();
    const summary = await recomputeBookingTotals(payment.booking);
    clearDashboardCache();
    await emitPaymentRealtime({ bookingId: payment.booking, payment: freshPayment, summary });
    await recordAudit({
      req,
      action: "PAYMENT_ADMIN_OVERRIDE",
      entity: "payment",
      entityId: payment._id,
      before: { status: prevStatus },
      after: { status: targetStatus, decision, reason },
    });

    res.json({
      message: `Payment updated to ${targetStatus}.`,
      payment: maskPaymentForViewer(freshPayment, "admin"),
      totals: summary.totals,
      paymentState: summary.paymentState,
    });
  })
);

const manualPaymentSchema = z
  .object({
    amountPaise: z.number().int().positive().optional(),
    amountInr: z.number().positive().optional(),
    method: z.enum(["cash", "manual"]).default("manual"),
    reference: z.string().trim().max(80).optional().default(""),
    reason: z.string().trim().min(3, "Reason is required").max(300),
  })
  .strict();

router.post(
  "/bookings/:id/payments/manual",
  adminOnly,
  validate({
    params: z.object({ id: objectIdSchema }),
    body: manualPaymentSchema,
  }),
  asyncHandler(async (req, res) => {
    let booking = await Booking.findById(req.params.id);
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    booking = await ensureBookingBaseCharge(booking);
    const before = await recomputeBookingTotals(booking._id);

    const targetPaise =
      req.body.amountPaise !== undefined
        ? Math.round(req.body.amountPaise)
        : req.body.amountInr !== undefined
          ? toPaise(req.body.amountInr)
          : before.totals.duePaise;

    if (!Number.isInteger(targetPaise) || targetPaise <= 0) {
      throw new AppError(400, "INVALID_PAYMENT_AMOUNT", "Manual payment amount must be positive.");
    }

    const now = new Date();
    const payment = await Payment.create({
      booking: booking._id,
      customer: booking.user,
      collectedBy: req.user.id,
      collectedByRole: "admin",
      purpose: "manual",
      method: req.body.method,
      amountPaise: targetPaise,
      currency: "INR",
      status: "succeeded",
      dueVersion: booking.dueVersion || 1,
      note: `${req.body.reason}${req.body.reference ? ` (Ref: ${req.body.reference})` : ""}`,
      cash:
        req.body.method === "cash"
          ? {
              confirmedByCustomer: true,
              confirmedAt: now,
              technicianNote: req.body.reason,
            }
          : {},
      history: [
        {
          from: "",
          to: "succeeded",
          at: now,
          actorId: req.user.id,
          actorRole: "admin",
          note: `Admin recorded ${req.body.method} payment: ${req.body.reason}`,
        },
      ],
    });

    if (req.body.reference) {
      booking.paymentReference = req.body.reference;
    }
    booking.paymentVerifiedBy = req.user.id;
    booking.paymentVerifiedAt = now;
    booking.paymentVerificationMethod = req.body.method === "cash" ? "cash_collected" : "staff_verified";
    await booking.save();

    const summary = await recomputeBookingTotals(booking._id);
    clearDashboardCache();
    await emitPaymentRealtime({ bookingId: booking._id, payment, summary });
    await recordAudit({
      req,
      action: "PAYMENT_MANUAL_RECORDED",
      entity: "payment",
      entityId: payment._id,
      after: { bookingId: booking._id, amountPaise: targetPaise, method: req.body.method, reason: req.body.reason },
    });

    res.status(201).json({
      message: "Manual payment recorded cleanly.",
      payment: maskPaymentForViewer(payment, "admin"),
      totals: summary.totals,
      paymentState: summary.paymentState,
    });
  })
);

router.get(
  "/technicians/cash-ledger",
  staffOnly,
  asyncHandler(async (_req, res) => {
    const [techs, collectedAgg, settledAgg, recentSettlements] = await Promise.all([
      Customer.find({ role: "technician" })
        .select("name phone email technicianProfile.city isApproved isBlocked")
        .sort({ name: 1 })
        .limit(200)
        .lean(),
      Payment.aggregate([
        {
          $match: {
            method: "cash",
            collectedByRole: "technician",
            status: { $in: ["succeeded", "partially_refunded", "refund_pending"] },
            collectedBy: { $ne: null },
          },
        },
        {
          $group: {
            _id: "$collectedBy",
            collectedPaise: { $sum: "$amountPaise" },
            count: { $sum: 1 },
          },
        },
      ]),
      CashSettlement.aggregate([
        {
          $group: {
            _id: "$technician",
            settledPaise: { $sum: "$amountPaise" },
            count: { $sum: 1 },
            lastSettledAt: { $max: "$date" },
          },
        },
      ]),
      CashSettlement.find()
        .populate("technician", "name phone")
        .populate("recordedBy", "name role")
        .sort({ date: -1, createdAt: -1 })
        .limit(50)
        .lean(),
    ]);

    const collMap = new Map(collectedAgg.map((r) => [String(r._id), r]));
    const setMap = new Map(settledAgg.map((r) => [String(r._id), r]));

    const rows = techs.map((t) => {
      const id = String(t._id);
      const coll = collMap.get(id)?.collectedPaise || 0;
      const settled = setMap.get(id)?.settledPaise || 0;
      return {
        technicianId: id,
        name: t.name,
        phone: t.phone,
        city: t.technicianProfile?.city || "",
        collectedPaise: coll,
        settledPaise: settled,
        cashInHandPaise: coll - settled,
        cashPaymentsCount: collMap.get(id)?.count || 0,
        lastSettledAt: setMap.get(id)?.lastSettledAt || null,
      };
    });

    res.json({
      items: rows,
      totalCashInHandPaise: rows.reduce((s, r) => s + Math.max(0, r.cashInHandPaise), 0),
      settlements: recentSettlements.map((s) => ({
        id: String(s._id),
        technicianId: s.technician ? String(s.technician._id) : "",
        technicianName: s.technician?.name || "",
        amountPaise: s.amountPaise,
        note: s.note,
        date: s.date,
        recordedByName: s.recordedBy?.name || "Admin",
      })),
    });
  })
);

const createSettlementSchema = z
  .object({
    amountPaise: z.number().int().positive().optional(),
    amountInr: z.number().positive().optional(),
    note: z.string().trim().max(300).optional().default(""),
    date: z.string().trim().optional(),
  })
  .strict();

router.post(
  "/technicians/:id/cash-settlements",
  adminOnly,
  validate({
    params: z.object({ id: objectIdSchema }),
    body: createSettlementSchema,
  }),
  asyncHandler(async (req, res) => {
    const tech = await Customer.findOne({ _id: req.params.id, role: "technician" }).select("name phone").lean();
    if (!tech) {
      throw new AppError(404, "TECHNICIAN_NOT_FOUND", "Technician not found.");
    }

    const amountPaise =
      req.body.amountPaise !== undefined
        ? Math.round(req.body.amountPaise)
        : req.body.amountInr !== undefined
          ? toPaise(req.body.amountInr)
          : 0;
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new AppError(400, "INVALID_SETTLEMENT_AMOUNT", "Settlement amount must be positive.");
    }

    const settlementDate = req.body.date ? new Date(req.body.date) : new Date();
    if (Number.isNaN(settlementDate.getTime())) {
      throw new AppError(400, "INVALID_DATE", "Invalid settlement date.");
    }

    const settlement = await CashSettlement.create({
      technician: tech._id,
      amountPaise,
      recordedBy: req.user.id,
      note: req.body.note || "Cash handover settled",
      date: settlementDate,
    });

    clearDashboardCache();
    await notifyUser({
      recipientId: tech._id,
      title: "Cash settlement recorded",
      message: `₹${toInr(amountPaise)} cash handover has been settled by Admin.`,
      type: "cash_settlement",
      entity: { kind: "settlement", id: String(settlement._id) },
      deepLink: "#/technician/earnings",
    });

    await recordAudit({
      req,
      action: "CASH_SETTLEMENT_RECORDED",
      entity: "settlement",
      entityId: settlement._id,
      after: { technicianId: tech._id, amountPaise, note: req.body.note },
    });

    res.status(201).json({
      message: "Cash settlement recorded.",
      settlement: {
        id: String(settlement._id),
        technicianId: String(tech._id),
        amountPaise: settlement.amountPaise,
        note: settlement.note,
        date: settlement.date,
      },
    });
  })
);

module.exports = router;
