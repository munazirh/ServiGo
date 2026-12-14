const IST_OFFSET_MS = 330 * 60 * 1000;

function maskAadhaar(value = "") {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length < 4) return "";
  return `XXXX-XXXX-${digits.slice(-4)}`;
}

function sanitizeUser(user) {
  if (!user) return null;
  const plain = typeof user.toObject === "function" ? user.toObject() : { ...user };
  delete plain.password;
  delete plain.__v;
  if (plain.technicianProfile) {
    const tp = { ...plain.technicianProfile };
    if (tp.aadhaarNumber) {
      tp.aadhaarNumber = maskAadhaar(tp.aadhaarNumber);
    }
    plain.technicianProfile = tp;
  }
  return plain;
}

function sanitizeProviderForList(provider) {
  const clean = sanitizeUser(provider);
  if (!clean || !clean.technicianProfile) return clean;
  const tp = { ...clean.technicianProfile };
  const hasIdProof = Boolean(tp.idProofPublicId || tp.idProofUrl);
  const hasSkillCertificate = Boolean(tp.skillCertificatePublicId || tp.skillCertificateUrl);
  tp.hasIdProof = hasIdProof;
  tp.hasSkillCertificate = hasSkillCertificate;
  tp.hasDocument = hasIdProof || hasSkillCertificate;
  delete tp.idProofUrl;
  delete tp.idProofPublicId;
  delete tp.skillCertificateUrl;
  delete tp.skillCertificatePublicId;
  clean.technicianProfile = tp;
  return clean;
}

function escapeRegex(value = "") {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function csvCell(val) {
  let s = String(val ?? "");
  if (/^[=+\-@\t\r]/.test(s) || /^[\t\r ]+[=+\-@]/.test(s)) {
    s = `'${s}`;
  }
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function normalizePhone(value = "") {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  if (digits.length === 13 && digits.startsWith("091")) return `+91${digits.slice(3)}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  return raw;
}

function toLegacy10Digit(value = "") {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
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
  maskAadhaar,
  sanitizeUser,
  sanitizeProviderForList,
  escapeRegex,
  csvCell,
  normalizePhone,
  toLegacy10Digit,
  isValidIndianPhone,
  parseIstDayStart,
  parseIstDayEnd,
  getTodayIstDateString,
  resolveIstRange,
  computePreviousRange,
};
