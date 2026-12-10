const express = require("express");
const Service = require("../models/Service");
const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { asyncHandler, AppError } = require("../middleware/resilience");

const router = express.Router();

// Public service listing for customer panel (excludes soft-deleted and inactive services).
router.get(
  "/services",
  asyncHandler(async (req, res) => {
    const category = req.query.category;
    const query = { isDeleted: { $ne: true }, isActive: true };
    if (category && category !== "all" && typeof category === "string") {
      query.category = category.trim().toLowerCase();
    }

    const services = await Service.find(query)
      .sort({ createdAt: -1, name: 1 })
      .limit(200)
      .lean();
    res.json(services);
  })
);

// Protected seed endpoint (Admin only).
router.post(
  "/services/seed",
  auth,
  requireRole("admin"),
  asyncHandler(async (_req, res) => {
    const existing = await Service.countDocuments({ isDeleted: { $ne: true } });
    if (existing > 0) {
      throw new AppError(400, "ALREADY_SEEDED", "Services already seeded");
    }

    const sampleServices = [
      {
        name: "AC Repair",
        description: "Cooling issue, gas refill check, fan/compressor troubleshooting.",
        price: 599,
        category: "ac",
        etaMinutes: 90,
      },
      {
        name: "AC General Service",
        description: "Indoor + outdoor cleaning, filter wash, performance inspection.",
        price: 499,
        category: "ac",
        etaMinutes: 75,
      },
      {
        name: "Fridge Repair",
        description: "No cooling, leakage, thermostat, compressor and wiring diagnosis.",
        price: 549,
        category: "fridge",
        etaMinutes: 80,
      },
      {
        name: "Fridge Deep Service",
        description: "Condenser cleaning, drain cleaning, door seal and airflow check.",
        price: 449,
        category: "fridge",
        etaMinutes: 60,
      },
      {
        name: "Geyser Repair",
        description: "Heating, thermostat, pressure valve and electrical safety checks.",
        price: 499,
        category: "geyser",
        etaMinutes: 70,
      },
      {
        name: "Geyser Installation",
        description: "Safe wall mounting, plumbing connection, wiring and test run.",
        price: 699,
        category: "geyser",
        etaMinutes: 100,
      },
    ];

    await Service.insertMany(sampleServices);
    res.status(201).json({ message: "Service seed completed" });
  })
);

module.exports = router;
