const express = require("express");
const { z } = require("zod");
const Booking = require("../models/Booking");
const Customer = require("../models/Customer");
const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { AppError, asyncHandler } = require("../middleware/resilience");
const { validate, objectIdSchema } = require("../middleware/validate");
const { notifyUser, notifyRoles, safeEmit } = require("../services/notify");
const { recordAudit } = require("../utils/audit");

const router = express.Router();

router.use("/technician", auth, requireRole("technician"));

const skillsSchema = z.object({
  skills: z.array(z.string().trim().min(1).max(60)).max(30),
});

const availabilitySchema = z.object({
  availability: z.record(z.string().trim().max(24), z.boolean()),
});

const actionSchema = z.object({
  action: z.enum(["accept", "reject", "complete"]),
  cashCollected: z.boolean().optional(),
  declineReason: z.string().trim().max(240).optional(),
});

const idParamSchema = z.object({ id: objectIdSchema });

router.get(
  "/technician/dashboard",
  asyncHandler(async (req, res) => {
    const tech = await Customer.findById(req.user.id)
      .select("name email phone isApproved isBlocked technicianProfile")
      .lean();
    if (!tech || !tech.isApproved) {
      throw new AppError(403, "TECHNICIAN_UNAPPROVED", "Technician is not approved by admin");
    }
    if (tech.isBlocked) {
      throw new AppError(403, "ACCOUNT_BLOCKED", "Technician account is blocked");
    }

    const [assignedJobs, historyJobs] = await Promise.all([
      Booking.find({
        technician: req.user.id,
        status: { $in: ["assigned", "pending"] },
      })
        .populate("user", "name phone")
        .populate("service", "name category")
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      Booking.find({
        technician: req.user.id,
        status: { $in: ["completed", "cancelled"] },
      })
        .populate("user", "name phone")
        .populate("service", "name category")
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
    ]);

    const completedCount = historyJobs.filter((j) => j.status === "completed").length;
    const earnings = historyJobs
      .filter((j) => j.status === "completed")
      .reduce((sum, j) => sum + (j.price || 0), 0);

    res.json({
      profile: {
        name: tech.name,
        email: tech.email,
        phone: tech.phone,
        skills: tech.technicianProfile?.skills || [],
        city: tech.technicianProfile?.city || "",
        availability: tech.technicianProfile?.availability || {},
      },
      stats: {
        activeJobs: assignedJobs.length,
        completedJobs: completedCount,
        totalEarnings: earnings,
      },
      assignedJobs,
      historyJobs,
    });
  })
);

router.patch(
  "/technician/services",
  validate({ body: skillsSchema }),
  asyncHandler(async (req, res) => {
    const tech = await Customer.findByIdAndUpdate(
      req.user.id,
      { $set: { "technicianProfile.skills": req.body.skills } },
      { returnDocument: "after" }
    )
      .select("technicianProfile.skills")
      .lean();

    if (!tech) {
      throw new AppError(404, "TECHNICIAN_NOT_FOUND", "Technician not found");
    }

    res.json({ message: "Skills updated", skills: tech.technicianProfile?.skills || [] });
  })
);

router.patch(
  "/technician/availability",
  validate({ body: availabilitySchema }),
  asyncHandler(async (req, res) => {
    const tech = await Customer.findByIdAndUpdate(
      req.user.id,
      { $set: { "technicianProfile.availability": req.body.availability } },
      { returnDocument: "after" }
    )
      .select("technicianProfile.availability")
      .lean();

    if (!tech) {
      throw new AppError(404, "TECHNICIAN_NOT_FOUND", "Technician not found");
    }

    res.json({
      message: "Availability updated",
      availability: tech.technicianProfile?.availability || {},
    });
  })
);

router.patch(
  "/technician/bookings/:id/action",
  validate({ params: idParamSchema, body: actionSchema }),
  asyncHandler(async (req, res) => {
    const { action, cashCollected, declineReason } = req.body;
    const existing = await Booking.findById(req.params.id)
      .select("technician status paymentMethod paymentStatus")
      .lean();

    if (!existing) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found");
    }
    if (!existing.technician || String(existing.technician) !== String(req.user.id)) {
      throw new AppError(403, "FORBIDDEN", "This job is not assigned to you");
    }
    if (existing.status !== "assigned") {
      throw new AppError(
        409,
        "INVALID_BOOKING_STATE",
        `Cannot perform action "${action}" while booking is "${existing.status}".`
      );
    }

    const now = new Date();
    let updateFields;
    if (action === "accept") {
      updateFields = { technicianAction: "accepted", status: "assigned", declineReason: "" };
    } else if (action === "reject") {
      updateFields = {
        technicianAction: "rejected",
        technician: null,
        status: "pending",
        declineReason: String(declineReason || "").trim(),
      };
    } else {
      const {
        isLegacyBookingWithoutLedger,
        recomputeBookingTotals,
      } = require("../services/bookingLedgerService");
      const { getPaymentsConfig } = require("../config/payments");
      const cfg = getPaymentsConfig();
      const fullExisting = await Booking.findById(existing._id)
        .select("charges totals finalAmountConfirmedAt dueVersion paymentStatus paymentMethod price")
        .lean();
      const isLegacy = isLegacyBookingWithoutLedger(fullExisting);

      if (!isLegacy && cfg.requirePaidBeforeComplete) {
        const ledger = await recomputeBookingTotals(existing._id);
        if (!ledger.booking.finalAmountConfirmedAt) {
          throw new AppError(
            409,
            "FINAL_AMOUNT_NOT_CONFIRMED",
            "Confirm the final amount before marking this job completed."
          );
        }
        if (ledger.totals.duePaise > 0) {
          throw new AppError(
            409,
            "PAYMENT_INCOMPLETE",
            `Remaining due of ₹${(ledger.totals.duePaise / 100).toFixed(2)} must be collected and verified before completing.`
          );
        }
      }

      updateFields = { technicianAction: "accepted", status: "completed" };
      if (isLegacy && existing.paymentMethod === "cash" && cashCollected === true) {
        updateFields.paymentStatus = "paid";
        updateFields.paymentVerifiedBy = req.user.id;
        updateFields.paymentVerifiedAt = now;
        updateFields.paymentVerificationMethod = "cash_collected";
      }
    }

    const booking = await Booking.findOneAndUpdate(
      { _id: req.params.id, technician: req.user.id, status: "assigned" },
      { $set: updateFields },
      { returnDocument: "after" }
    );

    if (!booking) {
      throw new AppError(
        409,
        "INVALID_BOOKING_STATE",
        "Booking state changed concurrently. Refresh and retry."
      );
    }

    if (action === "complete" && booking.paymentMethod === "cash" && cashCollected === true) {
      await recordAudit({
        req,
        action: "booking.payment_cash_collected",
        entity: "booking",
        entityId: booking._id,
        after: { paymentStatus: "paid", paymentVerificationMethod: "cash_collected" },
      });
    }

    // Notify customer + admin/support immediately without slowing technician response
    const bId = String(booking._id);
    const techName = req.user.name || "Your technician";
    try {
      if (action === "accept") {
        void Promise.all([
          notifyUser({
            recipientId: booking.user,
            title: "Technician Accepted Job",
            message: `${techName} confirmed your ${booking.serviceName} visit for ${booking.date}.`,
            type: "booking",
            entity: { kind: "booking", id: bId },
            deepLink: `#/customer/bookings/${bId}`,
            meta: { bookingId: bId },
            socketEvent: "booking:updated",
            socketPayload: { bookingId: bId, status: "assigned", technicianAction: "accepted" },
          }),
          notifyRoles({
            roles: ["admin", "support"],
            domainEvent: "booking:updated",
            domainPayload: { bookingId: bId, status: "assigned", technicianAction: "accepted" },
          }),
        ]).catch(() => {});
      } else if (action === "reject") {
        safeEmit(`user:${req.user.id}`, "booking:unassigned", {
          bookingId: bId,
          serviceName: booking.serviceName,
        });
        void Promise.all([
          notifyRoles({
            roles: ["admin", "support"],
            title: "Technician Declined Job — Reassign Needed",
            message: `${techName} declined ${booking.serviceName} (${booking.date}). Please assign another technician.`,
            type: "job",
            entity: { kind: "booking", id: bId },
            deepLink: "#/admin/bookings",
            meta: { bookingId: bId },
            domainEvent: "booking:updated",
            domainPayload: { bookingId: bId, status: "pending", technicianAction: "rejected" },
          }),
          notifyUser({
            recipientId: booking.user,
            title: "Reassigning Technician",
            message: `Our dispatch desk is assigning another specialist for your ${booking.serviceName} visit.`,
            type: "booking",
            entity: { kind: "booking", id: bId },
            deepLink: `#/customer/bookings/${bId}`,
            meta: { bookingId: bId },
            socketEvent: "booking:updated",
            socketPayload: { bookingId: bId, status: "pending", technicianAction: "rejected" },
          }),
        ]).catch(() => {});
      } else if (action === "complete") {
        void Promise.all([
          notifyUser({
            recipientId: booking.user,
            title: "Service Completed",
            message: `Your ${booking.serviceName} service is marked complete. Tap to rate your visit!`,
            type: "booking",
            entity: { kind: "booking", id: bId },
            deepLink: `#/customer/bookings/${bId}`,
            meta: { bookingId: bId },
            socketEvent: "booking:updated",
            socketPayload: {
              bookingId: bId,
              status: "completed",
              technicianAction: "accepted",
              paymentStatus: booking.paymentStatus,
            },
          }),
          notifyRoles({
            roles: ["admin", "support"],
            title: "Job Completed",
            message: `${techName} completed ${booking.serviceName} (${booking.date}).`,
            type: "booking",
            entity: { kind: "booking", id: bId },
            deepLink: "#/admin/bookings",
            meta: { bookingId: bId },
            domainEvent: "booking:updated",
            domainPayload: {
              bookingId: bId,
              status: "completed",
              paymentStatus: booking.paymentStatus,
            },
          }),
        ]).catch(() => {});
      }
    } catch {
      // non-fatal
    }

    res.json({ message: "Job action updated", booking });
  })
);

const { Payment } = require("../models/Payment");
const CashSettlement = require("../models/CashSettlement");
const { getPaymentsConfig } = require("../config/payments");
const {
  toPaise,
  toInr,
  ensureBookingBaseCharge,
  recomputeBookingTotals,
  maskPaymentForViewer,
} = require("../services/bookingLedgerService");
const {
  sha256Hex,
  generateFourDigitCashCode,
  transitionPaymentStatus,
  emitPaymentRealtime,
  createOnlinePaymentOrder,
} = require("../services/paymentLifecycleService");

// Technician generates Razorpay order + pay-link/QR for customer payment at doorstep
router.post(
  "/technician/bookings/:id/payments/online/link",
  auth,
  requireRole("technician"),
  validate({
    params: z.object({ id: objectIdSchema }),
    body: z
      .object({
        method: z.enum(["online_upi", "online_other"]).optional().default("online_upi"),
        idempotencyKey: z.string().trim().max(120).optional().default(""),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findById(req.params.id)
      .select("assignedTechnician technician status")
      .lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    const techId = booking.assignedTechnician || booking.technician;
    if (!techId || String(techId) !== String(req.user.id)) {
      throw new AppError(403, "FORBIDDEN", "You can only collect payment for bookings assigned to you.");
    }

    const headerKey = String(req.headers["idempotency-key"] || "").trim();
    const originBase = `${req.protocol}://${req.get("host") || ""}`;
    const created = await createOnlinePaymentOrder({
      bookingId: booking._id,
      actorId: req.user.id,
      actorRole: "technician",
      purpose: "visit_due",
      method: req.body.method,
      idempotencyKey: headerKey || req.body.idempotencyKey || "",
      includeQr: true,
      originBase,
      req,
    });

    res.status(201).json({
      payment: maskPaymentForViewer(created.payment, "technician"),
      orderId: created.orderId,
      keyId: created.keyId,
      amountPaise: created.payment.amountPaise,
      totals: created.totals,
      payLink: created.payLink,
      qrFallbackUsed: Boolean(created.qrFallbackUsed),
    });
  })
);

// Technician records cash collection — awaits customer confirmation or 4-digit code verification
router.post(
  "/technician/bookings/:id/payments/cash",
  auth,
  requireRole("technician"),
  validate({
    params: z.object({ id: objectIdSchema }),
    body: z
      .object({
        amountPaise: z.number().int().positive().optional(),
        amountInr: z.number().positive().optional(),
        note: z.string().trim().max(300).optional().default(""),
        confirmCode: z.string().trim().regex(/^\d{4}$/).optional(),
        idempotencyKey: z.string().trim().max(120).optional().default(""),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    let booking = await Booking.findById(req.params.id);
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    const techId = booking.assignedTechnician || booking.technician;
    if (!techId || String(techId) !== String(req.user.id)) {
      throw new AppError(403, "FORBIDDEN", "Only the assigned technician can record cash payment.");
    }
    if (booking.status === "cancelled") {
      throw new AppError(409, "BOOKING_CANCELLED", "Cannot collect payment for a cancelled booking.");
    }

    booking = await ensureBookingBaseCharge(booking);
    const current = await recomputeBookingTotals(booking._id);
    const duePaise = current.totals.duePaise;
    if (duePaise <= 0) {
      throw new AppError(409, "NO_DUE_REMAINING", "This booking has no remaining due amount.");
    }

    const headerKey = String(req.headers["idempotency-key"] || "").trim();
    const idempotencyKey = headerKey || req.body.idempotencyKey || undefined;
    if (idempotencyKey) {
      const existingByKey = await Payment.findOne({ idempotencyKey }).lean();
      if (existingByKey) {
        return res.json({
          payment: maskPaymentForViewer(existingByKey, "technician"),
          totals: current.totals,
          paymentState: current.paymentState,
          reused: true,
        });
      }
    }

    const requestedPaise =
      req.body.amountPaise !== undefined
        ? Math.round(req.body.amountPaise)
        : req.body.amountInr !== undefined
          ? toPaise(req.body.amountInr)
          : duePaise;

    if (!Number.isInteger(requestedPaise) || requestedPaise <= 0 || requestedPaise > duePaise) {
      throw new AppError(
        400,
        "INVALID_CASH_AMOUNT",
        `Cash amount must be between ₹1 and ₹${toInr(duePaise)}.`
      );
    }

    const cfg = getPaymentsConfig();
    const now = new Date();
    const plainCode = cfg.cashCodeEnabled ? generateFourDigitCashCode() : "";
    const codeExpiresAt = new Date(now.getTime() + cfg.cashConfirmTimeoutMinutes * 60 * 1000);

    // Also allow matching an existing verifying cash entry's confirm code if technician provided it right away
    let instantMatch = false;
    if (req.body.confirmCode) {
      const activeCash = await Payment.findOne({
        booking: booking._id,
        method: "cash",
        status: { $in: ["pending", "verifying"] },
        "cash.confirmCodeHash": sha256Hex(req.body.confirmCode),
        "cash.confirmCodeExpiresAt": { $gt: now },
      });
      if (activeCash) {
        const resTrans = await transitionPaymentStatus({
          paymentId: activeCash._id,
          fromStatuses: ["pending", "verifying"],
          toStatus: "succeeded",
          actorId: req.user.id,
          actorRole: "technician",
          note: "Verified via customer 4-digit cash code",
          setFields: {
            "cash.confirmedByCustomer": true,
            "cash.confirmedAt": now,
          },
        });
        const summary = await recomputeBookingTotals(booking._id);
        await emitPaymentRealtime({ bookingId: booking._id, payment: resTrans.payment, summary });
        return res.json({
          message: "Cash payment verified by 4-digit code.",
          payment: maskPaymentForViewer(resTrans.payment, "technician"),
          totals: summary.totals,
          paymentState: summary.paymentState,
        });
      }
    }

    const payment = await Payment.create({
      booking: booking._id,
      customer: booking.user,
      collectedBy: req.user.id,
      collectedByRole: "technician",
      purpose: "visit_due",
      method: "cash",
      amountPaise: requestedPaise,
      currency: "INR",
      status: "verifying",
      dueVersion: booking.dueVersion || 1,
      idempotencyKey,
      note: req.body.note || "Cash collected at doorstep",
      cash: {
        confirmedByCustomer: false,
        confirmCodeHash: plainCode ? sha256Hex(plainCode) : "",
        confirmCodePlainForCustomer: plainCode,
        confirmCodeExpiresAt: plainCode ? codeExpiresAt : null,
        technicianNote: req.body.note || "",
      },
      history: [
        {
          from: "",
          to: "verifying",
          at: now,
          actorId: req.user.id,
          actorRole: "technician",
          note: "Technician recorded cash receipt; awaiting customer confirmation",
        },
      ],
    });

    const summary = await recomputeBookingTotals(booking._id);
    await emitPaymentRealtime({ bookingId: booking._id, payment, summary });

    await notifyUser({
      recipientId: booking.user,
      title: `Confirm ₹${toInr(requestedPaise)} cash payment`,
      message: plainCode
        ? `Technician recorded ₹${toInr(requestedPaise)} cash. Tap Yes to confirm or share code ${plainCode}.`
        : `Technician recorded ₹${toInr(requestedPaise)} cash. Please confirm in My Bookings.`,
      type: "cash_confirmation",
      entity: { kind: "booking", id: String(booking._id) },
      deepLink: `#/customer/bookings/${String(booking._id)}`,
    });

    await recordAudit({
      req,
      action: "CASH_RECORDED_BY_TECHNICIAN",
      entity: "payment",
      entityId: payment._id,
      after: { bookingId: booking._id, amountPaise: requestedPaise },
    });

    res.status(201).json({
      message: "Cash receipt recorded — awaiting customer confirmation.",
      payment: maskPaymentForViewer(payment, "technician"),
      totals: summary.totals,
      paymentState: summary.paymentState,
      awaitingCustomerConfirm: true,
      instantMatch,
    });
  })
);

router.post(
  "/technician/bookings/:id/payments/:paymentId/verify-cash-code",
  auth,
  requireRole("technician"),
  validate({
    params: z.object({ id: objectIdSchema, paymentId: objectIdSchema }),
    body: z.object({ code: z.string().trim().regex(/^\d{4}$/, "4-digit code required") }).strict(),
  }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findById(req.params.id).select("assignedTechnician technician user serviceName").lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    const techId = booking.assignedTechnician || booking.technician;
    if (!techId || String(techId) !== String(req.user.id)) {
      throw new AppError(403, "FORBIDDEN", "Not assigned to this booking.");
    }

    const payment = await Payment.findOne({ _id: req.params.paymentId, booking: booking._id, method: "cash" });
    if (!payment) {
      throw new AppError(404, "CASH_PAYMENT_NOT_FOUND", "Cash payment entry not found.");
    }
    if (payment.status === "succeeded") {
      const summary = await recomputeBookingTotals(booking._id);
      return res.json({
        message: "Cash payment already verified.",
        payment: maskPaymentForViewer(payment, "technician"),
        totals: summary.totals,
      });
    }
    if (!payment.cash?.confirmCodeHash) {
      throw new AppError(400, "CODE_NOT_ENABLED", "No confirmation code exists for this payment.");
    }
    if (payment.cash.confirmCodeExpiresAt && new Date(payment.cash.confirmCodeExpiresAt) < new Date()) {
      throw new AppError(400, "CODE_EXPIRED", "Cash confirmation code expired. Ask customer to tap Yes in their app.");
    }
    if (payment.cash.confirmCodeHash !== sha256Hex(req.body.code)) {
      throw new AppError(400, "INVALID_CASH_CODE", "Incorrect 4-digit confirmation code.");
    }

    const resTrans = await transitionPaymentStatus({
      paymentId: payment._id,
      fromStatuses: ["pending", "verifying"],
      toStatus: "succeeded",
      actorId: req.user.id,
      actorRole: "technician",
      note: "Verified by 4-digit cash confirmation code",
      setFields: {
        "cash.confirmedByCustomer": true,
        "cash.confirmedAt": new Date(),
        "cash.confirmCodePlainForCustomer": "",
      },
    });
    const summary = await recomputeBookingTotals(booking._id);
    await emitPaymentRealtime({ bookingId: booking._id, payment: resTrans.payment, summary });

    await recordAudit({
      req,
      action: "CASH_VERIFIED_BY_CODE",
      entity: "payment",
      entityId: payment._id,
      after: { bookingId: booking._id, amountPaise: payment.amountPaise },
    });

    res.json({
      message: "Cash payment verified cleanly.",
      payment: maskPaymentForViewer(resTrans.payment, "technician"),
      totals: summary.totals,
      paymentState: summary.paymentState,
    });
  })
);

router.get(
  "/technician/cash-summary",
  auth,
  requireRole("technician"),
  asyncHandler(async (req, res) => {
    const techId = req.user.id;
    const [collectedAgg, settledAgg, settlements, recentCash] = await Promise.all([
      Payment.aggregate([
        {
          $match: {
            collectedBy: new (require("mongoose").Types.ObjectId)(techId),
            method: "cash",
            status: { $in: ["succeeded", "partially_refunded", "refund_pending"] },
          },
        },
        {
          $group: {
            _id: null,
            collectedPaise: { $sum: "$amountPaise" },
            count: { $sum: 1 },
          },
        },
      ]),
      CashSettlement.aggregate([
        {
          $match: {
            technician: new (require("mongoose").Types.ObjectId)(techId),
          },
        },
        {
          $group: {
            _id: null,
            settledPaise: { $sum: "$amountPaise" },
            count: { $sum: 1 },
          },
        },
      ]),
      CashSettlement.find({ technician: techId })
        .populate("recordedBy", "name")
        .sort({ date: -1, createdAt: -1 })
        .limit(25)
        .lean(),
      Payment.find({ collectedBy: techId, method: "cash" })
        .populate("booking", "serviceName date")
        .sort({ createdAt: -1 })
        .limit(25)
        .lean(),
    ]);

    const collectedPaise = collectedAgg[0]?.collectedPaise || 0;
    const settledPaise = settledAgg[0]?.settledPaise || 0;
    res.json({
      collectedPaise,
      settledPaise,
      cashInHandPaise: collectedPaise - settledPaise,
      collectedCount: collectedAgg[0]?.count || 0,
      settlements: settlements.map((s) => ({
        id: String(s._id),
        amountPaise: s.amountPaise,
        note: s.note,
        date: s.date,
        recordedByName: s.recordedBy?.name || "Admin",
      })),
      recentCash: recentCash.map((p) => ({
        ...maskPaymentForViewer(p, "technician"),
        serviceName: p.booking?.serviceName || "",
        bookingDate: p.booking?.date || "",
      })),
    });
  })
);

module.exports = router;
