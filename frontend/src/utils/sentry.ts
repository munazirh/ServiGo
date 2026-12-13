import * as Sentry from "@sentry/react";

const SENSITIVE_KEY_RE =
  /^(authorization|cookie|password|newpassword|token|resettoken|otp|code|phone|email|address|addressline1|addressline2|location|aadhaar|aadhaarnumber|pannumber)$/i;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(\+91[\s-]?)?[6-9]\d{9}\b/g;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{3,}\.[A-Za-z0-9_-]{3,}\b/g;

function scrubStr(val: string): string {
  return val
    .replace(JWT_RE, "[REDACTED_JWT]")
    .replace(EMAIL_RE, "[REDACTED_EMAIL]")
    .replace(PHONE_RE, "[REDACTED_PHONE]");
}

function scrubValue(input: unknown, depth = 0): unknown {
  if (input === null || input === undefined || depth > 8) return input;
  if (typeof input === "string") return scrubStr(input);
  if (typeof input !== "object") return input;
  if (Array.isArray(input)) return input.map((v) => scrubValue(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEY_RE.test(k) ? "[REDACTED]" : scrubValue(v, depth + 1);
  }
  return out;
}

let sentryActive = false;

export function initFrontendSentry() {
  const dsn = String(import.meta.env.VITE_SENTRY_DSN || "").trim();
  if (!dsn || sentryActive) return;

  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    tracesSampleRate: 0.05,
    beforeSend(event) {
      if (event.user) {
        event.user = event.user.id ? { id: String(event.user.id) } : undefined;
      }
      if (event.request) {
        event.request.headers = event.request.headers
          ? (scrubValue(event.request.headers) as Record<string, string>)
          : undefined;
        event.request.data = scrubValue(event.request.data);
      }
      if (event.extra) {
        event.extra = scrubValue(event.extra) as Record<string, unknown>;
      }
      if (event.exception?.values) {
        event.exception.values = event.exception.values.map((v) => ({
          ...v,
          value: v.value ? scrubStr(v.value) : v.value,
        }));
      }
      return event;
    },
    beforeBreadcrumb(breadcrumb) {
      return scrubValue(breadcrumb) as Sentry.Breadcrumb;
    },
  });
  sentryActive = true;
}

export function captureFrontendException(err: unknown) {
  if (!sentryActive) return;
  Sentry.captureException(err);
}
