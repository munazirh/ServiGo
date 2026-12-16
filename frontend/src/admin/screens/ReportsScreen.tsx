import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AuthUser, BookingItem, TicketItem } from "../../types";
import { AdminPageHeader } from "../components/AdminShell";
import { ChartCard } from "../components/ChartCard";
import { SectionErrorBoundary } from "../components/ErrorBoundary";
import { useReportQuery } from "../hooks/useAdminQueries";
import { adminApi } from "../services/adminApiClient";
import type { DateRangeState } from "../types";
import {
  buildDailyRangeDays,
  computeDeltaPct,
  exportRowsToCsv,
  formatDayAxisLabel,
  formatDisplayDate,
  formatINRCompact,
  formatINRFull,
  isWithinWindow,
  parseItemDate,
  resolveDateWindow,
  toLocalDateKey,
} from "../utils/format";

interface ReportsScreenProps {
  bookings: BookingItem[];
  providers: AuthUser[];
  tickets: TicketItem[];
  dateRange: DateRangeState;
  onNotify: (msg: string, isError?: boolean) => void;
}

type ReportTab = "revenue" | "bookings" | "quality" | "technicians";

interface TipPayload {
  name?: string;
  value?: number;
  dataKey?: string;
}

function ReportTooltip({
  active,
  payload,
  label,
  isMoney,
  suffix = "",
}: {
  active?: boolean;
  payload?: TipPayload[];
  label?: string;
  isMoney?: boolean;
  suffix?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="adm-chart-tooltip">
      {label && <div className="adm-tt-label">{label}</div>}
      {payload.map((entry, idx) => (
        <div className="adm-tt-row" key={`${entry.dataKey || idx}`}>
          <span>{entry.name}:</span>
          <strong className="tnum">
            {isMoney
              ? formatINRFull(Number(entry.value || 0))
              : `${Number(entry.value || 0).toLocaleString("en-IN")}${suffix}`}
          </strong>
        </div>
      ))}
    </div>
  );
}

const PAY_COLORS: Record<string, string> = {
  cash: "#0a6c5b",
  upi: "#0e7490",
  card: "#6f9e0a",
};

interface ServerReportPayload {
  type?: ReportTab;
  summary?: {
    completedValue?: number;
    collectedVerified?: number;
    markedPaidUnverified?: number;
    pendingDues?: number;
    cashWithTechnicians?: number;
    refundedRevenue?: number;
  };
  series?: Array<{
    date: string;
    revenue: number;
    bookings: number;
    prevRevenue: number;
    prevBookings: number;
  }>;
  dailyStatusSeries?: Array<{
    date: string;
    completed: number;
    assigned: number;
    pending: number;
    cancelled: number;
    cancellationPct: number;
  }>;
  completionSeries?: Array<{
    date: string;
    completionPct: number;
  }>;
}

function getChartSpanClass(pointCount: number): string {
  if (pointCount > 100) return "adm-chart-span-xl";
  if (pointCount > 35) return "adm-chart-span-lg";
  if (pointCount > 10) return "adm-chart-span-md";
  return "";
}

export function ReportsScreen({
  bookings,
  providers,
  tickets,
  dateRange,
  onNotify,
}: ReportsScreenProps) {
  const [tab, setTab] = useState<ReportTab>("revenue");
  const windowInfo = useMemo(() => resolveDateWindow(dateRange), [dateRange]);
  const reportQuery = useReportQuery<ServerReportPayload>(tab, dateRange);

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

  // Strictly daily 1-day series across entire range (never multi-day chunks)
  const dailySeries = useMemo(() => {
    const days = buildDailyRangeDays(windowInfo.currentStart, windowInfo.currentEnd);

    const currByDay = new Map<
      string,
      {
        revenue: number;
        completed: number;
        assigned: number;
        pending: number;
        cancelled: number;
        total: number;
      }
    >();
    for (const b of currentBookings) {
      const d = parseItemDate(b.date, b.createdAt);
      if (!d) continue;
      const key = toLocalDateKey(d);
      const row = currByDay.get(key) || {
        revenue: 0,
        completed: 0,
        assigned: 0,
        pending: 0,
        cancelled: 0,
        total: 0,
      };
      row.total += 1;
      row[b.status] += 1;
      if (b.status !== "cancelled") row.revenue += Number(b.price || 0);
      currByDay.set(key, row);
    }

    const offsetMs = windowInfo.currentStart.getTime() - windowInfo.prevStart.getTime();
    const prevByDay = new Map<string, number>();
    for (const b of prevBookings) {
      const d = parseItemDate(b.date, b.createdAt);
      if (!d || b.status === "cancelled") continue;
      const shiftedKey = toLocalDateKey(new Date(d.getTime() + offsetMs));
      prevByDay.set(shiftedKey, (prevByDay.get(shiftedKey) || 0) + Number(b.price || 0));
    }

    const srvSeriesMap = new Map(
      (reportQuery.data?.series || []).map((s) => [s.date, s])
    );
    const srvStatusMap = new Map(
      (reportQuery.data?.dailyStatusSeries || []).map((s) => [s.date, s])
    );
    const srvCompMap = new Map(
      (reportQuery.data?.completionSeries || []).map((s) => [s.date, s])
    );

    // If backend returned a canonical day list (e.g. IST-aligned), map over it; otherwise calendar days
    if (tab === "revenue" && reportQuery.data?.series && reportQuery.data.series.length > 0) {
      return reportQuery.data.series.map((s) => {
        const c = currByDay.get(s.date);
        const total = c?.total ?? s.bookings;
        const completed = c?.completed ?? 0;
        const cancelled = c?.cancelled ?? 0;
        return {
          label: formatDayAxisLabel(s.date),
          revenue: s.revenue,
          prevRevenue: s.prevRevenue,
          completed,
          assigned: c?.assigned ?? 0,
          pending: c?.pending ?? 0,
          cancelled,
          total,
          completionPct: total > 0 ? Math.round((completed / total) * 100) : 0,
          cancellationPct: total > 0 ? Math.round((cancelled / total) * 100) : 0,
        };
      });
    }

    if (
      tab === "bookings" &&
      reportQuery.data?.dailyStatusSeries &&
      reportQuery.data.dailyStatusSeries.length > 0
    ) {
      return reportQuery.data.dailyStatusSeries.map((s) => {
        const c = currByDay.get(s.date);
        const total = s.completed + s.assigned + s.pending + s.cancelled;
        return {
          label: formatDayAxisLabel(s.date),
          revenue: c?.revenue ?? 0,
          prevRevenue: prevByDay.get(s.date) ?? 0,
          completed: s.completed,
          assigned: s.assigned,
          pending: s.pending,
          cancelled: s.cancelled,
          total,
          completionPct: total > 0 ? Math.round((s.completed / total) * 100) : 0,
          cancellationPct: s.cancellationPct,
        };
      });
    }

    if (
      tab === "quality" &&
      reportQuery.data?.completionSeries &&
      reportQuery.data.completionSeries.length > 0
    ) {
      return reportQuery.data.completionSeries.map((s) => {
        const c = currByDay.get(s.date);
        return {
          label: formatDayAxisLabel(s.date),
          revenue: c?.revenue ?? 0,
          prevRevenue: prevByDay.get(s.date) ?? 0,
          completed: c?.completed ?? 0,
          assigned: c?.assigned ?? 0,
          pending: c?.pending ?? 0,
          cancelled: c?.cancelled ?? 0,
          total: c?.total ?? 0,
          completionPct: s.completionPct,
          cancellationPct: 0,
        };
      });
    }

    return days.map((day) => {
      const srv = srvSeriesMap.get(day.key);
      const st = srvStatusMap.get(day.key);
      const cp = srvCompMap.get(day.key);
      const c = currByDay.get(day.key);
      const completed = st?.completed ?? c?.completed ?? 0;
      const assigned = st?.assigned ?? c?.assigned ?? 0;
      const pending = st?.pending ?? c?.pending ?? 0;
      const cancelled = st?.cancelled ?? c?.cancelled ?? 0;
      const total = completed + assigned + pending + cancelled;
      return {
        label: day.label,
        revenue: srv?.revenue ?? c?.revenue ?? 0,
        prevRevenue: srv?.prevRevenue ?? prevByDay.get(day.key) ?? 0,
        completed,
        assigned,
        pending,
        cancelled,
        total,
        completionPct:
          cp?.completionPct ?? (total > 0 ? Math.round((completed / total) * 100) : 0),
        cancellationPct:
          st?.cancellationPct ?? (total > 0 ? Math.round((cancelled / total) * 100) : 0),
      };
    });
  }, [tab, reportQuery.data, currentBookings, prevBookings, windowInfo]);

  const bucketSeries = dailySeries;
  const chartSpanCls = getChartSpanClass(bucketSeries.length);
  const isDenseSeries = bucketSeries.length > 10;

  const revenueSummary = useMemo(() => {
    const curr = currentBookings
      .filter((b) => b.status !== "cancelled")
      .reduce((s, b) => s + Number(b.price || 0), 0);
    const prev = prevBookings
      .filter((b) => b.status !== "cancelled")
      .reduce((s, b) => s + Number(b.price || 0), 0);
    return { curr, prev, delta: computeDeltaPct(curr, prev) };
  }, [currentBookings, prevBookings]);

  const byCategory = useMemo(() => {
    const map = new Map<string, { revenue: number; orders: number }>();
    currentBookings
      .filter((b) => b.status !== "cancelled")
      .forEach((b) => {
        const key = b.category || "general";
        const prev = map.get(key) || { revenue: 0, orders: 0 };
        map.set(key, {
          revenue: prev.revenue + Number(b.price || 0),
          orders: prev.orders + 1,
        });
      });
    return Array.from(map.entries())
      .map(([name, val]) => ({ name, ...val }))
      .sort((a, b) => b.revenue - a.revenue);
  }, [currentBookings]);

  const paymentSplit = useMemo(() => {
    const map = new Map<string, { value: number; amount: number }>();
    currentBookings
      .filter((b) => b.status !== "cancelled")
      .forEach((b) => {
        const m = (b.paymentMethod || "cash").toLowerCase();
        const prev = map.get(m) || { value: 0, amount: 0 };
        map.set(m, {
          value: prev.value + 1,
          amount: prev.amount + Number(b.price || 0),
        });
      });
    return Array.from(map.entries()).map(([mode, val]) => ({
      name: mode.toUpperCase(),
      value: val.value,
      amount: val.amount,
      fill: PAY_COLORS[mode] || "#0a6c5b",
    }));
  }, [currentBookings]);

  const topServices = useMemo(() => {
    const map = new Map<string, { revenue: number; orders: number }>();
    currentBookings
      .filter((b) => b.status !== "cancelled")
      .forEach((b) => {
        const prev = map.get(b.serviceName) || { revenue: 0, orders: 0 };
        map.set(b.serviceName, {
          revenue: prev.revenue + Number(b.price || 0),
          orders: prev.orders + 1,
        });
      });
    return Array.from(map.entries())
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);
  }, [currentBookings]);

  const busiestAreas = useMemo(() => {
    const map = new Map<string, { orders: number; revenue: number }>();
    currentBookings.forEach((b) => {
      const area = (b.address?.city || b.location || "Godda").trim();
      const cur = map.get(area) || { orders: 0, revenue: 0 };
      cur.orders += 1;
      if (b.status !== "cancelled") cur.revenue += Number(b.price || 0);
      map.set(area, cur);
    });
    return Array.from(map.entries())
      .map(([area, v]) => ({ area, ...v }))
      .sort((a, b) => b.orders - a.orders)
      .slice(0, 8);
  }, [currentBookings]);

  const qualitySummary = useMemo(() => {
    const rated = currentBookings.filter((b) => typeof b.rating === "number" && b.rating > 0);
    const avgRating = rated.length
      ? (rated.reduce((s, b) => s + Number(b.rating || 0), 0) / rated.length).toFixed(2)
      : "—";
    const openTk = tickets.filter((t) => t.status === "open").length;
    const progTk = tickets.filter((t) => t.status === "in_progress").length;
    const resolvedTk = tickets.filter(
      (t) => t.status === "resolved" || t.status === "closed"
    ).length;
    return {
      avgRating,
      ratedCount: rated.length,
      ticketChart: [
        { status: "Open", count: openTk },
        { status: "In progress", count: progTk },
        { status: "Resolved/Closed", count: resolvedTk },
      ],
    };
  }, [currentBookings, tickets]);

  const techLeaderboard = useMemo(() => {
    return providers.map((t) => {
      const tid = t._id || t.id || "";
      const assigned = currentBookings.filter((b) => b.technician?._id === tid);
      const completed = assigned.filter((b) => b.status === "completed");
      const earnings = completed.reduce((s, b) => s + Number(b.price || 0), 0);
      const ratings = completed
        .map((b) => b.rating)
        .filter((r): r is number => typeof r === "number" && r > 0);
      const avgRating = ratings.length
        ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1)
        : "—";
      const pct =
        assigned.length > 0
          ? Math.round((completed.length / assigned.length) * 100)
          : 0;
      return {
        id: tid,
        name: t.name,
        city: t.technicianProfile?.city || "—",
        totalJobs: assigned.length,
        completedJobs: completed.length,
        completionPct: pct,
        avgRating,
        earnings,
      };
    });
  }, [providers, currentBookings]);

  const handleFullExport = async () => {
    try {
      const from = toLocalDateKey(windowInfo.currentStart);
      const to = toLocalDateKey(windowInfo.currentEnd);
      await adminApi.downloadExportCsv(
        `/admin/reports/${tab}/export?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        `servigo-${tab}-report-${dateRange.preset}.csv`
      );
      onNotify(`Exported ${tab} report for ${windowInfo.label}.`);
      return;
    } catch {
      exportRowsToCsv(
        `servigo-full-report-${dateRange.preset}.csv`,
        ["Booking ID", "Date", "Service", "Category", "City", "Technician", "Payment", "Status", "Price"],
        currentBookings.map((b) => [
          b._id,
          formatDisplayDate(b.date),
          b.serviceName,
          b.category,
          b.address?.city || b.location || "",
          b.technician?.name || "Unassigned",
          b.paymentMethod,
          b.status,
          b.price,
        ])
      );
      onNotify(`Exported ${currentBookings.length} rows for ${windowInfo.label}.`);
    }
  };

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Operations Analytics & Reports"
        description={`Detailed breakdown across ${windowInfo.label.toLowerCase()} with table views and CSV exports per chart.`}
        actions={
          <button
            type="button"
            className="adm-primary-btn"
            onClick={handleFullExport}
          >
            Export filtered CSV
          </button>
        }
      />

      <div className="adm-report-tabs" role="tablist" aria-label="Report category">
        {(
          [
            ["revenue", "Revenue"],
            ["bookings", "Bookings"],
            ["quality", "Quality"],
            ["technicians", "Technicians"],
          ] as [ReportTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`adm-report-tab ${tab === key ? "is-active" : ""}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "revenue" && (
        <SectionErrorBoundary scope="Revenue Reports" key={`rev-${reportQuery.dataUpdatedAt}`}>
        {reportQuery.data?.summary && (
          <div className="adm-kpi-strip">
            <div className="adm-kpi-mini">
              <span>Completed value</span>
              <strong className="num">
                {formatINRFull(reportQuery.data.summary.completedValue || 0)}
              </strong>
            </div>
            <div className="adm-kpi-mini">
              <span>Collected (verified)</span>
              <strong className="num">
                {formatINRFull(reportQuery.data.summary.collectedVerified || 0)}
              </strong>
            </div>
            <div className="adm-kpi-mini">
              <span>Pending dues</span>
              <strong className="num">
                {formatINRFull(reportQuery.data.summary.pendingDues || 0)}
              </strong>
            </div>
            <div className="adm-kpi-mini">
              <span>Cash with technicians</span>
              <strong className="num">
                {formatINRFull(reportQuery.data.summary.cashWithTechnicians || 0)}
              </strong>
            </div>
            {(reportQuery.data.summary.refundedRevenue || 0) > 0 && (
              <div className="adm-kpi-mini">
                <span>Refunded</span>
                <strong className="num">
                  {formatINRFull(reportQuery.data.summary.refundedRevenue || 0)}
                </strong>
              </div>
            )}
          </div>
        )}
        <div className="adm-grid-2">
          <ChartCard
            title="Scheduled order value trajectory"
            subtitle="Includes completed & active bookings; verified collections tracked separately per booking"
            headline={formatINRCompact(revenueSummary.curr)}
            headlineTooltip={formatINRFull(revenueSummary.curr)}
            delta={dateRange.compare ? revenueSummary.delta : undefined}
            isEmpty={bucketSeries.length === 0}
            tableColumns={[
              { key: "label", label: "Window" },
              { key: "revenue", label: "Current (INR)" },
              { key: "prevRevenue", label: "Previous (INR)" },
            ]}
            tableRows={bucketSeries}
            onExportCsv={() =>
              exportRowsToCsv(
                "servigo-revenue-trend.csv",
                ["Window", "Current", "Previous"],
                bucketSeries.map((r) => [r.label, r.revenue, r.prevRevenue])
              )
            }
          >
            <div className="adm-chart-scroll">
              <div className={`adm-chart-box ${chartSpanCls}`}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                  <AreaChart data={bucketSeries} margin={{ top: 8, right: 12, left: 0, bottom: isDenseSeries ? 8 : 0 }}>
                    <CartesianGrid stroke="#e7ecea" vertical={false} />
                    <XAxis
                      dataKey="label"
                      interval={0}
                      angle={isDenseSeries ? -35 : 0}
                      textAnchor={isDenseSeries ? "end" : "middle"}
                      height={isDenseSeries ? 48 : 28}
                      tick={{ fontSize: isDenseSeries ? 11 : 12, fontFamily: "var(--font-num)" }}
                    />
                    <YAxis
                      width={52}
                      tick={{ fontSize: 12, fontFamily: "var(--font-num)" }}
                      tickFormatter={(v) => formatINRCompact(Number(v))}
                    />
                    <Tooltip content={<ReportTooltip isMoney />} />
                    {dateRange.compare && (
                      <Area
                        type="monotone"
                        dataKey="prevRevenue"
                        name="Previous"
                        stroke="#94a39e"
                        strokeDasharray="4 4"
                        fill="transparent"
                        isAnimationActive={false}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      name="Revenue"
                      stroke="#0a6c5b"
                      strokeWidth={2}
                      fill="#e8f5ef"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </ChartCard>

          <ChartCard
            title="Payment mode mix"
            subtitle="Order count across Cash, UPI & Card"
            isEmpty={paymentSplit.length === 0}
            tableColumns={[
              { key: "name", label: "Method" },
              { key: "value", label: "Orders" },
              { key: "amount", label: "Revenue (INR)" },
            ]}
            tableRows={paymentSplit}
            onExportCsv={() =>
              exportRowsToCsv(
                "servigo-payment-modes.csv",
                ["Method", "Orders", "Revenue"],
                paymentSplit.map((p) => [p.name, p.value, p.amount])
              )
            }
          >
            <div className="adm-donut-layout">
              <div className="adm-donut-box">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                  <PieChart>
                    <Pie
                      data={paymentSplit}
                      dataKey="value"
                      nameKey="name"
                      innerRadius="55%"
                      outerRadius="84%"
                      isAnimationActive={false}
                    >
                      {paymentSplit.map((e) => (
                        <Cell key={e.name} fill={e.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<ReportTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="adm-legend-list">
                {paymentSplit.map((p) => (
                  <li key={p.name} className="adm-legend-row tnum">
                    <span>{p.name}</span>
                    <strong>
                      {p.value} {p.value === 1 ? "order" : "orders"} · {formatINRFull(p.amount)}
                    </strong>
                  </li>
                ))}
              </ul>
            </div>
          </ChartCard>

          <ChartCard
            title="Revenue by category"
            isEmpty={byCategory.length === 0}
            tableColumns={[
              { key: "name", label: "Category" },
              { key: "orders", label: "Orders" },
              { key: "revenue", label: "Revenue (INR)" },
            ]}
            tableRows={byCategory}
            onExportCsv={() =>
              exportRowsToCsv(
                "servigo-category-revenue.csv",
                ["Category", "Orders", "Revenue"],
                byCategory.map((c) => [c.name, c.orders, c.revenue])
              )
            }
          >
            <div className="adm-chart-box">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                <BarChart data={byCategory}>
                  <CartesianGrid stroke="#e7ecea" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fontFamily: "var(--font-num)" }} />
                  <YAxis width={52} tick={{ fontSize: 12, fontFamily: "var(--font-num)" }} tickFormatter={(v) => formatINRCompact(Number(v))} />
                  <Tooltip content={<ReportTooltip isMoney />} />
                  <Bar dataKey="revenue" name="Revenue" fill="#0a6c5b" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>

          <ChartCard
            title="Top services"
            isEmpty={topServices.length === 0}
            tableColumns={[
              { key: "name", label: "Service" },
              { key: "orders", label: "Orders" },
              { key: "revenue", label: "Revenue (INR)" },
            ]}
            tableRows={topServices}
            onExportCsv={() =>
              exportRowsToCsv(
                "servigo-top-services.csv",
                ["Service", "Orders", "Revenue"],
                topServices.map((s) => [s.name, s.orders, s.revenue])
              )
            }
          >
            <div className="adm-chart-box">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                <BarChart data={topServices} layout="vertical" margin={{ left: 16 }}>
                  <CartesianGrid stroke="#e7ecea" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 12, fontFamily: "var(--font-num)" }} tickFormatter={(v) => formatINRCompact(Number(v))} />
                  <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 12 }} />
                  <Tooltip content={<ReportTooltip isMoney />} />
                  <Bar dataKey="revenue" name="Revenue" fill="#0e7490" radius={[0, 6, 6, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        </div>
        </SectionErrorBoundary>
      )}

      {tab === "bookings" && (
        <SectionErrorBoundary scope="Bookings Reports">
        <div className="adm-grid-2">
          <ChartCard
            title="Status distribution over time"
            isEmpty={bucketSeries.length === 0}
            tableColumns={[
              { key: "label", label: "Period" },
              { key: "completed", label: "Completed" },
              { key: "assigned", label: "Assigned" },
              { key: "pending", label: "Pending" },
              { key: "cancelled", label: "Cancelled" },
            ]}
            tableRows={bucketSeries}
            onExportCsv={() =>
              exportRowsToCsv(
                "servigo-status-buckets.csv",
                ["Period", "Completed", "Assigned", "Pending", "Cancelled"],
                bucketSeries.map((r) => [r.label, r.completed, r.assigned, r.pending, r.cancelled])
              )
            }
          >
            <div className="adm-chart-scroll">
              <div className={`adm-chart-box ${chartSpanCls}`}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                  <BarChart data={bucketSeries} margin={{ top: 8, right: 12, left: 0, bottom: isDenseSeries ? 8 : 0 }}>
                    <CartesianGrid stroke="#e7ecea" vertical={false} />
                    <XAxis
                      dataKey="label"
                      interval={0}
                      angle={isDenseSeries ? -35 : 0}
                      textAnchor={isDenseSeries ? "end" : "middle"}
                      height={isDenseSeries ? 48 : 28}
                      tick={{ fontSize: isDenseSeries ? 11 : 12, fontFamily: "var(--font-num)" }}
                    />
                    <YAxis width={36} tick={{ fontSize: 12, fontFamily: "var(--font-num)" }} />
                    <Tooltip content={<ReportTooltip />} />
                    <Bar dataKey="completed" stackId="s" name="Completed" fill="#0a6c5b" isAnimationActive={false} />
                    <Bar dataKey="assigned" stackId="s" name="Assigned" fill="#0e7490" isAnimationActive={false} />
                    <Bar dataKey="pending" stackId="s" name="Pending" fill="#d97706" isAnimationActive={false} />
                    <Bar dataKey="cancelled" stackId="s" name="Cancelled" fill="#ee7b42" isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </ChartCard>

          <ChartCard
            title="Cancellation rate trend"
            isEmpty={bucketSeries.length === 0}
            tableColumns={[
              { key: "label", label: "Period" },
              { key: "cancellationPct", label: "Cancelled %" },
            ]}
            tableRows={bucketSeries}
          >
            <div className="adm-chart-scroll">
              <div className={`adm-chart-box ${chartSpanCls}`}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                  <LineChart data={bucketSeries} margin={{ top: 8, right: 12, left: 0, bottom: isDenseSeries ? 8 : 0 }}>
                    <CartesianGrid stroke="#e7ecea" vertical={false} />
                    <XAxis
                      dataKey="label"
                      interval={0}
                      angle={isDenseSeries ? -35 : 0}
                      textAnchor={isDenseSeries ? "end" : "middle"}
                      height={isDenseSeries ? 48 : 28}
                      tick={{ fontSize: isDenseSeries ? 11 : 12, fontFamily: "var(--font-num)" }}
                    />
                    <YAxis width={42} unit="%" tick={{ fontSize: 12, fontFamily: "var(--font-num)" }} />
                    <Tooltip content={<ReportTooltip suffix="%" />} />
                    <Line
                      type="monotone"
                      dataKey="cancellationPct"
                      name="Cancelled %"
                      stroke="#ee7b42"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </ChartCard>

          <section className="adm-panel-card">
            <div className="adm-panel-head">
              <div>
                <h3>Busiest service areas</h3>
                <p>Locations sorted by order density</p>
              </div>
            </div>
            {busiestAreas.length === 0 ? (
              <div className="adm-panel-empty">No location records in selected range.</div>
            ) : (
              <div className="adm-mini-table-wrap">
                <table className="adm-mini-table tnum">
                  <thead>
                    <tr>
                      <th>Area / Locality</th>
                      <th>Orders</th>
                      <th>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {busiestAreas.map((a) => (
                      <tr key={a.area}>
                        <td>{a.area}</td>
                        <td>{a.orders}</td>
                        <td>{formatINRFull(a.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
        </SectionErrorBoundary>
      )}

      {tab === "quality" && (
        <SectionErrorBoundary scope="Quality Reports">
        <div className="adm-grid-2">
          <ChartCard
            title="Completion rate over time"
            isEmpty={bucketSeries.length === 0}
            tableColumns={[
              { key: "label", label: "Period" },
              { key: "completionPct", label: "Completion %" },
            ]}
            tableRows={bucketSeries}
          >
            <div className="adm-chart-scroll">
              <div className={`adm-chart-box ${chartSpanCls}`}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                  <LineChart data={bucketSeries} margin={{ top: 8, right: 12, left: 0, bottom: isDenseSeries ? 8 : 0 }}>
                    <CartesianGrid stroke="#e7ecea" vertical={false} />
                    <XAxis
                      dataKey="label"
                      interval={0}
                      angle={isDenseSeries ? -35 : 0}
                      textAnchor={isDenseSeries ? "end" : "middle"}
                      height={isDenseSeries ? 48 : 28}
                      tick={{ fontSize: isDenseSeries ? 11 : 12, fontFamily: "var(--font-num)" }}
                    />
                    <YAxis width={42} unit="%" tick={{ fontSize: 12, fontFamily: "var(--font-num)" }} />
                    <Tooltip content={<ReportTooltip suffix="%" />} />
                    <Line
                      type="monotone"
                      dataKey="completionPct"
                      name="Completion rate"
                      stroke="#0a6c5b"
                      strokeWidth={2.5}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </ChartCard>

          <ChartCard
            title="Support ticket distribution"
            subtitle={`Avg customer rating: ${qualitySummary.avgRating} (${qualitySummary.ratedCount} reviews)`}
            tableColumns={[
              { key: "status", label: "Status" },
              { key: "count", label: "Tickets" },
            ]}
            tableRows={qualitySummary.ticketChart}
          >
            <div className="adm-chart-box">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                <BarChart data={qualitySummary.ticketChart}>
                  <CartesianGrid stroke="#e7ecea" vertical={false} />
                  <XAxis dataKey="status" tick={{ fontSize: 12 }} />
                  <YAxis width={36} tick={{ fontSize: 12, fontFamily: "var(--font-num)" }} />
                  <Tooltip content={<ReportTooltip />} />
                  <Bar dataKey="count" name="Tickets" fill="#0e7490" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>
        </div>
        </SectionErrorBoundary>
      )}

      {tab === "technicians" && (
        <SectionErrorBoundary scope="Technician Reports">
        <div className="adm-grid-2">
          <ChartCard
            title="Technician workload distribution"
            isEmpty={techLeaderboard.length === 0}
            tableColumns={[
              { key: "name", label: "Technician" },
              { key: "totalJobs", label: "Assigned" },
              { key: "completedJobs", label: "Completed" },
              { key: "earnings", label: "Earnings (INR)" },
            ]}
            tableRows={techLeaderboard}
            onExportCsv={() =>
              exportRowsToCsv(
                "servigo-technician-leaderboard.csv",
                ["Technician", "City", "Assigned", "Completed", "Completion %", "Rating", "Earnings"],
                techLeaderboard.map((t) => [
                  t.name,
                  t.city,
                  t.totalJobs,
                  t.completedJobs,
                  `${t.completionPct}%`,
                  t.avgRating,
                  t.earnings,
                ])
              )
            }
          >
            <div className="adm-chart-box">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                <BarChart data={techLeaderboard}>
                  <CartesianGrid stroke="#e7ecea" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis width={36} tick={{ fontSize: 12, fontFamily: "var(--font-num)" }} />
                  <Tooltip content={<ReportTooltip />} />
                  <Bar dataKey="totalJobs" name="Assigned" fill="#0e7490" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="completedJobs" name="Completed" fill="#0a6c5b" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>

          <section className="adm-panel-card">
            <div className="adm-panel-head">
              <div>
                <h3>Technician leaderboard</h3>
                <p>Fulfillment rate &amp; verified earnings</p>
              </div>
            </div>
            {techLeaderboard.length === 0 ? (
              <div className="adm-panel-empty">No technicians registered.</div>
            ) : (
              <div className="adm-mini-table-wrap">
                <table className="adm-mini-table tnum">
                  <thead>
                    <tr>
                      <th>Technician</th>
                      <th>Jobs</th>
                      <th>Completion</th>
                      <th>Rating</th>
                      <th>Earnings</th>
                    </tr>
                  </thead>
                  <tbody>
                    {techLeaderboard.map((t) => (
                      <tr key={t.id}>
                        <td>{t.name}</td>
                        <td>
                          {t.completedJobs}/{t.totalJobs}
                        </td>
                        <td>{t.completionPct}%</td>
                        <td>{t.avgRating}</td>
                        <td>{formatINRFull(t.earnings)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
        </SectionErrorBoundary>
      )}
    </div>
  );
}
