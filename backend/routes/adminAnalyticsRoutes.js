const express = require("express");
const { z } = require("zod");
const Booking = require("../models/Booking");
const Customer = require("../models/customer");
const Service = require("../models/Service");
const Ticket = require("../models/Ticket");
const AuditLog = require("../models/AuditLog");
const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { asyncHandler, searchLimiter } = require("../middleware/resilience");
const { validate, paginationQuerySchema } = require("../middleware/validate");
const { escapeRegex, resolveIstRange } = require("../utils/sanitize");
const {
  buildDashboardPayload,
  buildReportPayload,
} = require("../services/adminDashboardService");

const router = express.Router();
const adminOnly = requireRole("admin");

const dateRangeQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  compare: z
    .enum(["true", "false"])
    .optional()
    .default("true")
    .transform((v) => v === "true"),
});

const reportParamSchema = z.object({
  type: z.enum(["revenue", "bookings", "quality", "technicians"]),
});

function csvCell(val) {
  const s = String(val ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// 1. Unified Aggregation Dashboard
router.get(
  "/dashboard",
  auth,
  adminOnly,
  validate({ query: dateRangeQuerySchema }),
  asyncHandler(async (req, res) => {
    const payload = await buildDashboardPayload(req.validatedQuery);
    res.json(payload);
  })
);

// 2. Reports Tabs Data
router.get(
  "/reports/:type",
  auth,
  adminOnly,
  validate({ params: reportParamSchema, query: dateRangeQuerySchema }),
  asyncHandler(async (req, res) => {
    const payload = await buildReportPayload(req.params.type, req.validatedQuery);
    res.json(payload);
  })
);

// Streamed Report CSV Export
router.get(
  "/reports/:type/export",
  auth,
  adminOnly,
  validate({ params: reportParamSchema, query: dateRangeQuerySchema }),
  asyncHandler(async (req, res) => {
    const { type } = req.params;
    const { from, to } = req.validatedQuery;
    const { currentStart, currentEnd } = resolveIstRange({ from, to, days: 30 });

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="servigo-report-${type}.csv"`
    );

    if (type === "revenue" || type === "bookings" || type === "quality") {
      res.write("Booking ID,Date,Service,Category,City,Status,Payment Method,Payment Status,Rating,Price (INR)\n");
      const cursor = Booking.find({
        createdAt: { $gte: currentStart, $lte: currentEnd },
      })
        .select("_id date serviceName category address.city location status paymentMethod paymentStatus rating price")
        .sort({ createdAt: -1 })
        .lean()
        .cursor();

      for await (const b of cursor) {
        const line = [
          b._id,
          b.date,
          b.serviceName,
          b.category,
          b.address?.city || b.location || "",
          b.status,
          b.paymentMethod,
          b.paymentStatus,
          b.rating || "",
          b.price,
        ]
          .map(csvCell)
          .join(",");
        res.write(`${line}\n`);
      }
      res.end();
      return;
    }

    const report = await buildReportPayload("technicians", req.validatedQuery);
    res.write("Technician ID,Name,City,Total Jobs,Completed Jobs,Completion %,Avg Rating,Earnings (INR)\n");
    for (const row of report.leaderboard) {
      res.write(
        `${[row.id, row.name, row.city, row.totalJobs, row.completedJobs, `${row.completionPct}%`, row.avgRating ?? "", row.earnings].map(csvCell).join(",")}\n`
      );
    }
    res.end();
  })
);

// 3. Activity Feed (recent bookings, signups, tickets, approvals)
router.get(
  "/activity",
  auth,
  adminOnly,
  validate({
    query: z.object({
      limit: z.coerce.number().int().min(1).max(100).default(25),
    }),
  }),
  asyncHandler(async (req, res) => {
    const lim = Math.min(25, req.validatedQuery.limit);
    const [recentBookings, recentCustomers, recentTickets, recentAudits] =
      await Promise.all([
        Booking.find()
          .select("_id serviceName location price status createdAt updatedAt")
          .sort({ updatedAt: -1 })
          .limit(lim)
          .lean(),
        Customer.find({ role: { $in: ["customer", "user", "technician"] } })
          .select("_id name role isApproved createdAt")
          .sort({ createdAt: -1 })
          .limit(lim)
          .lean(),
        Ticket.find()
          .select("_id title priority status createdAt updatedAt")
          .sort({ updatedAt: -1 })
          .limit(lim)
          .lean(),
        AuditLog.find({ action: { $in: ["provider.approval", "provider.create", "booking.assign"] } })
          .select("_id action entity entityId actorName createdAt")
          .sort({ createdAt: -1 })
          .limit(lim)
          .lean(),
      ]);

    const feed = [
      ...recentBookings.map((b) => ({
        id: `bk-${b._id}`,
        kind: "booking",
        title: `${b.serviceName} (${b.status})`,
        detail: `${b.location} · ₹${b.price}`,
        entityId: String(b._id),
        timestamp: b.updatedAt || b.createdAt,
      })),
      ...recentCustomers.map((u) => ({
        id: `usr-${u._id}`,
        kind: u.role === "technician" ? "technician" : "customer",
        title:
          u.role === "technician"
            ? `Technician ${u.isApproved ? "joined" : "pending approval"}: ${u.name}`
            : `New customer signup: ${u.name}`,
        detail: u.role,
        entityId: String(u._id),
        timestamp: u.createdAt,
      })),
      ...recentTickets.map((t) => ({
        id: `tk-${t._id}`,
        kind: "ticket",
        title: `Ticket: ${t.title}`,
        detail: `${t.priority.toUpperCase()} · ${t.status}`,
        entityId: String(t._id),
        timestamp: t.updatedAt || t.createdAt,
      })),
      ...recentAudits.map((a) => ({
        id: `au-${a._id}`,
        kind: "audit",
        title: `${a.action} by ${a.actorName || "Admin"}`,
        detail: `${a.entity} #${String(a.entityId).slice(-6)}`,
        entityId: a.entityId,
        timestamp: a.createdAt,
      })),
    ]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, req.validatedQuery.limit);

    res.json({ data: feed, total: feed.length });
  })
);

// 4. Paginated Audit Log
router.get(
  "/audit",
  auth,
  adminOnly,
  validate({
    query: paginationQuerySchema.extend({
      entity: z
        .enum(["booking", "service", "product", "provider", "user", "ticket", "staff", "upload"])
        .optional(),
      action: z.string().trim().max(60).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { page, limit, entity, action } = req.validatedQuery;
    const filter = {};
    if (entity) filter.entity = entity;
    if (action) filter.action = action;

    const [data, total] = await Promise.all([
      AuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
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

// 5. Global Bounded Admin Search
router.get(
  "/search",
  auth,
  adminOnly,
  searchLimiter,
  validate({
    query: z.object({
      q: z.string().trim().min(2, "Query must be at least 2 characters").max(80),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { q } = req.validatedQuery;
    const regex = new RegExp(escapeRegex(q), "i");

    const [bookings, customers, technicians, services, tickets] = await Promise.all([
      Booking.find({
        $or: [{ serviceName: regex }, { location: regex }, { category: regex }],
      })
        .select("_id serviceName location status price date")
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      Customer.find({
        role: { $in: ["customer", "user"] },
        $or: [{ name: regex }, { email: regex }, { phone: regex }],
      })
        .select("_id name email phone isBlocked")
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      Customer.find({
        role: "technician",
        $or: [{ name: regex }, { phone: regex }, { "technicianProfile.city": regex }],
      })
        .select("_id name phone technicianProfile.city isApproved")
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      Service.find({
        isDeleted: { $ne: true },
        $or: [{ name: regex }, { category: regex }],
      })
        .select("_id name category price isActive")
        .limit(5)
        .lean(),
      Ticket.find({
        $or: [{ title: regex }, { category: regex }],
      })
        .select("_id title priority status")
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
    ]);

    res.json({
      query: q,
      bookings,
      customers,
      technicians,
      services,
      tickets,
    });
  })
);

module.exports = router;
