const Sentry = require("@sentry/node");

let initialized = false;

const SENSITIVE_KEY_RE =
  /^(authorization|cookie|set-cookie|password|newpassword|token|resettoken|otp|code|codehash|secret|mongouri|jwt|phone|customerphone|email|customeremail|address|addressline1|addressline2|landmark|pincode|location|aadhaar|aadhaarnumber|pannumber|idproofurl|skillcertificateurl|x-forwarded-for)$/i;

const EMAIL_VALUE_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_VALUE_RE = /(\+91[\s-]?)?[6-9]\d{9}\b/g;
const JWT_VALUE_RE = /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{3,}\.[A-Za-z0-9_-]{3,}\b/g;

function scrubString(str) {
  return String(str)
    .replace(JWT_VALUE_RE, "[REDACTED_JWT]")
    .replace(EMAIL_VALUE_RE, "[REDACTED_EMAIL]")
    .replace(PHONE_VALUE_RE, "[REDACTED_PHONE]");
}

function scrubPii(value, depth = 0) {
  if (value === null || value === undefined || depth > 8) return value;
  if (typeof value === "string") return scrubString(value);
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => scrubPii(item, depth + 1));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = scrubPii(v, depth + 1);
    }
  }
  return out;
}

function scrubSentryEvent(event) {
  if (!event || typeof event !== "object") return event;
  const copy = { ...event };

  if (copy.user && typeof copy.user === "object") {
    copy.user = copy.user.id ? { id: String(copy.user.id) } : undefined;
  }
  if (copy.request && typeof copy.request === "object") {
    copy.request = {
      ...copy.request,
      headers: copy.request.headers ? scrubPii(copy.request.headers) : undefined,
      data: copy.request.data ? scrubPii(copy.request.data) : undefined,
      query_string: typeof copy.request.query_string === "string"
        ? scrubString(copy.request.query_string)
        : copy.request.query_string,
      cookies: undefined,
    };
  }
  if (Array.isArray(copy.breadcrumbs)) {
    copy.breadcrumbs = copy.breadcrumbs.map((b) => scrubPii(b));
  }
  if (copy.extra) copy.extra = scrubPii(copy.extra);
  if (copy.contexts) copy.contexts = scrubPii(copy.contexts);
  if (copy.exception?.values) {
    copy.exception = {
      ...copy.exception,
      values: copy.exception.values.map((ex) => ({
        ...ex,
        value: ex.value ? scrubString(ex.value) : ex.value,
      })),
    };
  }
  return copy;
}

function isSentryEnabled() {
  return Boolean(String(process.env.SENTRY_DSN || "").trim());
}

function initSentry() {
  const dsn = String(process.env.SENTRY_DSN || "").trim();
  if (!dsn || initialized) return false;

  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV || "development",
    sendDefaultPii: false,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE || 0.05),
    beforeSend(event) {
      return scrubSentryEvent(event);
    },
    beforeBreadcrumb(breadcrumb) {
      return scrubPii(breadcrumb);
    },
  });
  initialized = true;
  return true;
}

function captureSentryException(err, extra = {}) {
  if (!isSentryEnabled() || !initialized) return;
  Sentry.withScope((scope) => {
    const cleanExtra = scrubPii(extra);
    for (const [k, v] of Object.entries(cleanExtra || {})) {
      scope.setExtra(k, v);
    }
    Sentry.captureException(err);
  });
}

module.exports = {
  initSentry,
  isSentryEnabled,
  captureSentryException,
  scrubPii,
  scrubSentryEvent,
};
