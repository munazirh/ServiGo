const { Customer, Booking, Service, asyncHandler, router, adminOnly } = require("./shared");

// ------------------ Analytics (Legacy + Admin Only) ------------------
router.get(
  "/analytics",
  adminOnly,
  asyncHandler(async (_req, res) => {
    const [
      totalServices,
      totalBookings,
      totalCustomers,
      totalTechnicians,
      pendingProviders,
      pendingBookings,
      assignedBookings,
      completedBookings,
      blockedUsers,
      revenueSummary,
    ] = await Promise.all([
      Service.countDocuments({ isDeleted: { $ne: true } }),
      Booking.countDocuments(),
      Customer.countDocuments({ role: { $in: ["customer", "user"] } }),
      Customer.countDocuments({ role: "technician" }),
      Customer.countDocuments({ role: "technician", isApproved: false }),
      Booking.countDocuments({ status: "pending" }),
      Booking.countDocuments({ status: "assigned" }),
      Booking.countDocuments({ status: "completed" }),
      Customer.countDocuments({ isBlocked: true }),
      Booking.aggregate([
        { $match: { paymentStatus: "paid", status: { $ne: "cancelled" } } },
        { $group: { _id: null, totalRevenue: { $sum: "$price" } } },
      ]).option({ maxTimeMS: 5000 }),
    ]);

    res.json({
      totalServices,
      totalBookings,
      totalCustomers,
      totalTechnicians,
      pendingProviders,
      pendingBookings,
      assignedBookings,
      completedBookings,
      blockedUsers,
      totalRevenue: revenueSummary[0]?.totalRevenue || 0,
    });
  })
);
