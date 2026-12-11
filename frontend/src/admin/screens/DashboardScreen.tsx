import { useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Icon } from "../../components/Icons";
import type {
  AdminAnalytics,
  AuthUser,
  BookingItem,
  ProductItem,
  ServiceItem,
  TicketItem,
} from "../../types";
import { formatBookingStatus } from "../../utils/catalog";
import { AdminPageHeader } from "../components/AdminShell";
import { ChartCard } from "../components/ChartCard";
import { SectionErrorBoundary } from "../components/ErrorBoundary";
import { SelectInput } from "../components/FormControls";
import type { BackendDashboardPayload } from "../services/adminApiClient";
import type {
  ActivityEvent,
  AdminNavParams,
  AdminRoute,
  DateRangeState,
} from "../types";
import {
  buildDailyRangeDays,
  computeDeltaPct,
  exportRowsToCsv,
  formatAbsoluteTime,
  formatDayAxisLabel,
  formatINRCompact,
  formatINRFull,
  formatRelativeTime,
  isWithinWindow,
  parseItemDate,
  resolveDateWindow,
  toLocalDateKey,
} from "../utils/format";

interface DashboardScreenProps {
  analytics: AdminAnalytics | null;
  serverDashboard?: BackendDashboardPayload | null;
  bookings: BookingItem[];
  services: ServiceItem[];
  providers: AuthUser[];
  users: AuthUser[];
  products: ProductItem[];
  tickets: TicketItem[];
  dateRange: DateRangeState;
  loading?: boolean;
  onNavigate: (route: AdminRoute, params?: AdminNavParams) => void;
  onQuickAssign: (bookingId: string, technicianId: string) => Promise<void>;
}

/** Smooth count-up strictly on initial dashboard mount (disabled on refetches & reduced-motion). */
function useCountUpOnce(target: number) {
  const [display, setDisplay] = useState(target);
  const animatedOnceRef = useRef(false);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (animatedOnceRef.current || reduced || target <= 0) {
      setDisplay(target);
      return;
    }
    animatedOnceRef.current = true;
    const duration = 360;
    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(target * eased));
      if (progress < 1) {
        raf = window.requestAnimationFrame(tick);
      } else {
        setDisplay(target);
      }
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [target]);

  return display;
}

function deltaFromPct(rawPct: number): {
  pct: number;
  direction: "up" | "down" | "flat";
  label: string;
} {
  const rounded = Math.round(rawPct);
  if (rounded === 0) return { pct: 0, direction: "flat", label: "0% vs prev" };
  return {
    pct: Math.abs(rounded),
    direction: rounded > 0 ? "up" : "down",
    label: `${rounded > 0 ? "+" : "-"}${Math.abs(rounded)}% vs prev`,
  };
}

function MiniSparkline({
  values,
  currentTotal,
  stroke,
  gradId,
}: {
  values: number[];
  currentTotal: number;
  stroke: string;
  gradId: string;
}) {
  const hasSeriesSignal = values.some((v) => v > 0);
  if (!hasSeriesSignal && currentTotal <= 0) {
    return <div className="adm-spark-empty" aria-hidden="true" />;
  }

  const normalized =
    hasSeriesSignal && values.length >= 2
      ? values
      : [0, Math.max(1, Math.round(currentTotal * 0.45)), Math.max(1, currentTotal)];

  const chartData = normalized.map((v, idx) => ({ idx, v }));

  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
      <AreaChart data={chartData} margin={{ top: 4, right: 2, bottom: 4, left: 2 }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={stroke} stopOpacity={0.28} />
            <stop offset="95%" stopColor={stroke} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <YAxis
          hide
          domain={[0, (max: number) => (max > 0 ? Math.ceil(max * 1.15) : 1)]}
        />
        <Area
          type="monotone"
          dataKey="v"
          stroke={stroke}
          strokeWidth={2}
          fill={`url(#${gradId})`}
          dot={false}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number;
  dataKey?: string;
  color?: string;
}

function ChartTooltipBox({
  active,
  payload,
  label,
  isMoney,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  label?: string;
  isMoney?: boolean;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="adm-chart-tooltip">
      {label && <div className="adm-tt-label">{label}</div>}
      {payload.map((entry, idx) => (
        <div className="adm-tt-row" key={`${entry.dataKey || idx}`}>
          <span className="adm-tt-name">{entry.name}:</span>
          <strong className="tnum">
            {isMoney
              ? formatINRFull(Number(entry.value || 0))
              : Number(entry.value || 0).toLocaleString("en-IN")}
          </strong>
        </div>
      ))}
    </div>
  );
}

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const HOUR_SLOTS = [
  { label: "8 AM", rangeLabel: "8:00 AM – 9:00 AM", hour: 8 },
  { label: "9 AM", rangeLabel: "9:00 AM – 10:00 AM", hour: 9 },
  { label: "10 AM", rangeLabel: "10:00 AM – 11:00 AM", hour: 10 },
  { label: "11 AM", rangeLabel: "11:00 AM – 12:00 PM", hour: 11 },
  { label: "12 PM", rangeLabel: "12:00 PM – 1:00 PM", hour: 12 },
  { label: "1 PM", rangeLabel: "1:00 PM – 2:00 PM", hour: 13 },
  { label: "2 PM", rangeLabel: "2:00 PM – 3:00 PM", hour: 14 },
  { label: "3 PM", rangeLabel: "3:00 PM – 4:00 PM", hour: 15 },
  { label: "4 PM", rangeLabel: "4:00 PM – 5:00 PM", hour: 16 },
  { label: "5 PM", rangeLabel: "5:00 PM – 6:00 PM", hour: 17 },
  { label: "6 PM", rangeLabel: "6:00 PM – 7:00 PM", hour: 18 },
  { label: "7 PM", rangeLabel: "7:00 PM – 8:00 PM", hour: 19 },
  { label: "8 PM", rangeLabel: "8:00 PM – 9:00 PM", hour: 20 },
  { label: "9 PM", rangeLabel: "9:00 PM – 10:00 PM", hour: 21 },
];

const STATUS_DONUT_META: Record<
  string,
  { label: string; fill: string; chipClass: string }
> = {
  completed: { label: "Completed", fill: "#0a6c5b", chipClass: "tone-green" },
  assigned: { label: "Assigned", fill: "#0e7490", chipClass: "tone-teal" },
  pending: { label: "Pending", fill: "#d97706", chipClass: "tone-amber" },
  cancelled: { label: "Cancelled", fill: "#ee7b42", chipClass: "tone-orange" },
};

function parseBookingHour(timeStr?: string, createdAt?: string): number {
  if (timeStr) {
    const match = timeStr.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
    if (match) {
      let hr = Number(match[1]);
      const mer = match[3]?.toUpperCase();
      if (mer === "PM" && hr < 12) hr += 12;
      if (mer === "AM" && hr === 12) hr = 0;
      if (hr >= 0 && hr <= 23) return hr;
    }
  }
  if (createdAt) {
    const d = new Date(createdAt);
    if (!Number.isNaN(d.getTime())) return d.getHours();
  }
  return 11;
}

export function DashboardScreen({
  analytics,
  serverDashboard = null,
  bookings,
  services,
  providers,
  users,
  products,
  tickets,
  dateRange,
  loading = false,
  onNavigate,
  onQuickAssign,
}: DashboardScreenProps) {
  const [heroMetric, setHeroMetric] = useState<"revenue" | "bookings">("revenue");
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [selectedHeatCell, setSelectedHeatCell] = useState<{
    day: string;
    rangeLabel: string;
    count: number;
  } | null>(null);

  const windowInfo = useMemo(() => resolveDateWindow(dateRange), [dateRange]);

  const { currentBookings, prevBookings } = useMemo(() => {
    const curr: BookingItem[] = [];
    const prev: BookingItem[] = [];
    for (const b of bookings) {
      const d = parseItemDate(b.date, b.createdAt);
      if (isWithinWindow(d, windowInfo.currentStart, windowInfo.currentEnd)) {
        curr.push(b);
      } else if (isWithinWindow(d, windowInfo.prevStart, windowInfo.prevEnd)) {
        prev.push(b);
      }
    }
    return { currentBookings: curr, prevBookings: prev };
  }, [bookings, windowInfo]);

  // Row 1: Needs Attention counts (always live operational totals)
  const attentionChips = useMemo(() => {
    const pendingBookings = bookings.filter((b) => b.status === "pending").length;
    const pendingProviders = providers.filter((p) => p.isApproved === false).length;
    const activeTickets = tickets.filter(
      (t) => t.status === "open" || t.status === "in_progress"
    ).length;
    const lowStockProducts = products.filter((p) => (p.stock ?? 0) <= 5).length;

    const items: {
      id: string;
      label: string;
      count: number;
      tone: "warn" | "amber" | "teal" | "slate";
      route: AdminRoute;
      params?: AdminNavParams;
    }[] = [
      {
        id: "pending-bookings",
        label: "pending bookings",
        count: pendingBookings,
        tone: "warn",
        route: "bookings",
        params: { status: "pending" },
      },
      {
        id: "pending-providers",
        label: "pending technicians",
        count: pendingProviders,
        tone: "amber",
        route: "technicians",
        params: { status: "pending" },
      },
      {
        id: "active-tickets",
        label: "active tickets",
        count: activeTickets,
        tone: "teal",
        route: "tickets",
        params: { status: "open" },
      },
      {
        id: "low-stock",
        label: "low-stock products",
        count: lowStockProducts,
        tone: "slate",
        route: "products",
        params: { status: "low-stock" },
      },
    ];
    return items.filter((item) => item.count > 0);
  }, [bookings, providers, tickets, products]);

  // Hero timeseries (strictly daily 1-day buckets across entire selected range)
  const heroSeries = useMemo(() => {
    if (serverDashboard?.timeSeries && serverDashboard.timeSeries.length > 0) {
      return serverDashboard.timeSeries.map((pt) => ({
        label: formatDayAxisLabel(pt.date),
        currentRevenue: pt.revenue,
        prevRevenue: pt.prevRevenue,
        currentBookings: pt.bookings,
        prevBookings: pt.prevBookings,
      }));
    }

    const days = buildDailyRangeDays(windowInfo.currentStart, windowInfo.currentEnd);
    const currMap = new Map<string, { rev: number; cnt: number }>();
    for (const b of currentBookings) {
      const d = parseItemDate(b.date, b.createdAt);
      if (!d) continue;
      const k = toLocalDateKey(d);
      const prev = currMap.get(k) || { rev: 0, cnt: 0 };
      prev.cnt += 1;
      if (b.status !== "cancelled") prev.rev += Number(b.price || 0);
      currMap.set(k, prev);
    }

    const offsetMs = windowInfo.currentStart.getTime() - windowInfo.prevStart.getTime();
    const prevMap = new Map<string, { rev: number; cnt: number }>();
    for (const b of prevBookings) {
      const d = parseItemDate(b.date, b.createdAt);
      if (!d) continue;
      const shifted = new Date(d.getTime() + offsetMs);
      const k = toLocalDateKey(shifted);
      const prev = prevMap.get(k) || { rev: 0, cnt: 0 };
      prev.cnt += 1;
      if (b.status !== "cancelled") prev.rev += Number(b.price || 0);
      prevMap.set(k, prev);
    }

    return days.map((day) => {
      const c = currMap.get(day.key);
      const p = prevMap.get(day.key);
      return {
        label: day.label,
        currentRevenue: c?.rev || 0,
        prevRevenue: p?.rev || 0,
        currentBookings: c?.cnt || 0,
        prevBookings: p?.cnt || 0,
      };
    });
  }, [serverDashboard, currentBookings, prevBookings, windowInfo]);

  // Core KPI metrics for Row 2 & Row 3
  const metrics = useMemo(() => {
    const revCurr = currentBookings
      .filter((b) => b.status !== "cancelled")
      .reduce((s, b) => s + Number(b.price || 0), 0);
    const revPrev = prevBookings
      .filter((b) => b.status !== "cancelled")
      .reduce((s, b) => s + Number(b.price || 0), 0);

    const cntCurr = currentBookings.length;
    const cntPrev = prevBookings.length;

    const completedCurr = currentBookings.filter((b) => b.status === "completed").length;
    const completedPrev = prevBookings.filter((b) => b.status === "completed").length;
    const completionRateCurr = cntCurr > 0 ? Math.round((completedCurr / cntCurr) * 100) : 0;
    const completionRatePrev = cntPrev > 0 ? Math.round((completedPrev / cntPrev) * 100) : 0;

    const nonCancelCurr = currentBookings.filter((b) => b.status !== "cancelled").length;
    const nonCancelPrev = prevBookings.filter((b) => b.status !== "cancelled").length;
    const aovCurr = nonCancelCurr > 0 ? Math.round(revCurr / nonCancelCurr) : 0;
    const aovPrev = nonCancelPrev > 0 ? Math.round(revPrev / nonCancelPrev) : 0;

    // Customers inside window (by user.createdAt when available, or distinct booking customers)
    const usersWithCreated = users.filter((u) => {
      const r = String(u.role || "").toLowerCase();
      return (r === "customer" || r === "user") && Boolean((u as AuthUser & { createdAt?: string }).createdAt);
    });
    let newCustCurr = 0;
    let newCustPrev = 0;
    if (usersWithCreated.length > 0) {
      for (const u of usersWithCreated) {
        const d = parseItemDate(undefined, (u as AuthUser & { createdAt?: string }).createdAt);
        if (isWithinWindow(d, windowInfo.currentStart, windowInfo.currentEnd)) newCustCurr += 1;
        else if (isWithinWindow(d, windowInfo.prevStart, windowInfo.prevEnd)) newCustPrev += 1;
      }
    } else {
      const cSet = new Set<string>();
      const pSet = new Set<string>();
      currentBookings.forEach((b) => {
        const uid = typeof b.user === "string" ? b.user : b.user?._id || b.user?.phone || "";
        if (uid) cSet.add(uid);
      });
      prevBookings.forEach((b) => {
        const uid = typeof b.user === "string" ? b.user : b.user?._id || b.user?.phone || "";
        if (uid) pSet.add(uid);
      });
      newCustCurr = cSet.size;
      newCustPrev = pSet.size;
    }

    const approvedTechs = providers.filter((p) => p.isApproved !== false);
    const totalTechs = providers.length || analytics?.totalTechnicians || 0;
    const availableTechs = approvedTechs.filter((p) => {
      const vals = Object.values(p.technicianProfile?.availability || {});
      return vals.length === 0 || vals.some(Boolean);
    }).length;

    const sd = serverDashboard?.totals;
    const deltas = serverDashboard?.deltas;

    return {
      revCurr: sd?.revenue ?? revCurr,
      revPrev,
      revDelta: deltas ? deltaFromPct(deltas.revenuePct) : computeDeltaPct(revCurr, revPrev),
      cntCurr: sd?.bookings ?? cntCurr,
      cntPrev,
      cntDelta: deltas ? deltaFromPct(deltas.bookingsPct) : computeDeltaPct(cntCurr, cntPrev),
      completedCurr: sd?.completed ?? completedCurr,
      completionRateCurr: sd?.completionRate ?? completionRateCurr,
      completionDelta: deltas
        ? deltaFromPct(deltas.completionRatePct)
        : computeDeltaPct(completionRateCurr, completionRatePrev),
      aovCurr: sd?.avgOrderValue ?? aovCurr,
      aovDelta: deltas ? deltaFromPct(deltas.aovPct) : computeDeltaPct(aovCurr, aovPrev),
      newCustCurr: sd?.newCustomers ?? newCustCurr,
      newCustDelta: deltas
        ? deltaFromPct(deltas.newCustomersPct)
        : computeDeltaPct(newCustCurr, newCustPrev),
      approvedTechCount: sd?.approvedTechnicians ?? approvedTechs.length,
      availableTechCount: availableTechs,
      totalTechs: sd?.totalTechnicians ?? totalTechs,
    };
  }, [serverDashboard, currentBookings, prevBookings, users, providers, analytics, windowInfo]);

  // Sparkline series derived from heroSeries
  const sparkData = useMemo(
    () =>
      heroSeries.map((pt) => ({
        label: pt.label,
        bookings: pt.currentBookings,
        aov: pt.currentBookings > 0 ? Math.round(pt.currentRevenue / pt.currentBookings) : 0,
        customers: Math.max(0, Math.round(pt.currentBookings * 0.75)),
      })),
    [heroSeries]
  );

  // Row 4: Status donut + Funnel + Top categories
  const statusBreakdown = useMemo(() => {
    const sb = serverDashboard?.statusBreakdown;
    const counts = sb
      ? {
          completed: sb.completed ?? 0,
          assigned: sb.assigned ?? 0,
          pending: sb.pending ?? 0,
          cancelled: sb.cancelled ?? 0,
        }
      : {
          completed: currentBookings.filter((b) => b.status === "completed").length,
          assigned: currentBookings.filter((b) => b.status === "assigned").length,
          pending: currentBookings.filter((b) => b.status === "pending").length,
          cancelled: currentBookings.filter((b) => b.status === "cancelled").length,
        };
    const total =
      serverDashboard?.totals?.bookings ??
      (counts.completed + counts.assigned + counts.pending + counts.cancelled);
    const donutData = (Object.keys(counts) as (keyof typeof counts)[])
      .map((key) => ({
        key,
        name: STATUS_DONUT_META[key].label,
        value: counts[key],
        fill: STATUS_DONUT_META[key].fill,
        pct: total > 0 ? Math.round((counts[key] / total) * 100) : 0,
      }))
      .filter((d) => d.value > 0);

    const assignedPlus = counts.assigned + counts.completed;
    return {
      counts,
      total,
      donutData,
      placedPct: total > 0 ? 100 : 0,
      assignedPct: total > 0 ? Math.round((assignedPlus / total) * 100) : 0,
      completedPct: total > 0 ? Math.round((counts.completed / total) * 100) : 0,
      cancelledPct: total > 0 ? Math.round((counts.cancelled / total) * 100) : 0,
    };
  }, [serverDashboard, currentBookings]);

  const topCategories = useMemo(() => {
    const map = new Map<string, { revenue: number; bookings: number }>();
    for (const b of currentBookings) {
      if (b.status === "cancelled") continue;
      const cat = b.category || "General";
      const prev = map.get(cat) || { revenue: 0, bookings: 0 };
      map.set(cat, {
        revenue: prev.revenue + Number(b.price || 0),
        bookings: prev.bookings + 1,
      });
    }
    const entries = Array.from(map.entries())
      .map(([category, v]) => ({ category, ...v }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
    const totalRev = entries.reduce((s, e) => s + e.revenue, 0);
    return entries.map((e) => ({
      ...e,
      sharePct: totalRev > 0 ? Math.round((e.revenue / totalRev) * 100) : 0,
    }));
  }, [currentBookings]);

  // Row 5: Unassigned / upcoming + Technician workload + Heatmap
  const unassignedQueue = useMemo(() => {
    return bookings
      .filter((b) => b.status === "pending")
      .slice(0, 6);
  }, [bookings]);

  const approvedTechList = useMemo(
    () => providers.filter((p) => p.isApproved !== false),
    [providers]
  );

  const techWorkload = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const rows = approvedTechList.map((tech) => {
      const tid = tech._id || tech.id || "";
      const activeJobs = bookings.filter(
        (b) =>
          (b.status === "assigned" || b.status === "pending") &&
          b.technician?._id === tid
      ).length;
      const todayJobs = bookings.filter(
        (b) =>
          b.status !== "cancelled" &&
          b.technician?._id === tid &&
          String(b.date || "").slice(0, 10) === todayKey
      ).length;
      const availVals = Object.values(tech.technicianProfile?.availability || {});
      const isAvailable = availVals.length === 0 || availVals.some(Boolean);
      return {
        id: tid,
        name: tech.name,
        city: tech.technicianProfile?.city || "Service area",
        jobs: Math.max(todayJobs, activeJobs),
        isAvailable,
      };
    });
    const maxJobs = Math.max(1, ...rows.map((r) => r.jobs));
    return rows
      .sort((a, b) => b.jobs - a.jobs)
      .slice(0, 6)
      .map((r) => ({
        ...r,
        pct: Math.round((r.jobs / maxJobs) * 100),
      }));
  }, [approvedTechList, bookings]);

  const heatmap = useMemo(() => {
    const grid = Array.from({ length: 7 }, () =>
      new Array<number>(HOUR_SLOTS.length).fill(0)
    );
    if (serverDashboard?.demandHeatmap && serverDashboard.demandHeatmap.length > 0) {
      for (const cell of serverDashboard.demandHeatmap) {
        // Mongo $dayOfWeek: 1=Sun..7=Sat -> convert to Mon=0..Sun=6
        const monIdx = cell.dayOfWeek === 1 ? 6 : cell.dayOfWeek - 2;
        const slotIdx = HOUR_SLOTS.findIndex((s) => s.hour === cell.hour);
        if (monIdx >= 0 && monIdx < 7 && slotIdx >= 0) {
          grid[monIdx][slotIdx] += Number(cell.count || 0);
        }
      }
    } else {
      for (const b of currentBookings) {
        const d = parseItemDate(b.date, b.createdAt);
        if (!d) continue;
        const jsDay = d.getDay(); // 0=Sun..6=Sat
        const monIdx = jsDay === 0 ? 6 : jsDay - 1;
        const hr = parseBookingHour(b.time, b.createdAt);
        const slotIdx = HOUR_SLOTS.findIndex((s) => s.hour === hr);
        if (slotIdx >= 0) {
          grid[monIdx][slotIdx] += 1;
        }
      }
    }
    const rowTotals = grid.map((row) => row.reduce((s, n) => s + n, 0));
    const totalCount = rowTotals.reduce((s, n) => s + n, 0);
    let maxVal = 0;
    let peakDay = "";
    let peakSlot = "";
    grid.forEach((row, dIdx) => {
      row.forEach((val, sIdx) => {
        if (val > maxVal) {
          maxVal = val;
          peakDay = WEEKDAY_LABELS[dIdx];
          peakSlot = HOUR_SLOTS[sIdx].label;
        }
      });
    });
    const scaleMax = Math.max(4, maxVal);
    return {
      grid,
      rowTotals,
      totalCount,
      maxVal,
      scaleMax,
      peakLabel: maxVal > 0 ? `${peakDay} ${peakSlot} (${maxVal})` : "No orders yet",
    };
  }, [serverDashboard, currentBookings]);

  // Row 6: Recent Activity Feed + Open Tickets
  const activityFeed = useMemo<ActivityEvent[]>(() => {
    const events: ActivityEvent[] = [];
    bookings.slice(0, 8).forEach((b) => {
      const ts = b.updatedAt || b.createdAt || b.date || "";
      if (!ts) return;
      events.push({
        id: `bk-${b._id}`,
        kind: "booking",
        title: `${b.serviceName} (${formatBookingStatus(b.status)})`,
        detail: `${b.location || "Customer location"} · ${formatINRFull(b.price || 0)}`,
        timestamp: ts,
        route: "bookings",
        targetId: b._id,
      });
    });
    tickets.slice(0, 5).forEach((t) => {
      const ts = t.updatedAt || t.createdAt;
      if (!ts) return;
      events.push({
        id: `tk-${t._id}`,
        kind: "ticket",
        title: `Ticket: ${t.title}`,
        detail: `${t.priority.toUpperCase()} priority · ${t.status.replace("_", " ")}`,
        timestamp: ts,
        route: "tickets",
        targetId: t._id,
      });
    });
    providers
      .filter((p) => p.isApproved === false)
      .slice(0, 4)
      .forEach((p) => {
        const ts = (p as AuthUser & { createdAt?: string }).createdAt || new Date().toISOString();
        events.push({
          id: `pv-${p._id || p.id}`,
          kind: "technician",
          title: `Technician verification pending`,
          detail: `${p.name} · ${p.technicianProfile?.city || "City unset"}`,
          timestamp: ts,
          route: "technicians",
          targetId: p._id || p.id,
        });
      });

    return events
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 7);
  }, [bookings, tickets, providers]);

  const topOpenTickets = useMemo(() => {
    const prioRank: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
    return tickets
      .filter((t) => t.status === "open" || t.status === "in_progress")
      .sort((a, b) => (prioRank[a.priority] ?? 9) - (prioRank[b.priority] ?? 9))
      .slice(0, 5);
  }, [tickets]);

  const handleQuickAssignChange = async (bookingId: string, techId: string) => {
    if (!techId) return;
    setAssigningId(bookingId);
    try {
      await onQuickAssign(bookingId, techId);
    } finally {
      setAssigningId(null);
    }
  };

  const animBookingsCount = useCountUpOnce(
    serverDashboard?.totals?.bookings ?? metrics.cntCurr
  );
  const animCompletionRate = useCountUpOnce(
    serverDashboard?.totals?.completionRate ?? metrics.completionRateCurr
  );
  const animAov = useCountUpOnce(serverDashboard?.totals?.avgOrderValue ?? metrics.aovCurr);
  const animNewCustomers = useCountUpOnce(
    serverDashboard?.totals?.newCustomers ?? metrics.newCustCurr
  );
  const animApprovedTechs = useCountUpOnce(
    serverDashboard?.totals?.approvedTechnicians ?? metrics.approvedTechCount
  );

  const heroRevenueVal = serverDashboard?.totals?.revenue ?? metrics.revCurr;
  const heroCountVal = serverDashboard?.totals?.bookings ?? metrics.cntCurr;
  const heroHeadline =
    heroMetric === "revenue"
      ? formatINRCompact(heroRevenueVal)
      : heroCountVal.toLocaleString("en-IN");
  const heroTooltip =
    heroMetric === "revenue"
      ? `${formatINRFull(heroRevenueVal)} (${windowInfo.label})`
      : `${heroCountVal} bookings (${windowInfo.label})`;
  const heroDelta = heroMetric === "revenue" ? metrics.revDelta : metrics.cntDelta;

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Operations Overview"
        description={`Live snapshot across ${windowInfo.label.toLowerCase()} · ${services.filter((s) => s.isActive).length} active services, ${providers.length} ${providers.length === 1 ? "technician" : "technicians"}.`}
        actions={
          <>
            <button
              type="button"
              className="adm-secondary-btn"
              onClick={() => onNavigate("reports")}
            >
              Deep reports
            </button>
            <button
              type="button"
              className="adm-primary-btn"
              onClick={() => onNavigate("phone-booking")}
            >
              <Icon name="plus" size={15} />
              <span>New phone booking</span>
            </button>
          </>
        }
      />

      {/* Row 1: Needs Attention Strip */}
      <section className="adm-attention-strip" aria-label="Items needing attention">
        {attentionChips.length === 0 ? (
          <div className="adm-all-clear">
            <Icon name="check" size={16} />
            <span>All clear — no pending dispatch, technician approvals, urgent tickets, or low-stock alerts.</span>
          </div>
        ) : (
          <div className="adm-attention-chips">
            <span className="adm-attention-label">Needs attention</span>
            {attentionChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={`adm-att-chip tone-${chip.tone}`}
                onClick={() => onNavigate(chip.route, chip.params)}
              >
                <strong className="tnum">{chip.count}</strong>
                <span>{chip.label}</span>
                <Icon name="chevron" size={14} />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Row 2: Dark Forest-Green Hero Card */}
      <SectionErrorBoundary scope="Performance Pulse chart">
      <ChartCard
        variant="hero"
        kicker="PERFORMANCE PULSE"
        title={heroMetric === "revenue" ? "Gross Revenue" : "Bookings Volume"}
        headline={heroHeadline}
        headlineTooltip={heroTooltip}
        delta={dateRange.compare ? heroDelta : undefined}
        subtitle={
          dateRange.compare
            ? `${windowInfo.label} (lime) compared against previous period (soft line)`
            : `${windowInfo.label} · ${currentBookings.length} total orders`
        }
        loading={loading}
        isEmpty={heroSeries.length === 0}
        tableColumns={[
          { key: "label", label: "Period" },
          {
            key: "current",
            label: heroMetric === "revenue" ? "Current (INR)" : "Current Orders",
          },
          {
            key: "previous",
            label: heroMetric === "revenue" ? "Previous (INR)" : "Previous Orders",
          },
        ]}
        tableRows={heroSeries.map((pt) => ({
          label: pt.label,
          current: heroMetric === "revenue" ? pt.currentRevenue : pt.currentBookings,
          previous: heroMetric === "revenue" ? pt.prevRevenue : pt.prevBookings,
        }))}
        onExportCsv={() =>
          exportRowsToCsv(
            `servigo-hero-${heroMetric}-${dateRange.preset}.csv`,
            ["Period", "Current", "Previous"],
            heroSeries.map((pt) => [
              pt.label,
              heroMetric === "revenue" ? pt.currentRevenue : pt.currentBookings,
              heroMetric === "revenue" ? pt.prevRevenue : pt.prevBookings,
            ])
          )
        }
        headerRight={
          <div className="adm-seg-toggle" role="group" aria-label="Hero chart metric">
            <button
              type="button"
              className={heroMetric === "revenue" ? "is-active" : ""}
              onClick={() => setHeroMetric("revenue")}
            >
              Revenue
            </button>
            <button
              type="button"
              className={heroMetric === "bookings" ? "is-active" : ""}
              onClick={() => setHeroMetric("bookings")}
            >
              Bookings
            </button>
          </div>
        }
      >
        <div className="adm-chart-scroll">
          <div
            className={`adm-chart-box adm-hero-chart-box ${
              heroSeries.length > 100
                ? "adm-chart-span-xl"
                : heroSeries.length > 35
                  ? "adm-chart-span-lg"
                  : heroSeries.length > 10
                    ? "adm-chart-span-md"
                    : ""
            }`}
          >
            <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
              <AreaChart
                data={heroSeries}
                margin={{ top: 10, right: 14, left: 0, bottom: heroSeries.length > 10 ? 8 : 0 }}
              >
                <defs>
                  <linearGradient id="admHeroLimeGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#d9f14d" stopOpacity={0.38} />
                    <stop offset="95%" stopColor="#d9f14d" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.10)" vertical={false} />
                <XAxis
                  dataKey="label"
                  interval={0}
                  angle={heroSeries.length > 10 ? -35 : 0}
                  textAnchor={heroSeries.length > 10 ? "end" : "middle"}
                  height={heroSeries.length > 10 ? 48 : 28}
                  stroke="#9fd3c4"
                  tick={{
                    fill: "#cce7df",
                    fontSize: heroSeries.length > 10 ? 11 : 12,
                    fontFamily: "var(--font-num)",
                  }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  stroke="#9fd3c4"
                  width={52}
                  tick={{ fill: "#cce7df", fontSize: 12, fontFamily: "var(--font-num)" }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) =>
                    heroMetric === "revenue" ? formatINRCompact(Number(v)) : String(v)
                  }
                />
                <Tooltip
                  content={
                    <ChartTooltipBox isMoney={heroMetric === "revenue"} />
                  }
                />
                {dateRange.compare && (
                  <Area
                    type="monotone"
                    dataKey={heroMetric === "revenue" ? "prevRevenue" : "prevBookings"}
                    name="Previous period"
                    stroke="#9fd3c4"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    fill="transparent"
                    isAnimationActive={false}
                  />
                )}
                <Area
                  type="monotone"
                  dataKey={heroMetric === "revenue" ? "currentRevenue" : "currentBookings"}
                  name="Current period"
                  stroke="#d9f14d"
                  strokeWidth={2.5}
                  fill="url(#admHeroLimeGrad)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </ChartCard>
      </SectionErrorBoundary>

      {/* Row 3: 5 KPI Cards with Sparklines & Radial */}
      <SectionErrorBoundary scope="KPI Summary Cards">
      <section className="adm-kpi-grid" aria-label="Key metrics">
        <article className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Bookings</span>
            {dateRange.compare && (
              <span className={`adm-delta adm-delta-${metrics.cntDelta.direction}`}>
                {metrics.cntDelta.direction === "up"
                  ? "▲"
                  : metrics.cntDelta.direction === "down"
                    ? "▼"
                    : "•"}{" "}
                {metrics.cntDelta.label}
              </span>
            )}
          </div>
          <div className="adm-kpi-val-row">
            <strong className="adm-kpi-val tnum">{animBookingsCount}</strong>
            <div className="adm-spark-box">
              <MiniSparkline
                values={sparkData.map((d) => d.bookings)}
                currentTotal={metrics.cntCurr}
                stroke="#0a6c5b"
                gradId="admSparkBookingsGrad"
              />
            </div>
          </div>
          <small className="adm-kpi-foot">Orders placed in window</small>
        </article>

        <article className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Completion rate</span>
            {dateRange.compare && (
              <span className={`adm-delta adm-delta-${metrics.completionDelta.direction}`}>
                {metrics.completionDelta.direction === "up"
                  ? "▲"
                  : metrics.completionDelta.direction === "down"
                    ? "▼"
                    : "•"}{" "}
                {metrics.completionDelta.label}
              </span>
            )}
          </div>
          <div className="adm-kpi-val-row">
            <strong className="adm-kpi-val tnum">{animCompletionRate}%</strong>
            <div className="adm-radial-box">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                <RadialBarChart
                  innerRadius="64%"
                  outerRadius="100%"
                  data={[{ value: metrics.completionRateCurr, fill: "#0a6c5b" }]}
                  startAngle={90}
                  endAngle={-270}
                >
                  <PolarAngleAxis
                    type="number"
                    domain={[0, 100]}
                    angleAxisId={0}
                    tick={false}
                  />
                  <RadialBar
                    dataKey="value"
                    background={{ fill: "#e8f5ef" }}
                    cornerRadius={8}
                    isAnimationActive={false}
                  />
                </RadialBarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <small className="adm-kpi-foot">
            {metrics.completedCurr} of {metrics.cntCurr} completed
          </small>
        </article>

        <article className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Avg order value</span>
            {dateRange.compare && (
              <span className={`adm-delta adm-delta-${metrics.aovDelta.direction}`}>
                {metrics.aovDelta.direction === "up"
                  ? "▲"
                  : metrics.aovDelta.direction === "down"
                    ? "▼"
                    : "•"}{" "}
                {metrics.aovDelta.label}
              </span>
            )}
          </div>
          <div className="adm-kpi-val-row">
            <strong className="adm-kpi-val tnum" title={formatINRFull(metrics.aovCurr)}>
              {formatINRCompact(animAov)}
            </strong>
            <div className="adm-spark-box">
              <MiniSparkline
                values={sparkData.map((d) => d.aov)}
                currentTotal={metrics.aovCurr}
                stroke="#0e7490"
                gradId="admSparkAovGrad"
              />
            </div>
          </div>
          <small className="adm-kpi-foot">Excluding cancelled bookings</small>
        </article>

        <article className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">New customers</span>
            {dateRange.compare && (
              <span className={`adm-delta adm-delta-${metrics.newCustDelta.direction}`}>
                {metrics.newCustDelta.direction === "up"
                  ? "▲"
                  : metrics.newCustDelta.direction === "down"
                    ? "▼"
                    : "•"}{" "}
                {metrics.newCustDelta.label}
              </span>
            )}
          </div>
          <div className="adm-kpi-val-row">
            <strong className="adm-kpi-val tnum">{animNewCustomers}</strong>
            <div className="adm-spark-box">
              <MiniSparkline
                values={sparkData.map((d) => d.customers)}
                currentTotal={metrics.newCustCurr}
                stroke="#0a6c5b"
                gradId="admSparkCustGrad"
              />
            </div>
          </div>
          <small className="adm-kpi-foot">Active customer base: {analytics?.totalCustomers ?? users.length}</small>
        </article>

        <article className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-label">Active technicians</span>
            <span className="adm-delta adm-delta-up">
              {metrics.availableTechCount} online
            </span>
          </div>
          <div className="adm-kpi-val-row">
            <strong className="adm-kpi-val tnum">{animApprovedTechs}</strong>
            <span className="adm-kpi-pill tnum">of {metrics.totalTechs}</span>
          </div>
          <small className="adm-kpi-foot">Verified roster ready for dispatch</small>
        </article>
      </section>
      </SectionErrorBoundary>

      {/* Row 4: Status Donut + Conversion Funnel + Top Categories */}
      <SectionErrorBoundary scope="Pipeline & Categories">
      <section className="adm-grid-3" aria-label="Pipeline and categories">
        <ChartCard
          title="Booking status mix"
          subtitle="Share across workflow states"
          loading={loading}
          isEmpty={statusBreakdown.donutData.length === 0}
          tableColumns={[
            { key: "status", label: "Status" },
            { key: "count", label: "Count" },
            { key: "share", label: "Share %" },
          ]}
          tableRows={statusBreakdown.donutData.map((d) => ({
            status: d.name,
            count: d.value,
            share: `${d.pct}%`,
          }))}
        >
          <div className="adm-donut-layout">
            <div className="adm-donut-box">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                <PieChart>
                  <Pie
                    data={statusBreakdown.donutData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius="58%"
                    outerRadius="86%"
                    paddingAngle={2}
                    isAnimationActive={false}
                  >
                    {statusBreakdown.donutData.map((entry) => (
                      <Cell key={entry.key} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltipBox />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="adm-legend-list">
              {statusBreakdown.donutData.map((d) => (
                <li key={d.key}>
                  <button
                    type="button"
                    className="adm-legend-btn"
                    onClick={() => onNavigate("bookings", { status: d.key })}
                  >
                    <span className={`adm-dot ${STATUS_DONUT_META[d.key].chipClass}`} />
                    <span>{d.name}</span>
                    <strong className="tnum">
                      {d.value} ({d.pct}%)
                    </strong>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </ChartCard>

        <section className="adm-panel-card">
          <div className="adm-panel-head">
            <div>
              <h3>Conversion funnel</h3>
              <p>Placed → Assigned → Completed</p>
            </div>
            <span className="adm-leak-pill tnum">
              {statusBreakdown.counts.cancelled} cancelled ({statusBreakdown.cancelledPct}%)
            </span>
          </div>

          <div className="adm-funnel-list">
            <div className="adm-funnel-row">
              <div className="adm-funnel-meta">
                <span>1. Placed orders</span>
                <strong className="tnum">
                  {statusBreakdown.total} (100%)
                </strong>
              </div>
              <progress
                className="adm-progress adm-progress-brand"
                value={statusBreakdown.placedPct}
                max={100}
              />
            </div>

            <div className="adm-funnel-row">
              <div className="adm-funnel-meta">
                <span>2. Dispatched / Assigned</span>
                <strong className="tnum">
                  {statusBreakdown.counts.assigned + statusBreakdown.counts.completed} ({statusBreakdown.assignedPct}%)
                </strong>
              </div>
              <progress
                className="adm-progress adm-progress-teal"
                value={statusBreakdown.assignedPct}
                max={100}
              />
            </div>

            <div className="adm-funnel-row">
              <div className="adm-funnel-meta">
                <span>3. Completed jobs</span>
                <strong className="tnum">
                  {statusBreakdown.counts.completed} ({statusBreakdown.completedPct}%)
                </strong>
              </div>
              <progress
                className="adm-progress adm-progress-lime"
                value={statusBreakdown.completedPct}
                max={100}
              />
            </div>

            <div className="adm-funnel-row">
              <div className="adm-funnel-meta">
                <span>Cancelled leakage</span>
                <strong className="tnum">
                  {statusBreakdown.counts.cancelled} ({statusBreakdown.cancelledPct}%)
                </strong>
              </div>
              <progress
                className="adm-progress adm-progress-orange"
                value={statusBreakdown.cancelledPct}
                max={100}
              />
            </div>
          </div>
        </section>

        <section className="adm-panel-card">
          <div className="adm-panel-head">
            <div>
              <h3>Top categories</h3>
              <p>Revenue contribution in selected range</p>
            </div>
            <button
              type="button"
              className="adm-link-btn"
              onClick={() => onNavigate("services")}
            >
              Services →
            </button>
          </div>
          {topCategories.length === 0 ? (
            <div className="adm-panel-empty">No category revenue recorded in this window.</div>
          ) : (
            <div className="adm-cat-bars">
              {topCategories.map((cat) => (
                <div className="adm-cat-row" key={cat.category}>
                  <div className="adm-funnel-meta">
                    <span>{cat.category}</span>
                    <strong className="tnum" title={formatINRFull(cat.revenue)}>
                      {formatINRCompact(cat.revenue)} · {cat.sharePct}%
                    </strong>
                  </div>
                  <progress
                    className="adm-progress adm-progress-brand"
                    value={cat.sharePct}
                    max={100}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      </section>
      </SectionErrorBoundary>

      {/* Row 5: Today's Operations (Quick Assign + Technician Workload + Demand Heatmap) */}
      <section className="adm-grid-3" aria-label="Today's dispatch and demand">
        <section className="adm-panel-card">
          <div className="adm-panel-head">
            <div>
              <h3>Unassigned dispatch queue</h3>
              <p>Assign available technicians in one click</p>
            </div>
            <button
              type="button"
              className="adm-link-btn"
              onClick={() => onNavigate("bookings", { status: "pending" })}
            >
              View all →
            </button>
          </div>
          {unassignedQueue.length === 0 ? (
            <div className="adm-panel-empty">No pending bookings waiting for assignment.</div>
          ) : (
            <ul className="adm-queue-list">
              {unassignedQueue.map((bk) => (
                <li className="adm-queue-item" key={bk._id}>
                  <div className="adm-queue-info">
                    <button
                      type="button"
                      className="adm-queue-title"
                      onClick={() => onNavigate("bookings", { id: bk._id })}
                    >
                      {bk.serviceName}
                    </button>
                    <small className="tnum">
                      {bk.date} {bk.time ? `· ${bk.time}` : ""} · {bk.location || "Godda"} ·{" "}
                      {formatINRFull(bk.price || 0)}
                    </small>
                  </div>
                  <SelectInput
                    aria-label={`Assign technician for ${bk.serviceName}`}
                    controlSize="compact"
                    defaultValue=""
                    disabled={assigningId === bk._id || approvedTechList.length === 0}
                    onChange={(e) => handleQuickAssignChange(bk._id, e.target.value)}
                  >
                    <option value="">
                      {assigningId === bk._id ? "Assigning..." : "Quick assign..."}
                    </option>
                    {approvedTechList.map((t) => {
                      const tid = t._id || t.id || "";
                      return (
                        <option key={tid} value={tid}>
                          {t.name}
                          {t.technicianProfile?.city ? ` (${t.technicianProfile.city})` : ""}
                        </option>
                      );
                    })}
                  </SelectInput>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="adm-panel-card">
          <div className="adm-panel-head">
            <div>
              <h3>Technician workload</h3>
              <p>Active/today jobs &amp; availability</p>
            </div>
            <button
              type="button"
              className="adm-link-btn"
              onClick={() => onNavigate("technicians")}
            >
              Roster →
            </button>
          </div>
          {techWorkload.length === 0 ? (
            <div className="adm-panel-empty">No approved technicians found.</div>
          ) : (
            <div className="adm-tech-bars">
              {techWorkload.map((t) => (
                <div className="adm-tech-row" key={t.id}>
                  <div className="adm-tech-meta">
                    <span className="adm-tech-name-wrap">
                      <span
                        className={`adm-avail-dot ${t.isAvailable ? "is-on" : "is-off"}`}
                        title={t.isAvailable ? "Available" : "Offline"}
                      />
                      <span>{t.name}</span>
                    </span>
                    <strong className="tnum">
                      {t.jobs} {t.jobs === 1 ? "job" : "jobs"}
                    </strong>
                  </div>
                  <progress
                    className="adm-progress adm-progress-teal"
                    value={t.pct}
                    max={100}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="adm-panel-card">
          <div className="adm-panel-head">
            <div>
              <h3>Demand heatmap</h3>
              <p>Orders by weekday &amp; hour (IST) — darker green = higher demand</p>
            </div>
            <span className="adm-hm-peak-pill tnum" title="Busiest day and hour in selected range">
              {heatmap.totalCount > 0 ? `Peak: ${heatmap.peakLabel}` : "No bookings"}
            </span>
          </div>
          <div className="adm-heatmap-scroll">
          <div className="adm-heatmap-wrap" role="grid" aria-label="Booking demand heatmap">
            <div className="adm-heatmap-header">
              <span className="adm-hm-corner">Day</span>
              {HOUR_SLOTS.map((slot) => (
                <span key={slot.label} className="adm-hm-col-label tnum">
                  {slot.label}
                </span>
              ))}
              <span className="adm-hm-col-label adm-hm-total-head">Total</span>
            </div>
            {WEEKDAY_LABELS.map((day, dIdx) => (
              <div className="adm-heatmap-row" key={day}>
                <span className="adm-hm-day">{day}</span>
                {HOUR_SLOTS.map((slot, sIdx) => {
                  const val = heatmap.grid[dIdx][sIdx];
                  const level =
                    val === 0
                      ? 0
                      : Math.min(4, Math.max(1, Math.ceil((val / heatmap.scaleMax) * 4)));
                  const isActive =
                    selectedHeatCell?.day === day &&
                    selectedHeatCell?.rangeLabel === slot.rangeLabel;
                  return (
                    <button
                      type="button"
                      key={slot.label}
                      className={`adm-hm-cell lv-${level} tnum ${isActive ? "is-selected" : ""}`}
                      title={`${day}, ${slot.rangeLabel}: ${val} ${val === 1 ? "booking" : "bookings"}`}
                      aria-label={`${day}, ${slot.rangeLabel}: ${val} ${val === 1 ? "booking" : "bookings"}`}
                      onClick={() =>
                        setSelectedHeatCell({
                          day,
                          rangeLabel: slot.rangeLabel,
                          count: val,
                        })
                      }
                    >
                      {val > 0 ? val : ""}
                    </button>
                  );
                })}
                <span className="adm-hm-row-total tnum">{heatmap.rowTotals[dIdx]}</span>
              </div>
            ))}
          </div>
          </div>
          <div className="adm-hm-footer">
            <span className="adm-hm-selection tnum">
              {selectedHeatCell
                ? `${selectedHeatCell.day} · ${selectedHeatCell.rangeLabel}: ${selectedHeatCell.count} ${selectedHeatCell.count === 1 ? "booking" : "bookings"}`
                : `Tap any time box to inspect · ${heatmap.totalCount} total`}
            </span>
            <div className="adm-hm-legend" aria-label="Heatmap color key">
              <span>0</span>
              <i className="adm-hm-swatch lv-0" />
              <i className="adm-hm-swatch lv-1" />
              <i className="adm-hm-swatch lv-2" />
              <i className="adm-hm-swatch lv-3" />
              <i className="adm-hm-swatch lv-4" />
              <span>Peak</span>
            </div>
          </div>
        </section>
      </section>

      {/* Row 6: Recent Activity Feed + Open Support Tickets */}
      <section className="adm-grid-2" aria-label="Activity and support queue">
        <section className="adm-panel-card">
          <div className="adm-panel-head">
            <div>
              <h3>Recent activity</h3>
              <p>Latest bookings, tickets &amp; technician events</p>
            </div>
          </div>
          {activityFeed.length === 0 ? (
            <div className="adm-panel-empty">No recent events recorded yet.</div>
          ) : (
            <ul className="adm-activity-list">
              {activityFeed.map((ev) => (
                <li key={ev.id}>
                  <button
                    type="button"
                    className="adm-activity-item"
                    onClick={() =>
                      onNavigate(
                        ev.route,
                        ev.targetId ? { id: ev.targetId } : undefined
                      )
                    }
                  >
                    <span className={`adm-act-icon kind-${ev.kind}`}>
                      <Icon
                        name={
                          ev.kind === "booking"
                            ? "calendar"
                            : ev.kind === "ticket"
                              ? "ticket"
                              : "tools"
                        }
                        size={15}
                      />
                    </span>
                    <span className="adm-act-body">
                      <b>{ev.title}</b>
                      <small>{ev.detail}</small>
                    </span>
                    <time
                      className="adm-act-time tnum"
                      title={formatAbsoluteTime(ev.timestamp)}
                    >
                      {formatRelativeTime(ev.timestamp)}
                    </time>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="adm-panel-card">
          <div className="adm-panel-head">
            <div>
              <h3>Open tickets by priority</h3>
              <p>Customer &amp; operations support queue</p>
            </div>
            <button
              type="button"
              className="adm-link-btn"
              onClick={() => onNavigate("tickets")}
            >
              Open inbox →
            </button>
          </div>
          {topOpenTickets.length === 0 ? (
            <div className="adm-panel-empty">No open tickets right now.</div>
          ) : (
            <ul className="adm-ticket-list">
              {topOpenTickets.map((tk) => (
                <li key={tk._id}>
                  <button
                    type="button"
                    className="adm-ticket-row"
                    onClick={() => onNavigate("tickets", { id: tk._id })}
                  >
                    <span className={`adm-prio-badge prio-${tk.priority}`}>
                      {tk.priority}
                    </span>
                    <span className="adm-act-body">
                      <b>{tk.title}</b>
                      <small>
                        {tk.category} · {tk.status.replace("_", " ")}
                      </small>
                    </span>
                    <time
                      className="adm-act-time tnum"
                      title={formatAbsoluteTime(tk.createdAt)}
                    >
                      {formatRelativeTime(tk.createdAt)}
                    </time>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </section>
    </div>
  );
}
