import type { DatePreset, DateRangeState } from "../types";

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₹${Math.round(safe).toLocaleString("en-IN")}`;
}

export const formatINRFull = formatINR;

export function formatCompact(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? "-" : "";
  if (abs >= 1_00_00_000) {
    return `${sign}₹${(abs / 1_00_00_000).toFixed(2).replace(/\.00$/, "")}Cr`;
  }
  if (abs >= 1_00_000) {
    return `${sign}₹${(abs / 1_00_000).toFixed(2).replace(/\.00$/, "")}L`;
  }
  return formatINR(safe);
}

export const formatINRCompact = formatCompact;

export function formatPercent(value: number, total?: number): string {
  if (total !== undefined) {
    if (!total || !Number.isFinite(total)) return "0%";
    return `${Math.round((value / total) * 100)}%`;
  }
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  return `${safe}%`;
}

export function formatDate(input?: string | Date | null): string {
  if (!input) return "—";
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return String(input);
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function imageUrl(
  rawUrl?: string,
  opts: { w?: number; h?: number; fit?: "fill" | "fit" | "limit" } = {}
): string {
  const url = String(rawUrl || "").trim();
  if (!url) return "";
  // Inject Cloudinary transformations only for res.cloudinary.com URLs
  const match = url.match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/i);
  if (!match) return url;
  const [, prefix, rest] = match;
  // Avoid double-transforming if transformations already exist
  if (/^(f_|q_|w_|h_|c_)/.test(rest.split("/")[0] || "")) return url;
  const parts = ["f_auto", "q_auto"];
  if (opts.w) parts.push(`w_${Math.round(opts.w)}`);
  if (opts.h) parts.push(`h_${Math.round(opts.h)}`);
  if (opts.w || opts.h) parts.push(`c_${opts.fit || "fill"}`);
  return `${prefix}${parts.join(",")}/${rest}`;
}

export function computeDeltaPct(current: number, previous: number): {
  pct: number;
  direction: "up" | "down" | "flat";
  label: string;
} {
  if (previous === 0) {
    if (current === 0) return { pct: 0, direction: "flat", label: "0% vs prev" };
    return { pct: 100, direction: "up", label: "+100% vs prev" };
  }
  const raw = Math.round(((current - previous) / Math.abs(previous)) * 100);
  if (raw === 0) return { pct: 0, direction: "flat", label: "0% vs prev" };
  return {
    pct: Math.abs(raw),
    direction: raw > 0 ? "up" : "down",
    label: `${raw > 0 ? "+" : "-"}${Math.abs(raw)}% vs prev`,
  };
}

export const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  month: "This month",
  all: "All time",
  custom: "Custom range",
};

export interface ResolvedDateWindow {
  currentStart: Date;
  currentEnd: Date;
  prevStart: Date;
  prevEnd: Date;
  label: string;
}

export function toLocalDateKey(d: Date): string {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${yr}-${mo}-${day}`;
}

export function formatDayAxisLabel(dateKey: string): string {
  const parsed = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateKey;
  return parsed.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function buildDailyRangeDays(
  start: Date,
  end: Date
): Array<{ key: string; label: string; startMs: number; endMs: number }> {
  const endMs = end.getTime();
  const totalDays = Math.max(1, Math.ceil((endMs - start.getTime() + 1) / 86_400_000));
  const capDays = 365;
  const cursor = new Date(
    totalDays > capDays ? endMs - (capDays - 1) * 86_400_000 : start.getTime()
  );
  cursor.setHours(0, 0, 0, 0);

  const out: Array<{ key: string; label: string; startMs: number; endMs: number }> = [];
  while (cursor.getTime() <= endMs && out.length < capDays) {
    const dayStart = cursor.getTime();
    const dayEnd = dayStart + 86_400_000 - 1;
    const key = toLocalDateKey(cursor);
    out.push({
      key,
      label: formatDayAxisLabel(key),
      startMs: dayStart,
      endMs: dayEnd,
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

export function resolveDateWindow(state: DateRangeState): ResolvedDateWindow {
  const now = new Date();
  const endOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999
  );
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  );

  let currentStart = new Date(startOfToday);
  let currentEnd = new Date(endOfToday);

  if (state.preset === "today") {
    currentStart = new Date(startOfToday);
  } else if (state.preset === "7d") {
    currentStart = new Date(startOfToday.getTime() - 6 * 86_400_000);
  } else if (state.preset === "30d") {
    currentStart = new Date(startOfToday.getTime() - 29 * 86_400_000);
  } else if (state.preset === "90d") {
    currentStart = new Date(startOfToday.getTime() - 89 * 86_400_000);
  } else if (state.preset === "month") {
    currentStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  } else if (state.preset === "all") {
    currentStart = new Date(2020, 0, 1, 0, 0, 0, 0);
  } else if (state.preset === "custom" && state.customFrom && state.customTo) {
    const f = new Date(`${state.customFrom}T00:00:00`);
    const t = new Date(`${state.customTo}T23:59:59`);
    if (!Number.isNaN(f.getTime()) && !Number.isNaN(t.getTime()) && f <= t) {
      currentStart = f;
      currentEnd = t;
    }
  }

  const spanMs = Math.max(86_400_000, currentEnd.getTime() - currentStart.getTime() + 1);
  const prevEnd = new Date(currentStart.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - spanMs + 1);

  return {
    currentStart,
    currentEnd,
    prevStart,
    prevEnd,
    label: DATE_PRESET_LABELS[state.preset],
  };
}

export function parseItemDate(dateStr?: string, createdAt?: string): Date | null {
  if (dateStr && /^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    const parsed = new Date(`${dateStr.slice(0, 10)}T12:00:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (createdAt) {
    const parsed = new Date(createdAt);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

export function isWithinWindow(date: Date | null, start: Date, end: Date): boolean {
  if (!date) return false;
  const t = date.getTime();
  return t >= start.getTime() && t <= end.getTime();
}

export function formatRelativeTime(input?: string): string {
  if (!input) return "—";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return input;
  const diffSec = Math.round((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60 && diffSec >= -60) return "Just now";
  if (diffSec < 0) {
    const absMin = Math.round(Math.abs(diffSec) / 60);
    if (absMin < 60) return `In ${absMin}m`;
    const absHr = Math.round(absMin / 60);
    if (absHr < 24) return `In ${absHr}h`;
    return `In ${Math.round(absHr / 24)}d`;
  }
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86_400);
  if (days < 30) return `${days}d ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function formatAbsoluteTime(input?: string): string {
  if (!input) return "";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return input;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: (string | number)[][]
) {
  const escape = (val: string | number) => {
    let str = String(val ?? "");
    if (/^[=+\-@\t\r]/.test(str) || /^[\t\r ]+[=+\-@]/.test(str)) {
      str = `'${str}`;
    }
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csv = [
    headers.map(escape).join(","),
    ...rows.map((r) => r.map(escape).join(",")),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  return false;
}
