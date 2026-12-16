const express = require("express");
const mongoose = require("mongoose");
const { z } = require("zod");

const Booking = require("../models/Booking");
const Service = require("../models/Service");
const Product = require("../models/Product");
const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { validate, objectIdSchema } = require("../middleware/validate");
const { AppError, asyncHandler } = require("../middleware/resilience");
const {
  getPaymentsConfig,
  shouldAutoApproveCharge,
} = require("../config/payments");
const {
  toPaise,
  toInr,
  ensureBookingBaseCharge,
  recomputeBookingTotals,
} = require("../services/bookingLedgerService");
const { emitPaymentRealtime } = require("../services/paymentLifecycleService");
const { notifyUser, notifyRoles } = require("../services/notify");
const { recordAudit } = require("../utils/audit");

const router = express.Router();

function assertBookingAccess(booking, user, { allowCustomer = true, allowAssignedTech = true } = {}) {
  const role = String(user?.role || "").toLowerCase();
  if (role === "admin" || role === "support") return true;
  if (allowAssignedTech && role === "technician") {
    const techId = booking.assignedTechnician || booking.technician;
    if (techId && String(techId) === String(user.id)) return true;
  }
  if (allowCustomer && (role === "customer" || role === "user")) {
    if (booking.user && String(booking.user) === String(user.id)) return true;
  }
  throw new AppError(403, "FORBIDDEN", "You do not have permission for this booking.");
}

const addChargeSchema = z
  .object({
    type: z.enum(["extra_service", "part", "custom", "discount", "adjustment"]),
    name: z.string().trim().min(2).max(120),
    serviceId: objectIdSchema.optional().nullable(),
    productId: objectIdSchema.optional().nullable(),
    amountPaise: z.number().int().optional(),
    amountInr: z.number().optional(),
    reason: z.string().trim().min(3, "Reason is required").max(300),
    photoUrl: z.string().trim().max(500).optional().default(""),
  })
  .strict();

router.post(
  "/bookings/:id/charges",
  auth,
  requireRole("admin", "technician"),
  validate({
    params: z.object({ id: objectIdSchema }),
    body: addChargeSchema,
  }),
  asyncHandler(async (req, res) => {
    const role = String(req.user.role || "").toLowerCase();
    let booking = await Booking.findById(req.params.id);
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingAccess(booking, req.user, { allowCustomer: false, allowAssignedTech: true });

    if (booking.status === "cancelled") {
      throw new AppError(409, "BOOKING_CANCELLED", "Cannot adjust charges on a cancelled booking.");
    }
    if (booking.status === "completed" && role !== "admin") {
      throw new AppError(409, "BOOKING_COMPLETED", "Only admins can adjust a completed booking.");
    }

    booking = await ensureBookingBaseCharge(booking);
    const body = req.body;

    let snapshotPricePaise = 0;
    let resolvedName = body.name;
    let rawPaise =
      body.amountPaise !== undefined
        ? Math.round(Number(body.amountPaise))
        : body.amountInr !== undefined
          ? toPaise(body.amountInr)
          : 0;

    if (body.serviceId) {
      const svc = await Service.findOne({ _id: body.serviceId, isDeleted: { $ne: true }, isActive: true }).lean();
      if (!svc) {
        throw new AppError(404, "SERVICE_NOT_FOUND", "Referenced service is not available.");
      }
      snapshotPricePaise = toPaise(svc.price);
      if (!rawPaise) rawPaise = snapshotPricePaise;
      if (!resolvedName || resolvedName === "Catalog service") resolvedName = svc.name;
    }

    if (body.productId) {
      const prod = await Product.findOne({ _id: body.productId, isDeleted: { $ne: true } }).lean();
      if (!prod) {
        throw new AppError(404, "PRODUCT_NOT_FOUND", "Referenced spare part/product is not available.");
      }
      snapshotPricePaise = toPaise(prod.price);
      if (!rawPaise) rawPaise = snapshotPricePaise;
      if (!resolvedName || resolvedName === "Spare part") resolvedName = prod.name;
    }

    if (!Number.isInteger(rawPaise) || rawPaise === 0) {
      throw new AppError(400, "INVALID_CHARGE_AMOUNT", "Charge amount must be non-zero.");
    }

    let signedPaise = rawPaise;
    if (body.type === "discount") {
      signedPaise = -Math.abs(rawPaise);
    } else if (body.type !== "adjustment") {
      signedPaise = Math.abs(rawPaise);
    }

    const cfg = getPaymentsConfig();
    if (signedPaise < 0 && role === "technician") {
      if (Math.abs(signedPaise) > cfg.maxTechnicianDiscountPaise) {
        throw new AppError(
          403,
          "DISCOUNT_REQUIRES_ADMIN",
          cfg.maxTechnicianDiscountPaise === 0
            ? "Technicians cannot apply discounts. Ask support or admin."
            : `Technicians can discount up to ₹${toInr(cfg.maxTechnicianDiscountPaise)}.`
        );
      }
    }

    const currentTotals = await recomputeBookingTotals(booking._id);
    if (currentTotals.totals.payablePaise + signedPaise < 0) {
      throw new AppError(400, "PAYABLE_CANNOT_BE_NEGATIVE", "Discount/adjustment cannot reduce total below ₹0.");
    }

    const autoApply =
      signedPaise <= 0 ||
      shouldAutoApproveCharge({
        actorRole: role,
        basePaise: currentTotals.totals.basePaise || toPaise(booking.price),
        amountPaise: signedPaise,
      });

    const chargeLine = {
      chargeId: new mongoose.Types.ObjectId().toString(),
      type: body.type,
      name: resolvedName,
      serviceId: body.serviceId || null,
      productId: body.productId || null,
      snapshotPricePaise,
      amountPaise: signedPaise,
      reason: body.reason,
      photoUrl: body.photoUrl || "",
      addedBy: {
        userId: req.user.id,
        role,
        name: req.user.name || "",
      },
      status: autoApply ? "applied" : "pending_customer_approval",
      customerResponse: autoApply
        ? { at: new Date(), decision: "approved", note: "Auto-applied within instant limit" }
        : { at: null, decision: "", note: "" },
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    booking.charges.push(chargeLine);
    // Reset final-amount confirmation if pricing changed
    booking.finalAmountConfirmedAt = null;
    booking.finalAmountConfirmedBy = null;
    await booking.save();

    const summary = await recomputeBookingTotals(booking._id, { bumpDueVersion: true });
    await emitPaymentRealtime({
      bookingId: booking._id,
      summary,
      eventType: "booking:charges-updated",
      extra: { charge: chargeLine },
    });

    if (chargeLine.status === "pending_customer_approval") {
      await notifyUser({
        recipientId: booking.user,
        title: "Approval requested for extra work",
        message: `${resolvedName} (₹${toInr(signedPaise)}) was added to your booking. Please approve or decline.`,
        type: "charge_approval",
        entity: { kind: "booking", id: String(booking._id) },
        deepLink: `#/customer/bookings/${String(booking._id)}`,
      });
    } else if (role === "technician" && signedPaise > 0) {
      await notifyUser({
        recipientId: booking.user,
        title: "Additional charge applied",
        message: `${resolvedName} (₹${toInr(signedPaise)}) added within instant limit.`,
        type: "charge_applied",
        entity: { kind: "booking", id: String(booking._id) },
        deepLink: `#/customer/bookings/${String(booking._id)}`,
      });
    }

    await recordAudit({
      req,
      action: "BOOKING_CHARGE_ADDED",
      entity: "booking",
      entityId: booking._id,
      after: { chargeId: chargeLine.chargeId, type: body.type, amountPaise: signedPaise, status: chargeLine.status },
    });

    res.status(201).json({
      message:
        chargeLine.status === "pending_customer_approval"
          ? "Extra charge added and awaiting customer approval."
          : "Charge applied to booking.",
      charge: chargeLine,
      totals: summary.totals,
      paymentState: summary.paymentState,
      dueVersion: summary.booking.dueVersion,
      charges: summary.booking.charges,
    });
  })
);

const respondChargeSchema = z
  .object({
    decision: z.enum(["approve", "decline"]),
    note: z.string().trim().max(300).optional().default(""),
  })
  .strict();

router.post(
  "/bookings/:id/charges/:chargeId/respond",
  auth,
  requireRole("customer", "user", "admin"),
  validate({
    params: z.object({ id: objectIdSchema, chargeId: z.string().trim().min(1).max(64) }),
    body: respondChargeSchema,
  }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingAccess(booking, req.user, { allowCustomer: true, allowAssignedTech: false });

    const idx = (booking.charges || []).findIndex((c) => String(c.chargeId) === String(req.params.chargeId));
    if (idx === -1) {
      throw new AppError(404, "CHARGE_NOT_FOUND", "Charge line not found.");
    }
    const line = booking.charges[idx];
    if (line.status !== "pending_customer_approval") {
      throw new AppError(409, "CHARGE_ALREADY_RESOLVED", "This charge has already been responded to.");
    }

    const approved = req.body.decision === "approve";
    line.status = approved ? "applied" : "declined";
    line.customerResponse = {
      at: new Date(),
      decision: approved ? "approved" : "declined",
      note: req.body.note || "",
    };
    line.updatedAt = new Date();
    await booking.save();

    const summary = await recomputeBookingTotals(booking._id, { bumpDueVersion: true });
    await emitPaymentRealtime({
      bookingId: booking._id,
      summary,
      eventType: "booking:charges-updated",
      extra: { chargeId: line.chargeId, decision: req.body.decision },
    });

    const techId = booking.assignedTechnician || booking.technician;
    if (techId) {
      await notifyUser({
        recipientId: techId,
        title: approved ? "Extra charge approved" : "Extra charge declined",
        message: `Customer ${approved ? "approved" : "declined"} ${line.name} (₹${toInr(Math.abs(line.amountPaise))}).`,
        type: "charge_response",
        entity: { kind: "booking", id: String(booking._id) },
        deepLink: `#/technician/jobs/${String(booking._id)}`,
      });
    }
    await notifyRoles({
      roles: ["admin", "support"],
      title: `Charge ${approved ? "approved" : "declined"}`,
      message: `${line.name} on #${String(booking._id).slice(-6).toUpperCase()} was ${approved ? "approved" : "declined"}.`,
      type: "charge_response",
      entity: { kind: "booking", id: String(booking._id) },
    });

    await recordAudit({
      req,
      action: approved ? "BOOKING_CHARGE_APPROVED" : "BOOKING_CHARGE_DECLINED",
      entity: "booking",
      entityId: booking._id,
      after: { chargeId: line.chargeId, decision: req.body.decision, amountPaise: line.amountPaise },
    });

    res.json({
      message: approved ? "Extra charge approved." : "Extra charge declined.",
      charge: line,
      totals: summary.totals,
      paymentState: summary.paymentState,
      dueVersion: summary.booking.dueVersion,
      charges: summary.booking.charges,
    });
  })
);

router.delete(
  "/bookings/:id/charges/:chargeId",
  auth,
  requireRole("admin", "technician"),
  validate({
    params: z.object({ id: objectIdSchema, chargeId: z.string().trim().min(1).max(64) }),
  }),
  asyncHandler(async (req, res) => {
    const role = String(req.user.role || "").toLowerCase();
    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingAccess(booking, req.user, { allowCustomer: false, allowAssignedTech: true });

    const line = (booking.charges || []).find((c) => String(c.chargeId) === String(req.params.chargeId));
    if (!line) {
      throw new AppError(404, "CHARGE_NOT_FOUND", "Charge line not found.");
    }
    if (line.type === "base_service") {
      throw new AppError(400, "BASE_CHARGE_IMMUTABLE", "Original quote is immutable. Add a discount or adjustment instead.");
    }
    if (role === "technician" && booking.status === "completed") {
      throw new AppError(409, "BOOKING_COMPLETED", "Only admins can remove charges after completion.");
    }
    if (role === "technician" && String(line.addedBy?.userId || "") !== String(req.user.id)) {
      throw new AppError(403, "FORBIDDEN", "Technicians can only remove charges they added.");
    }

    line.status = "removed";
    line.updatedAt = new Date();
    booking.finalAmountConfirmedAt = null;
    booking.finalAmountConfirmedBy = null;
    await booking.save();

    const summary = await recomputeBookingTotals(booking._id, { bumpDueVersion: true });
    await emitPaymentRealtime({
      bookingId: booking._id,
      summary,
      eventType: "booking:charges-updated",
      extra: { chargeId: line.chargeId, removed: true },
    });
    await recordAudit({
      req,
      action: "BOOKING_CHARGE_REMOVED",
      entity: "booking",
      entityId: booking._id,
      after: { chargeId: line.chargeId, name: line.name, amountPaise: line.amountPaise },
    });

    res.json({
      message: "Charge line removed.",
      totals: summary.totals,
      paymentState: summary.paymentState,
      charges: summary.booking.charges,
    });
  })
);

router.post(
  "/bookings/:id/final-amount/confirm",
  auth,
  requireRole("admin", "technician"),
  validate({ params: z.object({ id: objectIdSchema }) }),
  asyncHandler(async (req, res) => {
    let booking = await Booking.findById(req.params.id);
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    assertBookingAccess(booking, req.user, { allowCustomer: false, allowAssignedTech: true });

    booking = await ensureBookingBaseCharge(booking);
    const hasPending = (booking.charges || []).some((c) => c.status === "pending_customer_approval");
    if (hasPending) {
      throw new AppError(
        409,
        "PENDING_CHARGES_EXIST",
        "Wait for customer response on pending extra charges (or remove them) before confirming the final amount."
      );
    }

    booking.finalAmountConfirmedBy = req.user.id;
    booking.finalAmountConfirmedAt = new Date();
    await booking.save();

    const summary = await recomputeBookingTotals(booking._id);
    await emitPaymentRealtime({
      bookingId: booking._id,
      summary,
      eventType: "booking:charges-updated",
      extra: { finalAmountConfirmedAt: booking.finalAmountConfirmedAt },
    });
    await recordAudit({
      req,
      action: "BOOKING_FINAL_AMOUNT_CONFIRMED",
      entity: "booking",
      entityId: booking._id,
      after: { payablePaise: summary.totals.payablePaise, duePaise: summary.totals.duePaise },
    });

    res.json({
      message: "Final amount confirmed.",
      finalAmountConfirmedAt: booking.finalAmountConfirmedAt,
      totals: summary.totals,
      paymentState: summary.paymentState,
    });
  })
);

module.exports = router;
