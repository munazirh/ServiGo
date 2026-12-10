const IST_OFFSET_MS = 330 * 60 * 1000;

function sanitizeUser(user) {
  if (!user) return null;
  const plain = typeof user.toObject === "function" ? user.toObject() : { ...user };
  delete plain.password;
  delete plain.__v;
  return plain;
}

function escapeRegex(value = "") {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizePhone(value = "") {
  const digits = String(value).replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  if (digits.length === 13 && digits.startsWith("091")) return `+91${digits.slice(3)}`;
  return String(value).trim();
}

function toLegacy10Digit(value = "") {
  return String(value).replace(/\D/g, "").slice(-10);
}

function isValidIndianPhone(value = "") {
  return /^(\+91\d{10}|\d{10})$/.test(String(value));
}

// Convert YYYY-MM-DD in IST (Asia/Kolkata) to UTC Date bounds
function parseIstDayStart(dateStr) {
  const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const utcMidnight = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  return new Date(utcMidnight - IST_OFFSET_MS);
}

function parseIstDayEnd(dateStr) {
  const start = parseIstDayStart(dateStr);
  if (!start) return null;
  return new Date(start.getTime() + 86_400_000 - 1);
}

function getTodayIstDateString(now = new Date()) {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return ist.toISOString().slice(0, 10);
}

function resolveIstRange({ from, to, days = 30 }) {
  const todayStr = getTodayIstDateString();
  const endDate = parseIstDayEnd(to) || parseIstDayEnd(todayStr);
  let startDate = parseIstDayStart(from);
  if (!startDate) {
    startDate = new Date(endDate.getTime() - (Math.max(1, days) * 86_400_000) + 1);
  }
  if (startDate > endDate) {
    const swap = startDate;
    startDate = new Date(endDate.getTime() - 86_400_000 + 1);
    return { currentStart: startDate, currentEnd: swap };
  }
  return { currentStart: startDate, currentEnd: endDate };
}

function computePreviousRange(currentStart, currentEnd) {
  const spanMs = Math.max(86_400_000, currentEnd.getTime() - currentStart.getTime() + 1);
  const prevEnd = new Date(currentStart.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - spanMs + 1);
  return { prevStart, prevEnd };
}

module.exports = {
  IST_OFFSET_MS,
  sanitizeUser,
  escapeRegex,
  normalizePhone,
  toLegacy10Digit,
  isValidIndianPhone,
  parseIstDayStart,
  parseIstDayEnd,
  getTodayIstDateString,
  resolveIstRange,
  computePreviousRange,
};
