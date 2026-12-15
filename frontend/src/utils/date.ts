/**
 * Shared, crash-proof date formatting utilities for all ServiGo portals.
 * Formats user-visible dates strictly as DD-MM-YYYY without breaking internal
 * ISO (YYYY-MM-DD) API payloads, date inputs, or chronological sorting.
 */

const IST_TIMEZONE = "Asia/Kolkata";

/** Format any valid ISO string, YYYY-MM-DD string, Date, or timestamp as DD-MM-YYYY. */
export function formatDisplayDate(input?: string | Date | number | null): string {
  if (input === null || input === undefined || input === "") return "—";
  try {
    if (typeof input === "string") {
      const trimmed = input.trim();
      if (!trimmed) return "—";
      // Already DD-MM-YYYY
      if (/^\d{2}-\d{2}-\d{4}$/.test(trimmed)) return trimmed;
      // Pure YYYY-MM-DD (avoid timezone shifts across midnight)
      const pureIso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
      if (pureIso) {
        return `${pureIso[3]}-${pureIso[2]}-${pureIso[1]}`;
      }
    }

    const d = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(d.getTime())) {
      return typeof input === "string" ? input : "—";
    }

    const parts = new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone: IST_TIMEZONE,
    }).formatToParts(d);

    const day = parts.find((p) => p.type === "day")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const year = parts.find((p) => p.type === "year")?.value;
    if (day && month && year) {
      return `${day}-${month}-${year}`;
    }

    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}-${mm}-${yyyy}`;
  } catch {
    return typeof input === "string" ? input : "—";
  }
}

/** Format a date/timestamp safely as "DD-MM-YYYY, hh:mm AM/PM". */
export function formatDisplayDateTime(input?: string | Date | number | null): string {
  if (input === null || input === undefined || input === "") return "—";
  try {
    const d = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(d.getTime())) {
      return formatDisplayDate(input);
    }
    const datePart = formatDisplayDate(d);
    const timePart = d.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: IST_TIMEZONE,
    });
    return `${datePart}, ${timePart}`;
  } catch {
    return formatDisplayDate(input);
  }
}
