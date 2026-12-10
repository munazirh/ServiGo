const express = require("express");
const { z } = require("zod");
const Notification = require("../models/Notification");
const auth = require("../middleware/auth");
const { AppError, asyncHandler } = require("../middleware/resilience");
const { validate, objectIdSchema } = require("../middleware/validate");

const router = express.Router();

const idParamSchema = z.object({ id: objectIdSchema });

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

router.patch(
  "/notifications/:id/read",
  auth,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.user.id },
      { $set: { isRead: true } },
      { new: true }
    );

    if (!notification) {
      throw new AppError(404, "NOTIFICATION_NOT_FOUND", "Notification not found");
    }

    res.json({ message: "Notification marked as read", notification });
  })
);

module.exports = router;
