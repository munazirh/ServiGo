const express = require("express");
const { z } = require("zod");
const Booking = require("../models/Booking");
const Service = require("../models/Service");
const auth = require("../middleware/auth");
const { AppError, asyncHandler } = require("../middleware/resilience");
const { validate, objectIdSchema } = require("../middleware/validate");
const { sendBookingConfirmation } = require("../utils/notify");
const { isValidBookingTransition, getTransitionError } = require("../utils/bookingTransitions");
const { recordAudit } = require("../utils/audit");

const router = express.Router();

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
    })
    .optional(),
  date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  time: z.string().trim().min(2).max(20),
  paymentMethod: z.enum(["upi", "card", "cash"]).default("upi"),
});

const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  review: z.string().trim().max(500).optional().default(""),
});

const statusUpdateSchema = z.object({
  status: z.enum(["pending", "assigned", "completed", "cancelled"]),
});

const idParamSchema = z.object({ id: objectIdSchema });

// Create booking for logged-in customer.
router.post(
  "/bookings",
  auth,
  validate({ body: createBookingSchema }),
  asyncHandler(async (req, res) => {
    const { serviceId, location, address, date, time, paymentMethod } = req.body;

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

    const isOnlinePayment = paymentMethod === "upi" || paymentMethod === "card";
    const booking = await Booking.create({
      user: req.user.id,
      service: service._id,
      serviceName: service.name,
      category: service.category,
      location: resolvedLocation,
      address: address || {},
      date,
      time,
      price: service.price,
      paymentMethod,
      paymentStatus: isOnlinePayment ? "paid" : "pending",
      status: "pending",
    });

    const populatedBooking = await Booking.findById(booking._id)
      .populate("service")
      .populate("user", "name email phone")
      .lean();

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

    res.status(201).json(populatedBooking);
  })
);

// Get bookings for logged-in customer.
router.get(
  "/bookings/me",
  auth,
  asyncHandler(async (req, res) => {
    const bookings = await Booking.find({ user: req.user.id })
      .populate("service")
      .populate("technician", "name phone")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json(bookings);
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
      { new: true }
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
      { $set: { status } },
      { new: true }
    );
    if (!updated) {
      throw new AppError(409, "CONCURRENT_MODIFICATION", "Booking status changed concurrently. Refresh and retry.");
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

    res.json({ message: "Booking status updated.", booking: updated });
  })
);

module.exports = router;
