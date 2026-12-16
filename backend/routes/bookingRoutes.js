const crypto = require("node:crypto");
const express = require("express");
const { z } = require("zod");
const Booking = require("../models/Booking");
const Service = require("../models/Service");
const IdempotencyRecord = require("../models/IdempotencyRecord");
const auth = require("../middleware/auth");
const { AppError, asyncHandler } = require("../middleware/resilience");
const { validate, objectIdSchema, paginationQuerySchema } = require("../middleware/validate");
const {
  sendBookingConfirmation,
  notifyUser,
  notifyRoles,
} = require("../services/notify");
const { isValidBookingTransition, getTransitionError } = require("../utils/bookingTransitions");
const { recordAudit } = require("../utils/audit");

const router = express.Router();

const paymentReferenceSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{8,30}$/, "UPI transaction ID / UTR must be 8-30 letters or digits.");

const createBookingSchema = z.object({
  serviceId: objectIdSchema,
  location: z.string().trim().max(300).optional(),
  address: z
    .object({
      fullName: z.string().trim().max(80).optional(),
      phone: z.string().trim().max(20).optional(),
      addressLine1: z.string().trim().max(180).optional(),
      addressLine2: z.string().trim().max(180).optional(),
      landmark: z.string().trim().max(120).optional(),
      city: z.string().trim().max(80).optional(),
      state: z.string().trim().max(80).optional(),
      pincode: z.string().trim().max(12).optional(),
      googleMapsLink: z.string().trim().max(500).optional(),
      latitude: z.number().min(-90).max(90).nullable().optional(),
      longitude: z.number().min(-180).max(180).nullable().optional(),
    })
    .optional(),
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  time: z.string().trim().min(2).max(20),
  paymentMethod: z.enum(["upi", "card", "netbanking", "wallet", "emi", "paylater", "cash"]).default("upi"),
  paymentReference: z
    .union([paymentReferenceSchema, z.literal("")])
    .optional()
    .default(""),
});

const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  review: z.string().trim().max(500).optional().default(""),
});

const statusUpdateSchema = z.object({
  status: z.enum(["pending", "assigned", "completed", "cancelled"]),
});

const idParamSchema = z.object({ id: objectIdSchema });

function hashBookingBody(body) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify({
      serviceId: body.serviceId,
      location: body.location || "",
      date: body.date,
      time: body.time,
      paymentMethod: body.paymentMethod,
      address: body.address || {},
    }))
    .digest("hex");
}

// Create booking for logged-in customer (with Idempotency-Key support; paymentStatus starts "pending")
router.post(
  "/bookings",
  auth,
  validate({ body: createBookingSchema }),
  asyncHandler(async (req, res) => {
    const idempKey = String(req.header("Idempotency-Key") || "").trim();
    const requestHash = idempKey ? hashBookingBody(req.body) : "";

    if (idempKey) {
      if (idempKey.length > 128) {
        throw new AppError(400, "INVALID_IDEMPOTENCY_KEY", "Idempotency-Key header is too long.");
      }
      const existingRec = await IdempotencyRecord.findOne({
        user: req.user.id,
        key: idempKey,
        expiresAt: { $gt: new Date() },
      }).lean();

      if (existingRec) {
        if (existingRec.requestHash !== requestHash) {
          throw new AppError(
            409,
            "IDEMPOTENCY_CONFLICT",
            "Idempotency-Key was already used with a different booking payload."
          );
        }
        return res.status(existingRec.statusCode || 201).json(existingRec.responseBody);
      }
    }

    const { serviceId, location, address, date, time, paymentMethod, paymentReference } = req.body;

    const service = await Service.findOne({
      _id: serviceId,
      isDeleted: { $ne: true },
      isActive: true,
    }).lean();
    if (!service) {
      throw new AppError(404, "SERVICE_NOT_AVAILABLE", "Service not available");
    }

    const requestedDateTime = new Date(`${date}T${time}`);
    if (Number.isNaN(requestedDateTime.getTime())) {
      throw new AppError(400, "INVALID_DATETIME", "Invalid date/time format");
    }
    if (requestedDateTime < new Date()) {
      throw new AppError(400, "PAST_BOOKING", "Past date/time booking is not allowed");
    }

    const locationFromAddress = [
      address?.addressLine1,
      address?.addressLine2,
      address?.landmark,
      address?.city,
      address?.state,
      address?.pincode,
    ]
      .filter(Boolean)
      .join(", ");

    const resolvedLocation = (locationFromAddress || location || "").trim();
    if (!resolvedLocation) {
      throw new AppError(400, "LOCATION_REQUIRED", "Location or full address is required");
    }
    if (address?.phone && !/^\+91\d{10}$/.test(String(address.phone))) {
      throw new AppError(400, "INVALID_PHONE", "Address phone must be +91 followed by 10 digits");
    }

    const normalizedAddress = address ? { ...address } : {};
    if (
      typeof normalizedAddress.latitude === "number" &&
      typeof normalizedAddress.longitude === "number" &&
      !normalizedAddress.googleMapsLink
    ) {
      normalizedAddress.googleMapsLink = `https://www.google.com/maps?q=${normalizedAddress.latitude},${normalizedAddress.longitude}`;
    }

    // Price always comes strictly from server Service.price; paymentStatus starts "pending" until verified
    const booking = await Booking.create({
      user: req.user.id,
      service: service._id,
      serviceName: service.name,
      category: service.category,
      location: resolvedLocation,
      address: normalizedAddress,
      date,
      time,
      price: service.price,
      paymentMethod,
      paymentStatus: "pending",
      paymentVerificationMethod: "none",
      paymentReference: paymentMethod === "upi" ? String(paymentReference || "").trim().toUpperCase() : "",
      status: "pending",
    });

    const { ensureBookingBaseCharge, recomputeBookingTotals } = require("../services/bookingLedgerService");
    await ensureBookingBaseCharge(booking);
    await recomputeBookingTotals(booking._id);

    const populatedBooking = await Booking.findById(booking._id)
      .populate("service")
      .populate("user", "name email phone")
      .lean();

    if (idempKey) {
      try {
        await IdempotencyRecord.create({
          user: req.user.id,
          key: idempKey,
          requestHash,
          statusCode: 201,
          responseBody: populatedBooking,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        });
      } catch (err) {
        if (err && err.code === 11000) {
          const raced = await IdempotencyRecord.findOne({
            user: req.user.id,
            key: idempKey,
          }).lean();
          if (raced && raced.requestHash === requestHash) {
            await Booking.deleteOne({ _id: booking._id }).catch(() => {});
            return res.status(raced.statusCode || 201).json(raced.responseBody);
          }
        }
      }
    }

    const isOnlineAwaitingCheckout =
      paymentMethod !== "cash" && !String(paymentReference || "").trim();

    // Post-commit notifications (strictly non-fatal; defer online UPI confirmations until payment verifies)
    if (!isOnlineAwaitingCheckout) {
      try {
        const customer = populatedBooking?.user;
        if (customer) {
          sendBookingConfirmation({
            customerEmail: customer.email,
            customerName: customer.name,
            customerPhone: customer.phone,
            serviceName: service.name,
            date,
            time,
            location: resolvedLocation,
            price: service.price,
            bookingId: booking._id,
          }).catch(() => {});
        }

        void Promise.all([
          notifyUser({
            recipientId: req.user.id,
            title: "Booking Confirmed",
            message: `Your ${service.name} visit is scheduled for ${date} at ${time}.`,
            type: "booking",
            entity: { kind: "booking", id: String(booking._id) },
            deepLink: `#/customer/bookings/${booking._id}`,
            meta: { bookingId: String(booking._id) },
            socketEvent: "booking:updated",
            socketPayload: { booking: populatedBooking },
          }),
          notifyRoles({
            roles: ["admin", "support"],
            title: "New Booking Placed",
            message: `${customer?.name || "Customer"} booked ${service.name} (${date} · ${time}).`,
            type: "booking",
            entity: { kind: "booking", id: String(booking._id) },
            deepLink: `#/admin/bookings`,
            meta: { bookingId: String(booking._id) },
            excludeUserId: req.user.id,
            domainEvent: "booking:updated",
            domainPayload: {
              bookingId: String(booking._id),
              status: "pending",
              serviceName: service.name,
              category: service.category,
              date,
              time,
              price: service.price,
            },
          }),
        ]).catch(() => {});
      } catch {
        // Never fail a committed booking because of notification dispatch
      }
    }

    res.status(201).json(populatedBooking);
  })
);

// Get bookings for logged-in customer (optional ?page&limit pagination; array default preserved)
router.get(
  "/bookings/me",
  auth,
  validate({
    query: paginationQuerySchema.partial().extend({
      paginated: z.enum(["true", "false", "1"]).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const usePaginated =
      req.query.page !== undefined ||
      req.query.limit !== undefined ||
      req.query.paginated === "true" ||
      req.query.paginated === "1";

    const baseFilter = { user: req.user.id, paymentStatus: { $ne: "failed" } };

    if (!usePaginated) {
      const bookings = await Booking.find(baseFilter)
        .populate("service")
        .populate("technician", "name phone")
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();

      return res.json(bookings);
    }

    const page = req.validatedQuery?.page || 1;
    const limit = req.validatedQuery?.limit || 20;

    const [data, total] = await Promise.all([
      Booking.find(baseFilter)
        .populate("service")
        .populate("technician", "name phone")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Booking.countDocuments(baseFilter),
    ]);

    res.json({
      data,
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  })
);

// Update rating/review after completion.
router.patch(
  "/bookings/:id/review",
  auth,
  validate({ params: idParamSchema, body: reviewSchema }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id, status: "completed" },
      { $set: { rating: req.body.rating, review: req.body.review } },
      { returnDocument: "after" }
    );

    if (!booking) {
      const exists = await Booking.findOne({ _id: req.params.id, user: req.user.id })
        .select("status")
        .lean();
      if (!exists) {
        throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found");
      }
      throw new AppError(400, "INVALID_BOOKING_STATE", "Rating allowed only for completed bookings");
    }

    res.json({ message: "Review submitted successfully", booking });
  })
);

// Update optional UPI transaction reference on own booking before payment is verified
router.patch(
  "/bookings/:id/payment-reference",
  auth,
  validate({
    params: idParamSchema,
    body: z.object({
      paymentReference: paymentReferenceSchema,
    }),
  }),
  asyncHandler(async (req, res) => {
    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    const isStaff = req.user.role === "admin" || req.user.role === "support";
    if (!isStaff && String(booking.user) !== String(req.user.id)) {
      throw new AppError(403, "FORBIDDEN", "You can only update your own bookings.");
    }
    if (booking.paymentStatus === "paid") {
      throw new AppError(
        409,
        "PAYMENT_ALREADY_VERIFIED",
        "Verified payments cannot be edited."
      );
    }
    if (booking.status === "cancelled") {
      throw new AppError(
        400,
        "INVALID_BOOKING_STATE",
        "Cancelled bookings cannot accept payment references."
      );
    }

    booking.paymentReference = req.body.paymentReference.trim().toUpperCase();
    await booking.save();

    res.json({
      message: "UPI reference saved. Our team will verify and confirm your payment.",
      booking,
    });
  })
);

// Update booking status (customers may cancel their own pending booking; staff/admin may update valid transitions).
router.patch(
  "/bookings/:id/status",
  auth,
  validate({ params: idParamSchema, body: statusUpdateSchema }),
  asyncHandler(async (req, res) => {
    const { status } = req.body;
    const booking = await Booking.findById(req.params.id).lean();
    if (!booking) {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }

    const isStaff = req.user.role === "admin" || req.user.role === "support";
    if (!isStaff) {
      if (String(booking.user) !== String(req.user.id)) {
        throw new AppError(403, "FORBIDDEN", "You can only update your own bookings.");
      }
      if (status !== "cancelled") {
        throw new AppError(403, "FORBIDDEN", "Customers can only cancel pending bookings.");
      }
      if (booking.status !== "pending") {
        throw new AppError(
          400,
          "INVALID_TRANSITION",
          "Only pending bookings can be cancelled online. Please call support for help."
        );
      }
    } else if (!isValidBookingTransition(booking.status, status)) {
      throw new AppError(400, "INVALID_TRANSITION", getTransitionError(booking.status, status));
    }

    const updated = await Booking.findOneAndUpdate(
      { _id: booking._id, status: booking.status },
      { $set: { status, ...(status === "cancelled" && req.body?.reason ? { cancelReason: req.body.reason } : {}) } },
      { returnDocument: "after" }
    );
    if (!updated) {
      throw new AppError(409, "CONCURRENT_MODIFICATION", "Booking status changed concurrently. Refresh and retry.");
    }
    if (status === "cancelled") {
      const { recomputeBookingTotals } = require("../services/bookingLedgerService");
      const { emitPaymentRealtime } = require("../services/paymentLifecycleService");
      const summary = await recomputeBookingTotals(updated._id);
      await emitPaymentRealtime({ bookingId: updated._id, summary });
      if (summary?.paymentState === "refund_pending") {
        await notifyRoles({
          roles: ["admin"],
          title: "Refund pending on cancelled booking",
          message: `Paid booking #${String(updated._id).slice(-6).toUpperCase()} was cancelled by customer and requires refund review.`,
          type: "payment_alert",
          entity: { kind: "booking", id: String(updated._id) },
          deepLink: `#/admin/payments?bookingId=${String(updated._id)}`,
        });
      }
    }

    if (isStaff) {
      await recordAudit({
        req,
        action: "booking.status",
        entity: "booking",
        entityId: booking._id,
        before: { status: booking.status },
        after: { status },
      });
    }

    // Targeted real-time notifications (non-fatal)
    try {
      const bId = String(updated._id);
      if (!isStaff && status === "cancelled") {
        void notifyRoles({
          roles: ["admin", "support"],
          title: "Booking Cancelled by Customer",
          message: `${updated.serviceName} scheduled for ${updated.date} was cancelled.`,
          type: "booking",
          entity: { kind: "booking", id: bId },
          deepLink: "#/admin/bookings",
          meta: { bookingId: bId },
          domainEvent: "booking:updated",
          domainPayload: { bookingId: bId, status: "cancelled" },
        });
      } else if (isStaff) {
        void notifyUser({
          recipientId: updated.user,
          title: `Booking ${status === "completed" ? "Completed" : status === "cancelled" ? "Cancelled" : "Updated"}`,
          message: `Your ${updated.serviceName} booking is now ${status}.`,
          type: "booking",
          entity: { kind: "booking", id: bId },
          deepLink: `#/customer/bookings/${bId}`,
          meta: { bookingId: bId },
          socketEvent: "booking:updated",
          socketPayload: { bookingId: bId, status },
        });
        void notifyRoles({
          roles: ["admin", "support"],
          excludeUserId: req.user.id,
          domainEvent: "booking:updated",
          domainPayload: { bookingId: bId, status },
        });
      }

      if (updated.technician) {
        void notifyUser({
          recipientId: updated.technician,
          title: status === "cancelled" ? "Assigned Job Cancelled" : "Job Status Updated",
          message: `${updated.serviceName} (${updated.date}) was updated to ${status}.`,
          type: "job",
          entity: { kind: "booking", id: bId },
          deepLink: "#/technician/jobs",
          meta: { bookingId: bId },
          socketEvent: status === "cancelled" ? "booking:unassigned" : "booking:updated",
          socketPayload: { bookingId: bId, status, serviceName: updated.serviceName },
        });
      }
    } catch {
      // ignore
    }

    res.json({ message: "Booking status updated.", booking: updated });
  })
);

router.use(require("./chargeRoutes"));

module.exports = router;
