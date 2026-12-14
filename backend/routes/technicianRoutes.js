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
      updateFields = { technicianAction: "accepted", status: "completed" };
      if (existing.paymentMethod === "cash" && cashCollected === true) {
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

module.exports = router;
