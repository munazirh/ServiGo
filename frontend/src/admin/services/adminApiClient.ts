import type {
  AuthUser,
  BookingItem,
  BookingPaymentSummary,
  CashLedgerTechnician,
  CashSettlementItem,
  PaymentLedgerItem,
  ProductItem,
  ServiceItem,
  TicketItem,
} from "../../types";
import {
  BookingDetailSchema,
  DashboardPayloadSchema,
  User360Schema,
  validateApiResponse,
} from "../../shared/validation/schemas";

const PRODUCTION_API_FALLBACK = "https://servigo-j26l.onrender.com/api";

function resolveAdminApiBase(): string {
  const configured =
    import.meta.env.VITE_API_URL ||
    import.meta.env.VITE_API_BASE_URL ||
    "";
  if (configured) {
    const trimmed = configured.trim().replace(/\/+$/, "");
    if (!trimmed || trimmed === "/api") return "/api";
    return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
  }
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    if (
      host === "servigo.me" ||
      host === "www.servigo.me" ||
      host.endsWith(".vercel.app")
    ) {
      return PRODUCTION_API_FALLBACK;
    }
  }
  return "/api";
}

export const ADMIN_API_BASE = resolveAdminApiBase();

export class AdminApiError extends Error {
  code: string;
  status: number;
  requestId?: string;
  retryAfterSec?: number;

  constructor({
    code,
    message,
    status,
    requestId,
    retryAfterSec,
  }: {
    code: string;
    message: string;
    status: number;
    requestId?: string;
    retryAfterSec?: number;
  }) {
    super(message);
    this.name = "AdminApiError";
    this.code = code;
    this.status = status;
    this.requestId = requestId;
    this.retryAfterSec = retryAfterSec;
  }
}

let onUnauthorizedCallback: (() => void) | null = null;
export function setAdminUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorizedCallback = fn;
}

function getAuthToken(): string {
  try {
    return localStorage.getItem("token") || "";
  } catch {
    return "";
  }
}

function jitterDelay(attempt: number): number {
  const base = Math.min(4000, 350 * 2 ** attempt);
  const jitter = Math.floor(Math.random() * 180);
  return base + jitter;
}

export async function adminFetch<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const method = options.method || "GET";
  const timeoutMs = options.timeoutMs || 15000;
  const maxRetries = method === "GET" ? 2 : 0;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) controller.abort();
      else options.signal.addEventListener("abort", abortFromCaller, { once: true });
    }
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (options.body !== undefined) headers["Content-Type"] = "application/json";
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch(`${ADMIN_API_BASE}${path}`, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const reqId = res.headers.get("x-request-id") || undefined;
      const payload = await res.json().catch(() => ({}));

      if (res.status === 401) {
        onUnauthorizedCallback?.();
        throw new AdminApiError({
          code: payload.code || "UNAUTHORIZED",
          message: payload.message || "Your session expired. Please sign in again.",
          status: 401,
          requestId: payload.requestId || reqId,
        });
      }

      if (res.status === 403) {
        throw new AdminApiError({
          code: payload.code || "FORBIDDEN",
          message: payload.message || "You do not have permission for this action.",
          status: 403,
          requestId: payload.requestId || reqId,
        });
      }

      if (res.status === 429) {
        const retryHeader = Number(res.headers.get("retry-after") || "0");
        throw new AdminApiError({
          code: "RATE_LIMITED",
          message:
            retryHeader > 0
              ? `Too many requests. Retry in ${retryHeader}s.`
              : payload.message || "Too many requests. Please slow down.",
          status: 429,
          requestId: payload.requestId || reqId,
          retryAfterSec: retryHeader || undefined,
        });
      }

      if (!res.ok) {
        const apiErr = new AdminApiError({
          code: payload.code || `HTTP_${res.status}`,
          message: payload.message || "Request failed.",
          status: res.status,
          requestId: payload.requestId || reqId,
        });
        if (res.status >= 500 && attempt < maxRetries) {
          lastErr = apiErr;
          await new Promise((r) => setTimeout(r, jitterDelay(attempt)));
          continue;
        }
        throw apiErr;
      }

      return payload as T;
    } catch (err) {
      if (err instanceof AdminApiError) {
        throw err;
      }
      if (err instanceof DOMException && err.name === "AbortError") {
        if (options.signal?.aborted) {
          throw err;
        }
        lastErr = new AdminApiError({
          code: "REQUEST_TIMEOUT",
          message: "Request timed out. Check your connection.",
          status: 504,
        });
      } else {
        lastErr = new AdminApiError({
          code: "NETWORK_ERROR",
          message: "Unable to reach the server.",
          status: 0,
        });
      }

      if (attempt < maxRetries && !options.signal?.aborted) {
        await new Promise((r) => setTimeout(r, jitterDelay(attempt)));
        continue;
      }
      throw lastErr;
    } finally {
      window.clearTimeout(timer);
      options.signal?.removeEventListener("abort", abortFromCaller);
    }
  }

  throw lastErr;
}

export interface UploadedImageResult {
  url: string;
  secureUrl: string;
  publicId: string;
  width?: number;
  height?: number;
  bytes?: number;
  storage?: "cloudinary" | "local";
}

export function uploadAdminImageWithProgress({
  file,
  kind,
  onProgress,
  signal,
}: {
  file: File;
  kind: "services" | "products" | "avatars";
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<UploadedImageResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${ADMIN_API_BASE}/admin/uploads/image?kind=${encodeURIComponent(kind)}`);
    const token = getAuthToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.timeout = 45000;

    const handleAbort = () => {
      xhr.abort();
      reject(
        new AdminApiError({
          code: "UPLOAD_ABORTED",
          message: "Image upload cancelled.",
          status: 0,
        })
      );
    };
    if (signal) {
      if (signal.aborted) return handleAbort();
      signal.addEventListener("abort", handleAbort, { once: true });
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      signal?.removeEventListener("abort", handleAbort);
      onProgress?.(100);
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({
          url: String(data.url || data.secureUrl || data.imageUrl || ""),
          secureUrl: String(data.secureUrl || data.url || data.imageUrl || ""),
          publicId: String(data.publicId || ""),
          width: typeof data.width === "number" ? data.width : undefined,
          height: typeof data.height === "number" ? data.height : undefined,
          bytes: typeof data.bytes === "number" ? data.bytes : undefined,
          storage: data.storage === "cloudinary" ? "cloudinary" : "local",
        });
      } else {
        reject(
          new AdminApiError({
            code: String(data.code || `HTTP_${xhr.status}`),
            message: String(data.message || "Image upload failed."),
            status: xhr.status,
            requestId: typeof data.requestId === "string" ? data.requestId : undefined,
          })
        );
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener("abort", handleAbort);
      reject(
        new AdminApiError({
          code: "NETWORK_ERROR",
          message: "Network failure while uploading image.",
          status: 0,
        })
      );
    };

    xhr.ontimeout = () => {
      signal?.removeEventListener("abort", handleAbort);
      reject(
        new AdminApiError({
          code: "UPLOAD_TIMEOUT",
          message: "Upload timed out. Check connection or image size.",
          status: 504,
        })
      );
    };

    const form = new FormData();
    form.append("image", file);
    xhr.send(form);
  });
}

// ==================== Typed Endpoint Helpers ====================
export interface BackendDashboardPayload {
  range: { from: string; to: string; timezone: string; compare: boolean };
  totals: {
    bookings: number;
    revenue: number;
    completedValue?: number;
    collectedVerified?: number;
    markedPaidUnverified?: number;
    paidRevenue: number;
    pendingRevenue: number;
    pendingDues?: number;
    cashWithTechnicians?: number;
    refundedRevenue?: number;
    completed: number;
    assigned: number;
    pending: number;
    cancelled: number;
    completionRate: number;
    avgOrderValue: number;
    newCustomers: number;
    totalCustomers: number;
    activeServices: number;
    approvedTechnicians: number;
    totalTechnicians: number;
  };
  deltas: {
    bookingsPct: number;
    revenuePct: number;
    completionRatePct: number;
    aovPct: number;
    newCustomersPct: number;
  } | null;
  timeSeries: Array<{
    date: string;
    revenue: number;
    bookings: number;
    prevRevenue: number;
    prevBookings: number;
  }>;
  statusBreakdown: Record<"pending" | "assigned" | "completed" | "cancelled", number>;
  funnel: Record<"placed" | "assigned" | "completed" | "cancelled", number>;
  topCategories: Array<{ category: string; revenue: number; bookings: number; sharePct: number }>;
  paymentSplit: Array<{ method: string; count: number; revenue: number }>;
  needsAttention: {
    pendingBookings: number;
    pendingProviders: number;
    activeTickets: number;
    lowStockProducts: number;
  };
  unassignedToday: BookingItem[];
  technicianWorkload: Array<{
    id: string;
    name: string;
    city: string;
    jobs: number;
    available: boolean;
  }>;
  demandHeatmap: Array<{ dayOfWeek: number; hour: number; count: number }>;
}

export const adminApi = {
  checkReady: (signal?: AbortSignal) =>
    adminFetch<{ status: string; db: string }>("/ready", { signal, timeoutMs: 5000 }),

  getDashboard: async (params: { from?: string; to?: string; compare?: boolean; signal?: AbortSignal }) => {
    const qs = new URLSearchParams();
    if (params.from) qs.set("from", params.from);
    if (params.to) qs.set("to", params.to);
    qs.set("compare", params.compare === false ? "false" : "true");
    const raw = await adminFetch<BackendDashboardPayload>(`/admin/dashboard?${qs.toString()}`, {
      signal: params.signal,
    });
    return validateApiResponse(
      DashboardPayloadSchema,
      raw,
      "admin dashboard"
    ) as unknown as BackendDashboardPayload;
  },

  searchAll: (q: string, signal?: AbortSignal) =>
    adminFetch<{
      query: string;
      bookings: BookingItem[];
      customers: AuthUser[];
      technicians: AuthUser[];
      services: ServiceItem[];
      tickets: TicketItem[];
    }>(`/admin/search?q=${encodeURIComponent(q)}`, { signal }),

  getActivity: (limit = 20, signal?: AbortSignal) =>
    adminFetch<{
      data: Array<{
        id: string;
        kind: "booking" | "ticket" | "technician" | "customer" | "audit";
        title: string;
        detail: string;
        entityId: string;
        timestamp: string;
      }>;
    }>(`/admin/activity?limit=${limit}`, { signal }),

  getBookingDetail: async (id: string, signal?: AbortSignal) => {
    const raw = await adminFetch<{ booking: BookingItem & { internalNotes?: string }; audits: unknown[] }>(
      `/admin/bookings/${id}`,
      { signal }
    );
    return validateApiResponse(
      BookingDetailSchema,
      raw,
      "booking detail"
    ) as unknown as { booking: BookingItem & { internalNotes?: string }; audits: unknown[] };
  },

  saveBookingNotes: (id: string, internalNotes: string) =>
    adminFetch<{ message: string; booking: BookingItem & { internalNotes?: string } }>(
      `/admin/bookings/${id}/notes`,
      { method: "PATCH", body: { internalNotes } }
    ),

  bulkUpdateBookings: (body: {
    ids: string[];
    action: "assign" | "status";
    technicianId?: string;
    status?: BookingItem["status"];
  }) => adminFetch<{ processed: number; succeeded: number; failed: number }>("/admin/bookings/bulk", { method: "POST", body }),

  softDeleteService: (id: string) =>
    adminFetch<{ message: string }>(`/admin/services/${id}`, { method: "DELETE" }),

  getProviderDetail: (id: string, signal?: AbortSignal) =>
    adminFetch<{
      provider: AuthUser;
      stats: { totalJobs: number; completedJobs: number; activeJobs: number; earnings: number; avgRating: number | null };
      recentJobs: BookingItem[];
    }>(`/admin/providers/${id}`, { signal }),

  getUser360: async (id: string, signal?: AbortSignal) => {
    const raw = await adminFetch<{
      user: AuthUser;
      stats: { totalOrders: number; lifetimeSpend: number; lastBookingDate: string | null; totalTickets: number };
      bookings: BookingItem[];
      tickets: TicketItem[];
    }>(`/admin/users/${id}/360`, { signal });
    return validateApiResponse(User360Schema, raw, "customer 360") as unknown as {
      user: AuthUser;
      stats: { totalOrders: number; lifetimeSpend: number; lastBookingDate: string | null; totalTickets: number };
      bookings: BookingItem[];
      tickets: TicketItem[];
    };
  },

  getReport: <T = Record<string, unknown>>(
    type: "revenue" | "bookings" | "quality" | "technicians",
    params: { from?: string; to?: string; compare?: boolean; signal?: AbortSignal }
  ) => {
    const qs = new URLSearchParams();
    if (params.from) qs.set("from", params.from);
    if (params.to) qs.set("to", params.to);
    qs.set("compare", params.compare === false ? "false" : "true");
    return adminFetch<T>(`/admin/reports/${type}?${qs.toString()}`, { signal: params.signal });
  },

  downloadExportCsv: async (path: string, filename: string) => {
    const token = getAuthToken();
    const res = await fetch(`${ADMIN_API_BASE}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new AdminApiError({
        code: `HTTP_${res.status}`,
        message: "Failed to download CSV export.",
        status: res.status,
      });
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },

  // ==================== PAYMENTS, CHARGES & CASH SETTLEMENTS ====================

  getBookingPaymentSummary: (bookingId: string, signal?: AbortSignal) =>
    adminFetch<BookingPaymentSummary>(`/bookings/${bookingId}/payment-summary`, { signal }),

  addBookingCharge: (
    bookingId: string,
    body: {
      type: "extra_service" | "part" | "custom" | "discount" | "adjustment";
      name: string;
      serviceId?: string | null;
      productId?: string | null;
      amountPaise?: number;
      amountInr?: number;
      reason: string;
    }
  ) =>
    adminFetch<{ message: string; totals: BookingPaymentSummary["totals"]; paymentState: string }>(
      `/bookings/${bookingId}/charges`,
      { method: "POST", body }
    ),

  removeBookingCharge: (bookingId: string, chargeId: string) =>
    adminFetch<{ message: string; totals: BookingPaymentSummary["totals"]; paymentState: string }>(
      `/bookings/${bookingId}/charges/${encodeURIComponent(chargeId)}`,
      { method: "DELETE" }
    ),

  confirmBookingFinalAmount: (bookingId: string) =>
    adminFetch<{ message: string; totals: BookingPaymentSummary["totals"]; paymentState: string }>(
      `/bookings/${bookingId}/final-amount/confirm`,
      { method: "POST", body: {} }
    ),

  recordManualBookingPayment: (
    bookingId: string,
    body: { amountPaise?: number; amountInr?: number; method?: "cash" | "manual"; reference?: string; reason: string }
  ) =>
    adminFetch<{ message: string; payment: PaymentLedgerItem; totals: BookingPaymentSummary["totals"] }>(
      `/admin/bookings/${bookingId}/payments/manual`,
      { method: "POST", body }
    ),

  updateBookingStatusWithOverride: (
    bookingId: string,
    body: { status: BookingItem["status"]; reason?: string; overrideReason?: string }
  ) => adminFetch<{ booking: BookingItem }>(`/admin/bookings/${bookingId}/status`, { method: "PATCH", body }),

  getPayments: (
    params: {
      page?: number;
      limit?: number;
      status?: string;
      method?: string;
      needsReview?: "all" | "true" | "false";
      search?: string;
      from?: string;
      to?: string;
      signal?: AbortSignal;
    } = {}
  ) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set("page", String(params.page));
    if (params.limit) qs.set("limit", String(params.limit));
    if (params.status && params.status !== "all") qs.set("status", params.status);
    if (params.method && params.method !== "all") qs.set("method", params.method);
    if (params.needsReview && params.needsReview !== "all") qs.set("needsReview", params.needsReview);
    if (params.search) qs.set("search", params.search);
    if (params.from) qs.set("from", params.from);
    if (params.to) qs.set("to", params.to);
    return adminFetch<{
      items: PaymentLedgerItem[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>(`/admin/payments?${qs.toString()}`, { signal: params.signal });
  },

  getPaymentReconciliation: (signal?: AbortSignal) =>
    adminFetch<{
      gateway: { configured: boolean; webhookConfigured: boolean; qrEnabled: boolean };
      summaryByStatus: Array<{ status: string; count: number; amountPaise: number }>;
      flagged: PaymentLedgerItem[];
      pendingOnline: PaymentLedgerItem[];
      recentWebhooks: Array<{
        id: string;
        eventId: string;
        type: string;
        status: string;
        errorMessage?: string;
        receivedAt: string;
        processedAt?: string;
      }>;
    }>("/admin/payments/reconciliation", { signal }),

  getPaymentDetail: (id: string, signal?: AbortSignal) =>
    adminFetch<PaymentLedgerItem>(`/admin/payments/${id}`, { signal }),

  recheckPayment: (id: string) =>
    adminFetch<{ message: string; state: string; payment: PaymentLedgerItem }>(
      `/admin/payments/${id}/recheck`,
      { method: "POST", body: {} }
    ),

  refundPayment: (id: string, body: { amountPaise?: number; reason: string }) =>
    adminFetch<{ message: string; payment: PaymentLedgerItem; paymentState: string }>(
      `/admin/payments/${id}/refund`,
      { method: "POST", body }
    ),

  overridePayment: (
    id: string,
    body: { decision: "mark_succeeded" | "mark_failed" | "resolve_hold"; reason: string }
  ) =>
    adminFetch<{ message: string; payment: PaymentLedgerItem; paymentState: string }>(
      `/admin/payments/${id}/override`,
      { method: "POST", body }
    ),

  getTechnicianCashLedger: (signal?: AbortSignal) =>
    adminFetch<{
      items: CashLedgerTechnician[];
      totalCashInHandPaise: number;
      settlements: CashSettlementItem[];
    }>("/admin/technicians/cash-ledger", { signal }),

  createCashSettlement: (
    technicianId: string,
    body: { amountPaise?: number; amountInr?: number; note?: string; date?: string }
  ) =>
    adminFetch<{ message: string; settlement: CashSettlementItem }>(
      `/admin/technicians/${technicianId}/cash-settlements`,
      { method: "POST", body }
    ),
};

export interface PaginatedResult<T> {
  data: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
export type { ProductItem };
