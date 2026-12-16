const Booking = require("../models/Booking");
const Customer = require("../models/Customer");
const Service = require("../models/Service");
const Product = require("../models/Product");
const Ticket = require("../models/Ticket");
const { Payment } = require("../models/Payment");
const CashSettlement = require("../models/CashSettlement");
const {
  IST_OFFSET_MS,
  resolveIstRange,
  computePreviousRange,
  getTodayIstDateString,
} = require("../utils/sanitize");

const dashboardCache = new Map();
const inflightDashboard = new Map();

function getCacheTtlMs() {
  return Number(process.env.ADMIN_DASHBOARD_CACHE_TTL_MS ?? 45000);
}

function clearDashboardCache() {
  dashboardCache.clear();
  inflightDashboard.clear();
}

function pctDelta(curr, prev) {
  if (!prev) {
    if (!curr) return 0;
    return 100;
  }
  return Math.round(((curr - prev) / Math.abs(prev)) * 100);
}

function buildDateBuckets(start, end) {
  const startDay = new Date(start.getTime());
  const endTime = end.getTime();
  const totalDays = Math.max(1, Math.ceil((endTime - startDay.getTime() + 1) / 86_400_000));
  const maxDailyBuckets = 365;
  const effectiveStartMs =
    totalDays > maxDailyBuckets
      ? endTime - maxDailyBuckets * 86_400_000 + 1
      : startDay.getTime();
  const stepMs = 86_400_000;
  const buckets = [];
  for (let t = effectiveStartMs; t <= endTime; t += stepMs) {
    const ist = new Date(t + IST_OFFSET_MS);
    buckets.push({
      key: ist.toISOString().slice(0, 10),
      startMs: t,
      endMs: Math.min(endTime, t + stepMs - 1),
    });
  }
  return { buckets, useWeekly: false };
}

async function aggregateBookingWindow(start, end) {
  const [facetRes] = await Booking.aggregate([
    { $match: { createdAt: { $gte: start, $lte: end }, paymentStatus: { $ne: "failed" } } },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              totalBookings: { $sum: 1 },
              completedBookings: {
                $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
              },
              assignedBookings: {
                $sum: { $cond: [{ $eq: ["$status", "assigned"] }, 1, 0] },
              },
              pendingBookings: {
                $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
              },
              cancelledBookings: {
                $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] },
              },
              grossRevenue: {
                $sum: { $cond: [{ $ne: ["$status", "cancelled"] }, "$price", 0] },
              },
              completedValue: {
                $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$price", 0] },
              },
              paidRevenue: {
                $sum: {
                  $cond: [
                    { $and: [{ $ne: ["$status", "cancelled"] }, { $eq: ["$paymentStatus", "paid"] }] },
                    "$price",
                    0,
                  ],
                },
              },
              collectedVerified: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $ne: ["$status", "cancelled"] },
                        { $eq: ["$paymentStatus", "paid"] },
                        { $ne: ["$paymentVerifiedAt", null] },
                      ],
                    },
                    "$price",
                    0,
                  ],
                },
              },
              markedPaidUnverified: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $ne: ["$status", "cancelled"] },
                        { $eq: ["$paymentStatus", "paid"] },
                        { $eq: ["$paymentVerifiedAt", null] },
                      ],
                    },
                    "$price",
                    0,
                  ],
                },
              },
              pendingPaymentRevenue: {
                $sum: {
                  $cond: [
                    { $and: [{ $ne: ["$status", "cancelled"] }, { $eq: ["$paymentStatus", "pending"] }] },
                    "$price",
                    0,
                  ],
                },
              },
              ratedCount: {
                $sum: { $cond: [{ $gt: ["$rating", 0] }, 1, 0] },
              },
              ratingSum: {
                $sum: { $cond: [{ $gt: ["$rating", 0] }, "$rating", 0] },
              },
            },
          },
        ],
        dailySeries: [
          {
            $group: {
              _id: {
                $dateToString: {
                  format: "%Y-%m-%d",
                  date: "$createdAt",
                  timezone: "Asia/Kolkata",
                },
              },
              bookings: { $sum: 1 },
              completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
              assigned: { $sum: { $cond: [{ $eq: ["$status", "assigned"] }, 1, 0] } },
              pending: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
              cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } },
              revenue: { $sum: { $cond: [{ $ne: ["$status", "cancelled"] }, "$price", 0] } },
            },
          },
          { $sort: { _id: 1 } },
        ],
        categories: [
          { $match: { status: { $ne: "cancelled" } } },
          {
            $group: {
              _id: "$category",
              revenue: { $sum: "$price" },
              bookings: { $sum: 1 },
            },
          },
          { $sort: { revenue: -1 } },
          { $limit: 8 },
        ],
        paymentModes: [
          { $match: { status: { $ne: "cancelled" } } },
          {
            $group: {
              _id: "$paymentMethod",
              count: { $sum: 1 },
              revenue: { $sum: "$price" },
            },
          },
        ],
        heatmap: [
          {
            $project: {
              dow: { $dayOfWeek: { date: "$createdAt", timezone: "Asia/Kolkata" } },
              hour: { $hour: { date: "$createdAt", timezone: "Asia/Kolkata" } },
            },
          },
          {
            $group: {
              _id: { dow: "$dow", hour: "$hour" },
              count: { $sum: 1 },
            },
          },
        ],
      },
    },
  ]).option({ maxTimeMS: 5000 });

  const t = facetRes?.totals?.[0] || {
    totalBookings: 0,
    completedBookings: 0,
    assignedBookings: 0,
    pendingBookings: 0,
    cancelledBookings: 0,
    grossRevenue: 0,
    completedValue: 0,
    paidRevenue: 0,
    collectedVerified: 0,
    markedPaidUnverified: 0,
    pendingPaymentRevenue: 0,
    ratedCount: 0,
    ratingSum: 0,
  };

  return {
    totals: t,
    dailySeries: facetRes?.dailySeries || [],
    categories: facetRes?.categories || [],
    paymentModes: facetRes?.paymentModes || [],
    heatmap: facetRes?.heatmap || [],
  };
}

// Single-instance cache + single-flight dedupe (multi-instance deployments require shared Redis cache)
async function buildDashboardPayload({ from, to, compare = true }) {
  const ttl = getCacheTtlMs();
  const cacheKey = `${from || ""}|${to || ""}|${Boolean(compare)}`;
  if (ttl > 0) {
    const cached = dashboardCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < ttl) {
      return cached.data;
    }
  }

  if (inflightDashboard.has(cacheKey)) {
    return inflightDashboard.get(cacheKey);
  }

  const job = computeDashboardPayload({ from, to, compare, ttl, cacheKey }).finally(() => {
    inflightDashboard.delete(cacheKey);
  });
  inflightDashboard.set(cacheKey, job);
  return job;
}

async function computeDashboardPayload({ from, to, compare = true, ttl, cacheKey }) {

  const { currentStart, currentEnd } = resolveIstRange({ from, to, days: 30 });
  const { prevStart, prevEnd } = computePreviousRange(currentStart, currentEnd);
  const todayIst = getTodayIstDateString();

  const [
    currAgg,
    prevAgg,
    newCustomersCurr,
    newCustomersPrev,
    totalCustomers,
    totalServices,
    approvedTechnicians,
    pendingProviders,
    totalTechnicians,
    pendingBookingsAll,
    activeTickets,
    lowStockProducts,
    unassignedToday,
    techRoster,
    todayTechJobs,
  ] = await Promise.all([
    aggregateBookingWindow(currentStart, currentEnd),
    compare ? aggregateBookingWindow(prevStart, prevEnd) : Promise.resolve(null),
    Customer.countDocuments({
      role: { $in: ["customer", "user"] },
      createdAt: { $gte: currentStart, $lte: currentEnd },
    }),
    compare
      ? Customer.countDocuments({
          role: { $in: ["customer", "user"] },
          createdAt: { $gte: prevStart, $lte: prevEnd },
        })
      : Promise.resolve(0),
    Customer.countDocuments({ role: { $in: ["customer", "user"] } }),
    Service.countDocuments({ isDeleted: { $ne: true }, isActive: true }),
    Customer.countDocuments({ role: "technician", isApproved: true, isBlocked: false }),
    Customer.countDocuments({ role: "technician", isApproved: false }),
    Customer.countDocuments({ role: "technician" }),
    Booking.countDocuments({ status: "pending", paymentStatus: { $ne: "failed" } }),
    Ticket.countDocuments({ status: { $in: ["open", "in_progress"] } }),
    Product.countDocuments({ isDeleted: { $ne: true }, stock: { $lte: 5 } }),
    Booking.find({ status: "pending", paymentStatus: { $ne: "failed" } })
      .select("serviceName category location date time price createdAt")
      .sort({ createdAt: -1 })
      .limit(8)
      .lean(),
    Customer.find({ role: "technician", isApproved: true, isBlocked: false })
      .select("name technicianProfile.city technicianProfile.availability")
      .limit(25)
      .lean(),
    Booking.aggregate([
      {
        $match: {
          technician: { $ne: null },
          status: { $in: ["assigned", "completed"] },
          $or: [{ date: todayIst }, { status: "assigned" }],
        },
      },
      { $group: { _id: "$technician", jobs: { $sum: 1 } } },
    ]).option({ maxTimeMS: 5000 }),
  ]);

  const ct = currAgg.totals;
  const pt = prevAgg?.totals || {
    totalBookings: 0,
    completedBookings: 0,
    grossRevenue: 0,
  };

  const nonCancelCurr = Math.max(0, ct.totalBookings - ct.cancelledBookings);
  const nonCancelPrev = Math.max(0, pt.totalBookings - pt.cancelledBookings);
  const aovCurr = nonCancelCurr > 0 ? Math.round(ct.grossRevenue / nonCancelCurr) : 0;
  const aovPrev = nonCancelPrev > 0 ? Math.round(pt.grossRevenue / nonCancelPrev) : 0;

  const compRateCurr = ct.totalBookings > 0 ? Math.round((ct.completedBookings / ct.totalBookings) * 100) : 0;
  const compRatePrev = pt.totalBookings > 0 ? Math.round((pt.completedBookings / pt.totalBookings) * 100) : 0;

  // Map daily series into aligned time-series points
  const currDayMap = new Map(currAgg.dailySeries.map((d) => [d._id, d]));
  const prevDayMap = new Map((prevAgg?.dailySeries || []).map((d) => [d._id, d]));
  const { buckets } = buildDateBuckets(currentStart, currentEnd);
  const offsetDays = Math.max(1, Math.round((currentStart.getTime() - prevStart.getTime()) / 86_400_000));

  const timeSeries = buckets.map((b) => {
    const startIst = new Date(b.startMs + IST_OFFSET_MS);
    let rev = 0;
    let bks = 0;
    let prevRev = 0;
    let prevBks = 0;

    for (let t = b.startMs; t <= b.endMs; t += 86_400_000) {
      const k = new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
      const hit = currDayMap.get(k);
      if (hit) {
        rev += hit.revenue;
        bks += hit.bookings;
      }
      if (compare) {
        const pk = new Date(t - offsetDays * 86_400_000 + IST_OFFSET_MS).toISOString().slice(0, 10);
        const phit = prevDayMap.get(pk);
        if (phit) {
          prevRev += phit.revenue;
          prevBks += phit.bookings;
        }
      }
    }
    return {
      date: startIst.toISOString().slice(0, 10),
      revenue: rev,
      bookings: bks,
      prevRevenue: prevRev,
      prevBookings: prevBks,
    };
  });

  const catRevSum = currAgg.categories.reduce((s, c) => s + (c.revenue || 0), 0);
  const topCategories = currAgg.categories.map((c) => ({
    category: c._id || "general",
    revenue: c.revenue || 0,
    bookings: c.bookings || 0,
    sharePct: catRevSum > 0 ? Math.round((c.revenue / catRevSum) * 100) : 0,
  }));

  const workloadMap = new Map(todayTechJobs.map((j) => [String(j._id), j.jobs]));
  const technicianWorkload = techRoster
    .map((tech) => {
      const avVals = Object.values(tech.technicianProfile?.availability || {});
      return {
        id: String(tech._id),
        name: tech.name,
        city: tech.technicianProfile?.city || "",
        jobs: workloadMap.get(String(tech._id)) || 0,
        available: avVals.length === 0 || avVals.some(Boolean),
      };
    })
    .sort((a, b) => b.jobs - a.jobs)
    .slice(0, 10);

  const payload = {
    range: {
      from: currentStart.toISOString(),
      to: currentEnd.toISOString(),
      timezone: "Asia/Kolkata",
      compare: Boolean(compare),
    },
    totals: {
      bookings: ct.totalBookings,
      revenue: ct.grossRevenue,
      completedValue: ct.completedValue || 0,
      collectedVerified: ct.collectedVerified || 0,
      markedPaidUnverified: ct.markedPaidUnverified || 0,
      paidRevenue: ct.paidRevenue,
      pendingRevenue: ct.pendingPaymentRevenue,
      completed: ct.completedBookings,
      assigned: ct.assignedBookings,
      pending: ct.pendingBookings,
      cancelled: ct.cancelledBookings,
      completionRate: compRateCurr,
      avgOrderValue: aovCurr,
      newCustomers: newCustomersCurr,
      totalCustomers,
      activeServices: totalServices,
      approvedTechnicians,
      totalTechnicians,
    },
    previous: compare
      ? {
          bookings: pt.totalBookings,
          revenue: pt.grossRevenue,
          completed: pt.completedBookings,
          completionRate: compRatePrev,
          avgOrderValue: aovPrev,
          newCustomers: newCustomersPrev,
        }
      : null,
    deltas: compare
      ? {
          bookingsPct: pctDelta(ct.totalBookings, pt.totalBookings),
          revenuePct: pctDelta(ct.grossRevenue, pt.grossRevenue),
          completionRatePct: pctDelta(compRateCurr, compRatePrev),
          aovPct: pctDelta(aovCurr, aovPrev),
          newCustomersPct: pctDelta(newCustomersCurr, newCustomersPrev),
        }
      : null,
    timeSeries,
    statusBreakdown: {
      pending: ct.pendingBookings,
      assigned: ct.assignedBookings,
      completed: ct.completedBookings,
      cancelled: ct.cancelledBookings,
    },
    funnel: {
      placed: ct.totalBookings,
      assigned: ct.assignedBookings + ct.completedBookings,
      completed: ct.completedBookings,
      cancelled: ct.cancelledBookings,
    },
    topCategories,
    paymentSplit: currAgg.paymentModes.map((m) => ({
      method: m._id || "upi",
      count: m.count,
      revenue: m.revenue,
    })),
    needsAttention: {
      pendingBookings: pendingBookingsAll,
      pendingProviders,
      activeTickets,
      lowStockProducts,
    },
    unassignedToday,
    technicianWorkload,
    demandHeatmap: currAgg.heatmap.map((h) => ({
      dayOfWeek: h._id.dow,
      hour: h._id.hour,
      count: h.count,
    })),
  };

  // Enrich with integer-paise Payment ledger & CashSettlement metrics (zero extra Booking.aggregate calls)
  const [ledgerAgg, techCashAgg, techSettledAgg] = await Promise.all([
    Payment.aggregate([
      {
        $match: {
          createdAt: { $gte: currentStart, $lte: currentEnd },
          status: { $in: ["succeeded", "partially_refunded", "refund_pending", "refunded"] },
        },
      },
      {
        $lookup: {
          from: "bookings",
          localField: "booking",
          foreignField: "_id",
          as: "bk",
        },
      },
      { $unwind: { path: "$bk", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          amountPaise: 1,
          status: 1,
          bkPaymentStatus: "$bk.paymentStatus",
          bkPaymentState: "$bk.paymentState",
          refundedPaise: {
            $sum: {
              $map: {
                input: {
                  $filter: {
                    input: { $ifNull: ["$refunds", []] },
                    as: "r",
                    cond: { $ne: ["$$r.status", "failed"] },
                  },
                },
                as: "rr",
                in: "$$rr.amountPaise",
              },
            },
          },
        },
      },
      {
        $group: {
          _id: null,
          totalRefundedPaise: { $sum: "$refundedPaise" },
          // Payments not already reflected in ct.collectedVerified (e.g. partially_paid bookings)
          partialPaidPaise: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ["$bkPaymentStatus", "paid"] },
                    { $in: ["$status", ["succeeded", "partially_refunded"]] },
                  ],
                },
                { $subtract: ["$amountPaise", "$refundedPaise"] },
                0,
              ],
            },
          },
          // Refunds still reflected as gross paid on the Booking doc (partially_refunded bookings)
          paidBookingRefundedPaise: {
            $sum: {
              $cond: [{ $eq: ["$bkPaymentStatus", "paid"] }, "$refundedPaise", 0],
            },
          },
        },
      },
    ]).option({ maxTimeMS: 5000 }),
    Payment.aggregate([
      {
        $match: {
          method: "cash",
          collectedByRole: "technician",
          status: { $in: ["succeeded", "partially_refunded", "refund_pending"] },
        },
      },
      { $group: { _id: null, totalPaise: { $sum: "$amountPaise" } } },
    ]).option({ maxTimeMS: 5000 }),
    CashSettlement.aggregate([
      { $group: { _id: null, totalPaise: { $sum: "$amountPaise" } } },
    ]).option({ maxTimeMS: 5000 }),
  ]);

  const la = ledgerAgg[0] || {
    totalRefundedPaise: 0,
    partialPaidPaise: 0,
    paidBookingRefundedPaise: 0,
  };
  const partialInr = Math.round((la.partialPaidPaise || 0) / 100);
  const refundedOnPaidInr = Math.round((la.paidBookingRefundedPaise || 0) / 100);
  const refundedInr = Math.round((la.totalRefundedPaise || 0) / 100);
  const baseCollected = Number(payload.totals?.collectedVerified || 0);
  const finalCollected = Math.max(0, baseCollected + partialInr - refundedOnPaidInr);
  const basePending = Number(payload.totals?.pendingRevenue || 0);
  const finalPending = Math.max(0, basePending - partialInr);
  const cashInHandInr = Math.round(
    ((techCashAgg[0]?.totalPaise || 0) - (techSettledAgg[0]?.totalPaise || 0)) / 100
  );

  if (payload.totals) {
    payload.totals.collectedVerified = finalCollected;
    payload.totals.paidRevenue = finalCollected;
    payload.totals.pendingDues = finalPending;
    payload.totals.pendingRevenue = finalPending;
    payload.totals.refundedRevenue = refundedInr;
    payload.totals.cashWithTechnicians = cashInHandInr;
  }

  if (ttl > 0) {
    dashboardCache.set(cacheKey, { ts: Date.now(), data: payload });
  }
  return payload;
}

async function buildReportPayload(type, { from, to, compare = true }) {
  const { currentStart, currentEnd } = resolveIstRange({ from, to, days: 30 });
  const matchWindow = { createdAt: { $gte: currentStart, $lte: currentEnd } };

  if (type === "revenue") {
    const dash = await buildDashboardPayload({ from, to, compare });
    const topServices = await Booking.aggregate([
      { $match: { ...matchWindow, status: { $ne: "cancelled" } } },
      {
        $group: {
          _id: "$serviceName",
          orders: { $sum: 1 },
          revenue: { $sum: "$price" },
        },
      },
      { $sort: { revenue: -1 } },
      { $limit: 10 },
    ]).option({ maxTimeMS: 5000 });

    return {
      type,
      range: dash.range,
      summary: {
        grossRevenue: dash.totals.revenue,
        completedValue: dash.totals.completedValue,
        collectedVerified: dash.totals.collectedVerified,
        markedPaidUnverified: dash.totals.markedPaidUnverified,
        paidRevenue: dash.totals.paidRevenue,
        pendingRevenue: dash.totals.pendingRevenue,
        pendingDues: dash.totals.pendingDues,
        cashWithTechnicians: dash.totals.cashWithTechnicians,
        refundedRevenue: dash.totals.refundedRevenue,
        avgOrderValue: dash.totals.avgOrderValue,
      },
      series: dash.timeSeries,
      byCategory: dash.topCategories,
      paymentSplit: dash.paymentSplit,
      topServices: topServices.map((s) => ({
        name: s._id,
        orders: s.orders,
        revenue: s.revenue,
      })),
    };
  }

  if (type === "bookings") {
    const [agg, busiestAreas] = await Promise.all([
      aggregateBookingWindow(currentStart, currentEnd),
      Booking.aggregate([
        { $match: matchWindow },
        {
          $group: {
            _id: {
              $cond: [
                { $gt: [{ $strLenCP: { $ifNull: ["$address.city", ""] } }, 0] },
                "$address.city",
                "$location",
              ],
            },
            orders: { $sum: 1 },
            revenue: { $sum: { $cond: [{ $ne: ["$status", "cancelled"] }, "$price", 0] } },
          },
        },
        { $sort: { orders: -1 } },
        { $limit: 10 },
      ]).option({ maxTimeMS: 5000 }),
    ]);

    const { buckets } = buildDateBuckets(currentStart, currentEnd);
    const dayMap = new Map(agg.dailySeries.map((d) => [d._id, d]));

    return {
      type,
      range: { from: currentStart.toISOString(), to: currentEnd.toISOString(), timezone: "Asia/Kolkata" },
      summary: agg.totals,
      dailyStatusSeries: buckets.map((b) => {
        const d = dayMap.get(b.key);
        const bookings = d?.bookings || 0;
        const cancelled = d?.cancelled || 0;
        return {
          date: b.key,
          completed: d?.completed || 0,
          assigned: d?.assigned || 0,
          pending: d?.pending || 0,
          cancelled,
          cancellationPct: bookings > 0 ? Math.round((cancelled / bookings) * 100) : 0,
        };
      }),
      busiestAreas: busiestAreas.map((a) => ({
        area: a._id || "Unknown",
        orders: a.orders,
        revenue: a.revenue,
      })),
    };
  }

  if (type === "quality") {
    const [agg, ticketStats] = await Promise.all([
      aggregateBookingWindow(currentStart, currentEnd),
      Ticket.aggregate([
        { $match: matchWindow },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]).option({ maxTimeMS: 5000 }),
    ]);

    const avgRating =
      agg.totals.ratedCount > 0
        ? Number((agg.totals.ratingSum / agg.totals.ratedCount).toFixed(2))
        : null;
    const { buckets } = buildDateBuckets(currentStart, currentEnd);
    const dayMap = new Map(agg.dailySeries.map((d) => [d._id, d]));

    return {
      type,
      range: { from: currentStart.toISOString(), to: currentEnd.toISOString(), timezone: "Asia/Kolkata" },
      summary: {
        completionRate:
          agg.totals.totalBookings > 0
            ? Math.round((agg.totals.completedBookings / agg.totals.totalBookings) * 100)
            : 0,
        avgRating,
        ratedCount: agg.totals.ratedCount,
      },
      completionSeries: buckets.map((b) => {
        const d = dayMap.get(b.key);
        const bookings = d?.bookings || 0;
        const completed = d?.completed || 0;
        return {
          date: b.key,
          completionPct: bookings > 0 ? Math.round((completed / bookings) * 100) : 0,
        };
      }),
      ticketsByStatus: ticketStats.map((t) => ({ status: t._id, count: t.count })),
    };
  }

  // technicians
  const [techs, techAgg] = await Promise.all([
    Customer.find({ role: "technician" })
      .select("name technicianProfile.city isApproved isBlocked")
      .limit(100)
      .lean(),
    Booking.aggregate([
      { $match: { ...matchWindow, technician: { $ne: null } } },
      {
        $group: {
          _id: "$technician",
          totalJobs: { $sum: 1 },
          completedJobs: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
          earnings: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$price", 0] } },
          ratingSum: { $sum: { $cond: [{ $gt: ["$rating", 0] }, "$rating", 0] } },
          ratedCount: { $sum: { $cond: [{ $gt: ["$rating", 0] }, 1, 0] } },
        },
      },
    ]).option({ maxTimeMS: 5000 }),
  ]);

  const byId = new Map(techAgg.map((t) => [String(t._id), t]));
  const leaderboard = techs
    .map((tech) => {
      const s = byId.get(String(tech._id)) || {
        totalJobs: 0,
        completedJobs: 0,
        earnings: 0,
        ratingSum: 0,
        ratedCount: 0,
      };
      return {
        id: String(tech._id),
        name: tech.name,
        city: tech.technicianProfile?.city || "",
        isApproved: tech.isApproved,
        isBlocked: tech.isBlocked,
        totalJobs: s.totalJobs,
        completedJobs: s.completedJobs,
        completionPct: s.totalJobs > 0 ? Math.round((s.completedJobs / s.totalJobs) * 100) : 0,
        avgRating: s.ratedCount > 0 ? Number((s.ratingSum / s.ratedCount).toFixed(1)) : null,
        earnings: s.earnings,
      };
    })
    .sort((a, b) => b.earnings - a.earnings || b.completedJobs - a.completedJobs);

  return {
    type: "technicians",
    range: { from: currentStart.toISOString(), to: currentEnd.toISOString(), timezone: "Asia/Kolkata" },
    leaderboard,
  };
}

module.exports = {
  buildDashboardPayload,
  buildReportPayload,
  clearDashboardCache,
};
