const express = require("express");
const { z } = require("zod");
const Notification = require("../models/Notification");
const auth = require("../middleware/auth");
const { AppError, asyncHandler } = require("../middleware/resilience");
const { validate, objectIdSchema, paginationQuerySchema } = require("../middleware/validate");

const router = express.Router();

const idParamSchema = z.object({ id: objectIdSchema });
const listQuerySchema = paginationQuerySchema.extend({
  unread: z.enum(["true", "false"]).optional(),
});

// Legacy list endpoint (kept for backward compatibility)
router.get(
  "/notifications/me",
  auth,
  asyncHandler(async (req, res) => {
    const notifications = await Notification.find({ recipient: req.user.id })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    res.json(notifications);
  })
);

// Standardized paginated notifications endpoint
router.get(
  "/notifications",
  auth,
  validate({ query: listQuerySchema }),
  asyncHandler(async (req, res) => {
    const { page = 1, limit = 25, unread } = req.validatedQuery;
    const filter = { recipient: req.user.id };
    if (unread === "true") filter.isRead = false;
    if (unread === "false") filter.isRead = true;

    const [data, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ recipient: req.user.id, isRead: false }),
    ]);

    res.json({
      data,
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      unreadCount,
    });
  })
);

router.get(
  "/notifications/unread-count",
  auth,
  asyncHandler(async (req, res) => {
    const count = await Notification.countDocuments({
      recipient: req.user.id,
      isRead: false,
    });
    res.json({ count });
  })
);

router.patch(
  "/notifications/read-all",
  auth,
  asyncHandler(async (req, res) => {
    const result = await Notification.updateMany(
      { recipient: req.user.id, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    res.json({
      message: "All notifications marked as read",
      updatedCount: result.modifiedCount || 0,
    });
  })
);

router.patch(
  "/notifications/:id/read",
  auth,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.user.id },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true }
    );

    if (!notification) {
      throw new AppError(404, "NOTIFICATION_NOT_FOUND", "Notification not found");
    }

    res.json({ message: "Notification marked as read", notification });
  })
);

module.exports = router;
