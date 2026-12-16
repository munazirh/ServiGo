const nodemailer = require("nodemailer");
const { logger } = require("../config/logger");
const { AppError } = require("../middleware/resilience");

let testTransportHook = null;
const testCapturedOtps = new Map();

function setMailerTestHook(fn) {
  testTransportHook = typeof fn === "function" ? fn : null;
}

function getTestCapturedOtp(email) {
  if (process.env.NODE_ENV !== "test") return null;
  return testCapturedOtps.get(String(email || "").trim().toLowerCase()) || null;
}

function clearTestCapturedOtps() {
  testCapturedOtps.clear();
}

function getEmailAssetBaseUrl() {
  const raw = String(process.env.FRONTEND_URL || "https://servigo.me").trim();
  const first = raw.split(",")[0]?.trim() || "https://servigo.me";
  return first.replace(/\/+$/, "");
}

function buildEmailBrandLockup({ light = false } = {}) {
  const baseUrl = getEmailAssetBaseUrl();
  const logoSrc = `${baseUrl}/android-chrome-192x192.png?v=2`;
  const titleColor = light ? "#ffffff" : "#073d35";
  const accentColor = light ? "#d9f14d" : "#0a6c5b";
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:10px;">
    <tr>
      <td style="vertical-align:middle;padding-right:10px;">
        <img src="${escapeHtml(logoSrc)}" alt="ServiGo" width="34" height="34" style="display:block;border:0;border-radius:8px;outline:none;text-decoration:none;" />
      </td>
      <td style="vertical-align:middle;font-family:Inter,Arial,sans-serif;font-size:18px;font-weight:800;letter-spacing:-0.02em;color:${titleColor};">
        Servi<span style="color:${accentColor};">Go</span>
      </td>
    </tr>
  </table>`;
}

function escapeHtml(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getProviderName() {
  const raw = String(process.env.EMAIL_PROVIDER || "smtp").trim().toLowerCase();
  if (raw === "resend" || raw === "brevo" || raw === "smtp") return raw;
  return "smtp";
}

function isEmailProviderConfigured() {
  const provider = getProviderName();
  if (provider === "resend") return Boolean(process.env.RESEND_API_KEY);
  if (provider === "brevo") return Boolean(process.env.BREVO_API_KEY);
  return Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);
}

function parseFromHeader(fromRaw = "ServiGo <noreply@servigo.me>") {
  const str = String(fromRaw || "ServiGo <noreply@servigo.me>").trim();
  const match = str.match(/^(.+?)\s*<([^>]+)>$/);
  if (match) {
    return { name: match[1].replace(/^["']|["']$/g, "").trim(), email: match[2].trim() };
  }
  return { name: "ServiGo", email: str };
}

async function fetchWithRetry(url, init, timeoutMs = 8000) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (res.ok || (res.status >= 400 && res.status < 500)) {
        return res;
      }
      lastError = new Error(`Provider returned HTTP ${res.status}`);
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
    }
  }
  throw lastError || new Error("Email provider request failed");
}

async function sendViaResend({ to, from, subject, html, text }) {
  const res = await fetchWithRetry("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, html, text }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend error ${res.status}: ${body.slice(0, 160)}`);
  }
  return res.json().catch(() => ({ ok: true }));
}

async function sendViaBrevo({ to, from, subject, html, text }) {
  const sender = parseFromHeader(from);
  const res = await fetchWithRetry("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": process.env.BREVO_API_KEY,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      sender,
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: text,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Brevo error ${res.status}: ${body.slice(0, 160)}`);
  }
  return res.json().catch(() => ({ ok: true }));
}

async function sendViaSmtp({ to, from, subject, html, text }) {
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST || "smtp.gmail.com",
    port: Number(process.env.EMAIL_PORT || 587),
    secure: Number(process.env.EMAIL_PORT || 587) === 465,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
    disableFileAccess: true,
    disableUrlAccess: true,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });
  return transporter.sendMail({ from, to, subject, html, text });
}

function buildOtpTemplate({ name, code, purpose }) {
  const safeName = escapeHtml(name || "Customer");
  const safeCode = escapeHtml(code);
  const title =
    purpose === "signup_verify"
      ? "Verify your ServiGo email"
      : "Reset your ServiGo password";
  const subtitle =
    purpose === "signup_verify"
      ? "Enter this 6-digit verification code to activate your account."
      : "Enter this 6-digit verification code to set a new password.";

  const brandHeader = buildEmailBrandLockup({ light: true });
  const html = `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background:#f7faf8;font-family:Inter,Arial,sans-serif;color:#13231f;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e7ecea;border-radius:16px;overflow:hidden;">
    <div style="background:#073d35;padding:22px 24px;color:#ffffff;">
      ${brandHeader}
      <div style="font-size:12px;letter-spacing:1.2px;color:#d9f14d;font-weight:700;">SERVIGO SECURITY</div>
      <h1 style="margin:6px 0 0;font-size:20px;line-height:1.25;">${escapeHtml(title)}</h1>
    </div>
    <div style="padding:24px;">
      <p style="margin:0 0 12px;font-size:14px;">Hello <strong>${safeName}</strong>,</p>
      <p style="margin:0 0 20px;font-size:14px;color:#475550;line-height:1.5;">${escapeHtml(subtitle)}</p>
      <div style="background:#e8f5ef;border:1px dashed #0a6c5b;border-radius:12px;padding:18px;text-align:center;margin-bottom:20px;">
        <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#073d35;font-family:monospace;">${safeCode}</div>
      </div>
      <p style="margin:0 0 8px;font-size:13px;color:#475550;"><strong>Valid for 10 minutes.</strong> Never share this code with anyone, including ServiGo staff.</p>
      <p style="margin:0;font-size:12px;color:#596a64;">If you did not request this, ignore this email — your account stays safe.</p>
    </div>
  </div>
</body>
</html>`;

  const text = `ServiGo Security\n\nHello ${name || "Customer"},\n${subtitle}\n\nYour verification code: ${code}\n\nValid for 10 minutes. If you did not request this, ignore this email.`;
  return { subject: `${title} — ServiGo`, html, text };
}

function buildSecurityNoticeTemplate({ name, kind }) {
  const safeName = escapeHtml(name || "Customer");
  const isPwd = kind === "password_changed";
  const title = isPwd ? "Your ServiGo password was changed" : "Your ServiGo email is verified";
  const body = isPwd
    ? "Your account password was just updated. All active sessions have been signed out for security."
    : "Thank you for verifying your email address. You can now sign in and book appliance services.";
  const brandHeader = buildEmailBrandLockup({ light: false });
  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#f7faf8;font-family:Inter,Arial,sans-serif;color:#13231f;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e7ecea;border-radius:16px;padding:24px;">
    ${brandHeader}
    <h2 style="margin:0 0 12px;color:#073d35;">${escapeHtml(title)}</h2>
    <p style="margin:0 0 12px;font-size:14px;">Hello <strong>${safeName}</strong>,</p>
    <p style="margin:0 0 12px;font-size:14px;color:#475550;">${escapeHtml(body)}</p>
    <p style="margin:0;font-size:12px;color:#596a64;">If this wasn't you, contact ServiGo support immediately.</p>
  </div>
</body></html>`;
  const text = `Hello ${name || "Customer"},\n\n${body}\n\nIf this wasn't you, contact ServiGo support immediately.`;
  return { subject: `${title} | ServiGo`, html, text };
}

async function deliverEmail({ to, subject, html, text, devCodePreview, purpose }) {
  const from = process.env.EMAIL_FROM || "ServiGo <noreply@servigo.me>";
  const provider = getProviderName();
  const isProd = process.env.NODE_ENV === "production";
  const isDev = process.env.NODE_ENV === "development";
  const isTest = process.env.NODE_ENV === "test";

  if (isTest && devCodePreview) {
    testCapturedOtps.set(String(to || "").trim().toLowerCase(), {
      code: String(devCodePreview),
      purpose: String(purpose || ""),
      capturedAt: Date.now(),
    });
  }

  try {
    if (testTransportHook) {
      return await testTransportHook({ to, from, subject, html, text, provider });
    }

    if (isTest || !isEmailProviderConfigured()) {
      if (isProd) {
        throw new AppError(
          503,
          "EMAIL_NOT_CONFIGURED",
          "Email delivery is not configured on the server. Please contact support."
        );
      }
      if (isDev && devCodePreview) {
        console.log(`[DEV EMAIL OTP] to=${to} subject="${subject}" code=${devCodePreview}`);
      }
      return { mock: true, provider: "mock" };
    }

    if (provider === "resend") return await sendViaResend({ to, from, subject, html, text });
    if (provider === "brevo") return await sendViaBrevo({ to, from, subject, html, text });
    return await sendViaSmtp({ to, from, subject, html, text });
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.error({ provider, err: err?.message }, "Email delivery failed");
    throw new AppError(
      503,
      "EMAIL_SEND_FAILED",
      "Could not send verification email right now. Please try again shortly."
    );
  }
}

async function sendOtpEmail({ to, name, code, purpose }) {
  const tpl = buildOtpTemplate({ name, code, purpose });
  return deliverEmail({
    to,
    ...tpl,
    devCodePreview: code,
    purpose,
  });
}

async function sendSecurityNoticeEmail({ to, name, kind }) {
  if (!isEmailProviderConfigured() && !testTransportHook) {
    return { skipped: true };
  }
  const tpl = buildSecurityNoticeTemplate({ name, kind });
  try {
    return await deliverEmail({ to, ...tpl });
  } catch (err) {
    logger.warn({ kind, err: err?.message }, "Security notice email failed (non-fatal)");
    return { failed: true };
  }
}

async function sendPaymentReceiptEmail({
  to,
  name,
  bookingId,
  serviceName,
  amountInr,
  methodLabel,
  paymentRef,
}) {
  if (!to || (!isEmailProviderConfigured() && !testTransportHook)) {
    return { skipped: true };
  }
  const safeName = escapeHtml(name || "Customer");
  const safeService = escapeHtml(serviceName || "Service");
  const safeMethod = escapeHtml(methodLabel || "Online");
  const safeRef = escapeHtml(paymentRef || "");
  const formattedAmt = Number(amountInr || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  const brandHeader = buildEmailBrandLockup({ light: false });
  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#f7faf8;font-family:Inter,Arial,sans-serif;color:#13231f;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e7ecea;border-radius:16px;padding:24px;">
    ${brandHeader}
    <h2 style="margin:0 0 12px;color:#073d35;">Payment receipt confirmed</h2>
    <p style="margin:0 0 12px;font-size:14px;">Hello <strong>${safeName}</strong>,</p>
    <p style="margin:0 0 12px;font-size:14px;color:#475550;">Your payment of <strong>&#8377;${formattedAmt}</strong> for <strong>${safeService}</strong> (Booking #${escapeHtml(String(bookingId).slice(-6).toUpperCase())}) is confirmed.</p>
    <p style="margin:0 0 12px;font-size:13px;color:#596a64;">Method: ${safeMethod}${safeRef ? ` &middot; Ref: ${safeRef}` : ""}</p>
  </div>
</body></html>`;
  const text = `Hello ${name || "Customer"},\n\nYour payment of Rs. ${formattedAmt} for ${serviceName || "Service"} (Booking ${bookingId}) is confirmed.\nMethod: ${methodLabel || "Online"}${paymentRef ? ` (${paymentRef})` : ""}`;
  try {
    return await deliverEmail({
      to,
      subject: `Payment receipt: Rs. ${formattedAmt} | ServiGo`,
      html,
      text,
    });
  } catch (err) {
    logger.warn({ err: err?.message }, "Payment receipt email failed (non-fatal)");
    return { failed: true };
  }
}

module.exports = {
  getProviderName,
  isEmailProviderConfigured,
  setMailerTestHook,
  getTestCapturedOtp,
  clearTestCapturedOtps,
  sendOtpEmail,
  sendSecurityNoticeEmail,
  sendPaymentReceiptEmail,
  escapeHtml,
};
