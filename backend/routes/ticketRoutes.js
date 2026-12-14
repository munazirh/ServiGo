const express = require("express");
const { z } = require("zod");
const Ticket = require("../models/Ticket");
const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { AppError, asyncHandler } = require("../middleware/resilience");
const { validate, objectIdSchema, paginationQuerySchema } = require("../middleware/validate");
const { recordAudit } = require("../utils/audit");
const { notifyUser, notifyRoles } = require("../services/notify");

const router = express.Router();
const staff = requireRole("admin", "support");

const createTicketSchema = z.object({
  title: z.string().trim().min(2, "Title is required").max(160),
  description: z.string().trim().min(2, "Description is required").max(2000),
  category: z.enum(["billing", "technical", "service", "feedback", "complaint", "other"]).default("other"),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
});

const ticketQuerySchema = paginationQuerySchema.extend({
  status: z.enum(["open", "in_progress", "resolved", "closed"]).optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  category: z.enum(["billing", "technical", "service", "feedback", "complaint", "other"]).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(["open", "in_progress", "resolved", "closed"]).optional(),
  resolution: z.string().trim().max(2000).optional(),
});

const assignTicketSchema = z.object({
  assignedTo: objectIdSchema.nullable().optional(),
});

const idParamSchema = z.object({ id: objectIdSchema });

router.post(
  "/tickets",
  auth,
  validate({ body: createTicketSchema }),
  asyncHandler(async (req, res) => {
    const ticket = await Ticket.create({
      title: req.body.title,
      description: req.body.description,
      category: req.body.category,
      priority: req.body.priority,
      createdBy: req.user.id,
    });

    const tId = String(ticket._id);
    void Promise.all([
      notifyUser({
        recipientId: req.user.id,
        title: "Support Ticket Received",
        message: `We received "${ticket.title}". Our support desk will respond shortly.`,
        type: "support",
        entity: { kind: "ticket", id: tId },
        deepLink: "#/customer/support",
        meta: { ticketId: tId },
        socketEvent: "ticket:updated",
        socketPayload: { ticket },
      }),
      notifyRoles({
        roles: ["admin", "support"],
        title: `New ${ticket.priority.toUpperCase()} Support Ticket`,
        message: `${req.user.name || "Customer"} submitted: ${ticket.title}`,
        type: "support",
        entity: { kind: "ticket", id: tId },
        deepLink: "#/admin/tickets",
        meta: { ticketId: tId },
        excludeUserId: req.user.id,
        domainEvent: "ticket:updated",
        domainPayload: { ticketId: tId, status: ticket.status, priority: ticket.priority },
      }),
    ]);

    res.status(201).json({ message: "Ticket created successfully", ticket });
  })
);

router.get(
  "/tickets/my-tickets",
  auth,
  asyncHandler(async (req, res) => {
    const tickets = await Ticket.find({ createdBy: req.user.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.json(tickets);
  })
);

router.get(
  "/tickets/:id",
  auth,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const ticket = await Ticket.findOne({
      _id: req.params.id,
      createdBy: req.user.id,
    })
      .populate("createdBy", "name email phone")
      .lean();

    if (!ticket) {
      throw new AppError(404, "TICKET_NOT_FOUND", "Ticket not found");
    }

    res.json(ticket);
  })
);

router.get(
  "/tickets-admin/all",
  auth,
  staff,
  validate({ query: ticketQuerySchema }),
  asyncHandler(async (req, res) => {
    const { status, priority, category, page, limit } = req.validatedQuery;

    const query = {};
    if (status) query.status = status;
    if (priority) query.priority = priority;
    if (category) query.category = category;

    const [tickets, count] = await Promise.all([
      Ticket.find(query)
        .populate("createdBy", "name email phone")
        .populate("resolvedBy", "name")
        .sort({ createdAt: -1 })
        .limit(limit)
        .skip((page - 1) * limit)
        .lean(),
      Ticket.countDocuments(query),
    ]);

    res.json({
      tickets,
      totalPages: Math.ceil(count / limit),
      currentPage: page,
      totalTickets: count,
    });
  })
);

router.patch(
  "/tickets-admin/:id/status",
  auth,
  staff,
  validate({ params: idParamSchema, body: updateStatusSchema }),
  asyncHandler(async (req, res) => {
    const existing = await Ticket.findById(req.params.id).lean();
    if (!existing) {
      throw new AppError(404, "TICKET_NOT_FOUND", "Support request not found.");
    }

    const updateDoc = {};
    if (req.body.status) updateDoc.status = req.body.status;
    if (req.body.resolution !== undefined) {
      updateDoc.resolution = req.body.resolution;
      updateDoc.resolvedBy = req.user.id;
    }

    const ticket = await Ticket.findByIdAndUpdate(
      req.params.id,
      { $set: updateDoc },
      { new: true }
    );

    await recordAudit({
      req,
      action: "ticket.status",
      entity: "ticket",
      entityId: ticket._id,
      before: { status: existing.status },
      after: { status: ticket.status, hasResolution: Boolean(ticket.resolution) },
    });

    const tId = String(ticket._id);
    void Promise.all([
      notifyUser({
        recipientId: ticket.createdBy,
        title: "Support Ticket Updated",
        message: ticket.resolution
          ? `Your ticket "${ticket.title}" (${ticket.status.replace("_", " ")}) has a new response.`
          : `Your ticket "${ticket.title}" is now ${ticket.status.replace("_", " ")}.`,
        type: "support",
        entity: { kind: "ticket", id: tId },
        deepLink: "#/customer/support",
        meta: { ticketId: tId },
        socketEvent: "ticket:updated",
        socketPayload: { ticket },
      }),
      notifyRoles({
        roles: ["admin", "support"],
        excludeUserId: req.user.id,
        domainEvent: "ticket:updated",
        domainPayload: { ticketId: tId, status: ticket.status },
      }),
    ]);

    res.json({ message: "Support request updated.", ticket });
  })
);

router.patch(
  "/tickets-admin/:id/assign",
  auth,
  staff,
  validate({ params: idParamSchema, body: assignTicketSchema }),
  asyncHandler(async (req, res) => {
    const ticket = await Ticket.findByIdAndUpdate(
      req.params.id,
      { $set: { assignedTo: req.body.assignedTo || null } },
      { new: true }
    );

    if (!ticket) {
      throw new AppError(404, "TICKET_NOT_FOUND", "Ticket not found");
    }

    await recordAudit({
      req,
      action: "ticket.assign",
      entity: "ticket",
      entityId: ticket._id,
      after: { assignedTo: ticket.assignedTo },
    });

    const tId = String(ticket._id);
    if (req.body.assignedTo) {
      void notifyUser({
        recipientId: req.body.assignedTo,
        title: "Ticket Assigned to You",
        message: `You were assigned ticket "${ticket.title}".`,
        type: "support",
        entity: { kind: "ticket", id: tId },
        deepLink: "#/admin/tickets",
        meta: { ticketId: tId },
        socketEvent: "ticket:updated",
        socketPayload: { ticketId: tId, assignedTo: String(req.body.assignedTo) },
      });
    }
    void notifyRoles({
      roles: ["admin", "support"],
      excludeUserId: req.user.id,
      domainEvent: "ticket:updated",
      domainPayload: { ticketId: tId, assignedTo: req.body.assignedTo || null },
    });

    res.json({ message: "Ticket assigned successfully", ticket });
  })
);

module.exports = router;
