import type {
  AdminAnalytics,
  AuthUser,
  BookingAddress,
  BookingItem,
  BookingPaymentSummary,
  NotificationItem,
  PaymentConfigPayload,
  PaymentLedgerItem,
  PaymentMethod,
  ProductItem,
  ServiceItem,
  TechnicianDashboardData,
  TicketCategory,
  TicketItem,
  TicketPriority,
  TicketStatus,
  Role,
} from "../../types";
import { clearAuthSession } from "../../utils/session";
import {
  BookingsArraySchema,
  NotificationsListSchema,
  PaginatedBookingsSchema,
  ProvidersListSchema,
  validateApiResponse,
  MeResponseSchema,
} from "../validation/schemas";

function normalizeApiBase(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "/api") return "/api";
  if (trimmed.startsWith("http") && !trimmed.endsWith("/api")) {
    return `${trimmed}/api`;
  }
  return trimmed;
}

const PRODUCTION_API_FALLBACK = "https://servigo-j26l.onrender.com/api";

function resolveDefaultApiBase(): string {
  const configured =
    import.meta.env.VITE_API_URL ||
    import.meta.env.REACT_APP_API_URL ||
    (typeof __SERVIGO_API_URL__ !== "undefined" ? __SERVIGO_API_URL__ : "");
  if (configured) return configured;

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

const rawBase = resolveDefaultApiBase();

export const API_BASE_URL = normalizeApiBase(rawBase);
const API_ORIGIN = API_BASE_URL.startsWith("http")
  ? API_BASE_URL.replace(/\/api$/, "")
  : "";

export async function fetchCurrentUser(): Promise<{ user: AuthUser; role: Role }> {
  const raw = await apiRequest<{ user: AuthUser; role: Role }>("/customer/me", {
    auth: true,
  });
  return validateApiResponse(MeResponseSchema, raw, "profile session") as unknown as {
    user: AuthUser;
    role: Role;
  };
}

export async function updateCurrentUserProfile(payload: {
  name?: string;
  email?: string;
  phone?: string;
}): Promise<{ user: AuthUser; role: Role }> {
  const raw = await apiRequest<{ user: AuthUser; role: Role }>("/customer/me", {
    method: "PATCH",
    auth: true,
    body: JSON.stringify(payload),
  });
  return validateApiResponse(MeResponseSchema, raw, "updated profile") as unknown as {
    user: AuthUser;
    role: Role;
  };
}

export function fetchNotificationsPaginated(
  page = 1,
  limit = 25,
  unread?: boolean
): Promise<{
  data: NotificationItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  unreadCount: number;
}> {
  const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (typeof unread === "boolean") qs.set("unread", String(unread));
  return apiRequest(`/notifications?${qs.toString()}`, { auth: true });
}

export function fetchUnreadNotificationsCount(): Promise<{ count: number }> {
  return apiRequest("/notifications/unread-count", { auth: true });
}

export function markAllNotificationsRead(): Promise<{
  message: string;
  updatedCount: number;
}> {
  return apiRequest("/notifications/read-all", {
    method: "PATCH",
    auth: true,
  });
}

export function getSocketOrigin(): string {
  if (API_BASE_URL.startsWith("http")) {
    return API_BASE_URL.replace(/\/api$/, "");
  }
  if (typeof window !== "undefined") {
    return window.location.origin;
  }
  return "";
}

let onUnauthorizedCallback: (() => void) | null = null;

export interface ApiActivitySnapshot {
  activeRequests: number;
  activeMutations: number;
  activeLabel: string;
}

const activityListeners = new Set<(snap: ApiActivitySnapshot) => void>();
let activeRequestsCount = 0;
let activeMutationsCount = 0;
let currentActivityLabel = "";

function emitActivity() {
  const snap: ApiActivitySnapshot = {
    activeRequests: activeRequestsCount,
    activeMutations: activeMutationsCount,
    activeLabel: currentActivityLabel,
  };
  activityListeners.forEach((cb) => cb(snap));
}

export function subscribeApiActivity(
  listener: (snap: ApiActivitySnapshot) => void
): () => void {
  activityListeners.add(listener);
  listener({
    activeRequests: activeRequestsCount,
    activeMutations: activeMutationsCount,
    activeLabel: currentActivityLabel,
  });
  return () => activityListeners.delete(listener);
}

function getEndpointActionLabel(endpoint: string, method: string): string {
  const upper = method.toUpperCase();
  if (endpoint.includes("login")) return "Signing you in safely";
  if (endpoint.includes("register")) return "Creating your account";
  if (endpoint.includes("/payments/") || endpoint.includes("payments/")) {
    if (endpoint.includes("/recheck")) return "Checking payment status";
    if (endpoint.includes("/verify")) return "Verifying your payment";
    if (endpoint.includes("/online")) return "Opening secure payment";
    return "Updating payment status";
  }
  if (endpoint.includes("booking")) {
    return upper === "GET" ? "Checking your bookings" : "Confirming your booking";
  }
  if (endpoint.includes("ticket")) {
    return upper === "GET" ? "Loading your requests" : "Sending your request";
  }
  if (endpoint.includes("services")) {
    return upper === "GET" ? "Finding services near you" : "Updating services";
  }
  if (endpoint.includes("upload")) return "Uploading photo";
  if (endpoint.includes("provider") || endpoint.includes("technician")) {
    return "Updating your schedule";
  }
  if (endpoint.includes("analytics")) return "Loading business summary";
  return upper === "GET" ? "Connecting to ServiGo" : "Saving your changes";
}

export function registerUnauthorizedHandler(handler: () => void) {
  onUnauthorizedCallback = handler;
}

export function resolveMediaUrl(url?: string): string {
  if (!url) return "";
  if (url.startsWith("http://localhost:5000/uploads/")) {
    const rel = url.replace("http://localhost:5000", "");
    return API_ORIGIN ? `${API_ORIGIN}${rel}` : rel;
  }
  if (/^http:\/\/[^/]+\.onrender\.com\/uploads\//i.test(url)) {
    return url.replace(/^http:\/\//i, "https://");
  }
  if (url.startsWith("/uploads/") && API_ORIGIN) {
    return `${API_ORIGIN}${url}`;
  }
  return url;
}

export class ApiHttpError extends Error {
  status: number;
  code: string;
  requestId?: string;
  retryAfterSec?: number;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    opts: {
      status: number;
      code?: string;
      requestId?: string;
      retryAfterSec?: number;
      details?: Record<string, unknown>;
    }
  ) {
    super(message);
    this.name = "ApiHttpError";
    this.status = opts.status;
    this.code = opts.code || "HTTP_ERROR";
    this.requestId = opts.requestId;
    this.retryAfterSec = opts.retryAfterSec;
    this.details = opts.details;
  }
}

export function isSessionInvalidError(err: unknown): boolean {
  if (!(err instanceof ApiHttpError)) return false;
  if (err.status === 401) return true;
  if (err.status === 403 && (err.code === "ACCOUNT_BLOCKED" || err.code === "TECHNICIAN_UNAPPROVED")) {
    return true;
  }
  return false;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  auth?: boolean;
  headers?: Record<string, string>;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 25000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function apiRequest<T>(
  endpoint: string,
  { method = "GET", body, auth = false, headers: extraHeaders }: RequestOptions = {}
): Promise<T> {
  const upperMethod = method.toUpperCase();
  const isMutation = upperMethod !== "GET";
  activeRequestsCount += 1;
  if (isMutation) {
    activeMutationsCount += 1;
    currentActivityLabel = getEndpointActionLabel(endpoint, method);
  } else if (!currentActivityLabel) {
    currentActivityLabel = getEndpointActionLabel(endpoint, method);
  }
  emitActivity();

  const slowTimer = window.setTimeout(() => {
    if (activeRequestsCount > 0) {
      currentActivityLabel = "Connecting to ServiGo servers · Almost ready";
      emitActivity();
    }
  }, 6500);

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(extraHeaders || {}),
    };

    if (auth) {
      const token = localStorage.getItem("token");
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }

    const requestInit: RequestInit = {
      method: upperMethod,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    };

    const url = `${API_BASE_URL}${endpoint}`;
    const maxAttempts = isMutation ? 1 : 2;
    let response: Response | null = null;
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        response = await fetchWithTimeout(url, requestInit, 25000);
        if (!isMutation && [502, 503, 504].includes(response.status) && attempt < maxAttempts) {
          await new Promise((r) => window.setTimeout(r, 1200));
          continue;
        }
        break;
      } catch (err) {
        lastError = err;
        if (attempt < maxAttempts) {
          await new Promise((r) => window.setTimeout(r, 1200));
          continue;
        }
      }
    }

    if (!response) {
      const isTimeout =
        lastError instanceof DOMException && lastError.name === "AbortError";
      throw new ApiHttpError(
        isTimeout
          ? "ServiGo is waking up. Please wait a moment or tap Retry."
          : "Unable to reach ServiGo right now. Please check your connection and try again.",
        {
          status: 0,
          code: isTimeout ? "TIMEOUT" : "NETWORK_ERROR",
        }
      );
    }

    const payload = await response.json().catch(() => ({}));
    const reqId =
      response.headers.get("X-Request-Id") ||
      (payload as { requestId?: string }).requestId ||
      undefined;

    if (
      auth &&
      (response.status === 401 ||
        (response.status === 403 && (payload as { code?: string }).code === "ACCOUNT_BLOCKED"))
    ) {
      clearAuthSession();
      onUnauthorizedCallback?.();
    }

    if (!response.ok) {
      if (response.status === 405 && API_BASE_URL === "/api") {
        throw new ApiHttpError(
          "We're having trouble connecting to ServiGo right now. Please try again in a moment.",
          { status: 405, code: "METHOD_NOT_ALLOWED", requestId: reqId }
        );
      }
      const typedPayload = payload as {
        message?: string;
        error?: string;
        code?: string;
        details?: Record<string, unknown>;
      };
      const msg =
        typedPayload.message ||
        typedPayload.error ||
        "Something went wrong. Please try again.";
      const retryHdr = response.headers.get("Retry-After");
      const retryAfterSec =
        retryHdr && /^\d+$/.test(retryHdr.trim())
          ? Number(retryHdr.trim())
          : typeof typedPayload.details?.retryAfterSec === "number"
            ? typedPayload.details.retryAfterSec
            : undefined;
      throw new ApiHttpError(msg, {
        status: response.status,
        code: typedPayload.code || "HTTP_ERROR",
        requestId: reqId,
        retryAfterSec,
        details: typedPayload.details,
      });
    }

    return payload as T;
  } finally {
    window.clearTimeout(slowTimer);
    activeRequestsCount = Math.max(0, activeRequestsCount - 1);
    if (isMutation) {
      activeMutationsCount = Math.max(0, activeMutationsCount - 1);
    }
    if (activeRequestsCount === 0) {
      currentActivityLabel = "";
    }
    emitActivity();
  }
}

// ==================== AUTH ====================
export function loginCustomer(identifier: string, password: string) {
  return apiRequest<{ message: string; token: string; user: AuthUser }>(
    "/customer/login",
    {
      method: "POST",
      body: { identifier, password },
    }
  );
}

export function registerCustomer(input: {
  name: string;
  email: string;
  phone: string;
  password: string;
}) {
  return apiRequest<{
    message: string;
    requiresEmailVerification?: boolean;
    email?: string;
    cooldownSeconds?: number;
    expiresInSeconds?: number;
    token?: string;
    user?: AuthUser;
  }>("/customer/register", {
    method: "POST",
    body: input,
  });
}

export function requestEmailOtp(
  email: string,
  purpose: "signup_verify" | "password_reset"
) {
  return apiRequest<{
    success: boolean;
    message: string;
    cooldownSeconds: number;
    expiresInSeconds: number;
  }>("/auth/otp/request", {
    method: "POST",
    body: { email, purpose },
  });
}

export function verifyEmailOtp(
  email: string,
  purpose: "signup_verify" | "password_reset",
  code: string
) {
  return apiRequest<{
    message?: string;
    token?: string;
    user?: AuthUser;
    verified?: boolean;
    resetToken?: string;
    expiresInSeconds?: number;
  }>("/auth/otp/verify", {
    method: "POST",
    body: { email, purpose, code },
  });
}

export function resetCustomerPassword(
  email: string,
  resetToken: string,
  newPassword: string
) {
  return apiRequest<{ message: string }>("/customer/reset-password", {
    method: "POST",
    body: { email, resetToken, newPassword },
  });
}

// ==================== SERVICES & PRODUCTS ====================
export function fetchServices(category = "all") {
  const query =
    category && category !== "all"
      ? `?category=${encodeURIComponent(category)}`
      : "";
  return apiRequest<ServiceItem[]>(`/services${query}`);
}

export function fetchProducts() {
  return apiRequest<ProductItem[]>("/products");
}

export function createProduct(input: {
  name: string;
  price: number;
  category: string;
  stock: number;
  description?: string;
  images?: string[];
  imagePublicId?: string;
  isFeatured?: boolean;
}) {
  return apiRequest<{ message: string; product: ProductItem }>("/products/add", {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function updateProduct(
  id: string,
  input: Partial<{
    name: string;
    price: number;
    category: string;
    stock: number;
    description: string;
    images: string[];
    imagePublicId: string;
    isFeatured: boolean;
  }>
) {
  return apiRequest<{ message: string; product: ProductItem }>(
    `/products/${id}`,
    {
      method: "PUT",
      body: input,
      auth: true,
    }
  );
}

export function deleteProduct(id: string) {
  return apiRequest<{ message: string }>(`/products/${id}`, {
    method: "DELETE",
    auth: true,
  });
}

// ==================== CUSTOMER BOOKINGS ====================
export function createBooking(input: {
  serviceId: string;
  location: string;
  address?: BookingAddress;
  date: string;
  time: string;
  paymentMethod: "upi" | "card" | "cash";
  paymentReference?: string;
  idempotencyKey?: string;
}) {
  const { idempotencyKey, ...body } = input;
  const key =
    idempotencyKey ||
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  return apiRequest<BookingItem>("/bookings", {
    method: "POST",
    body,
    auth: true,
    headers: { "Idempotency-Key": key },
  });
}

export function createRazorpayOrder(bookingId: string) {
  return apiRequest<{ keyId: string; orderId: string; amount: number; currency: "INR" }>(
    `/payments/razorpay/bookings/${bookingId}/order`,
    { method: "POST", auth: true }
  );
}

export function verifyRazorpayPayment(
  bookingId: string,
  payment: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
) {
  return apiRequest<{ message: string; booking: BookingItem }>(
    `/payments/razorpay/bookings/${bookingId}/verify`,
    { method: "POST", body: payment, auth: true }
  );
}

export function abandonRazorpayPayment(bookingId: string, reason?: string) {
  return apiRequest<{ abandoned: boolean; bookingId: string }>(
    `/payments/razorpay/bookings/${bookingId}/abandon`,
    {
      method: "POST",
      body: { reason: reason || "Online payment failed or was cancelled." },
      auth: true,
    }
  );
}

export function updateBookingPaymentReference(
  bookingId: string,
  paymentReference: string
) {
  return apiRequest<{ message: string; booking: BookingItem }>(
    `/bookings/${bookingId}/payment-reference`,
    {
      method: "PATCH",
      body: { paymentReference },
      auth: true,
    }
  );
}

export async function fetchMyBookings() {
  const raw = await apiRequest<BookingItem[]>("/bookings/me", { auth: true });
  return validateApiResponse(BookingsArraySchema, raw, "my bookings") as unknown as BookingItem[];
}

export async function fetchMyBookingsPaginated(params: {
  page?: number;
  limit?: number;
} = {}) {
  const qs = new URLSearchParams({
    page: String(params.page ?? 1),
    limit: String(params.limit ?? 20),
  });
  const raw = await apiRequest<{
    data: BookingItem[];
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  }>(`/bookings/me?${qs.toString()}`, { auth: true });
  return validateApiResponse(PaginatedBookingsSchema, raw, "bookings page") as unknown as {
    data: BookingItem[];
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export function submitBookingReview(
  bookingId: string,
  payload: { rating: number; review: string }
) {
  return apiRequest<{ message: string; booking: BookingItem }>(
    `/bookings/${bookingId}/review`,
    {
      method: "PATCH",
      body: payload,
      auth: true,
    }
  );
}

export function updateBookingStatus(
  bookingId: string,
  status: "pending" | "assigned" | "completed" | "cancelled"
) {
  return apiRequest<{ message: string; booking: BookingItem }>(
    `/bookings/${bookingId}/status`,
    {
      method: "PATCH",
      body: { status },
      auth: true,
    }
  );
}

// ==================== NOTIFICATIONS ====================
export async function fetchMyNotifications() {
  const raw = await apiRequest<NotificationItem[]>("/notifications/me", { auth: true });
  return validateApiResponse(
    NotificationsListSchema,
    raw,
    "notifications"
  ) as unknown as NotificationItem[];
}

export function markNotificationRead(id: string) {
  return apiRequest<{ message: string; notification: NotificationItem }>(
    `/notifications/${id}/read`,
    {
      method: "PATCH",
      auth: true,
    }
  );
}

// ==================== TICKETS ====================
export function createTicket(input: {
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
}) {
  return apiRequest<{ message: string; ticket: TicketItem }>("/tickets", {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function fetchMyTickets() {
  return apiRequest<TicketItem[]>("/tickets/my-tickets", { auth: true });
}

export function fetchAllTickets(params: Record<string, string> = {}) {
  const qs = new URLSearchParams(params).toString();
  return apiRequest<{
    tickets: TicketItem[];
    totalPages: number;
    currentPage: number;
    totalTickets: number;
  }>(`/tickets-admin/all${qs ? `?${qs}` : ""}`, { auth: true });
}

export function updateTicketStatus(
  ticketId: string,
  data: { status?: TicketStatus; resolution?: string }
) {
  return apiRequest<{ message: string; ticket: TicketItem }>(
    `/tickets-admin/${ticketId}/status`,
    {
      method: "PATCH",
      body: data,
      auth: true,
    }
  );
}

export function assignTicket(ticketId: string, assignedTo: string) {
  return apiRequest<{ message: string; ticket: TicketItem }>(
    `/tickets-admin/${ticketId}/assign`,
    {
      method: "PATCH",
      body: { assignedTo },
      auth: true,
    }
  );
}

// ==================== TECHNICIAN ====================
export function fetchTechnicianDashboard() {
  return apiRequest<TechnicianDashboardData>("/technician/dashboard", {
    auth: true,
  });
}

export function updateTechnicianSkills(skills: string[]) {
  return apiRequest<{ message: string; skills: string[] }>(
    "/technician/services",
    {
      method: "PATCH",
      body: { skills },
      auth: true,
    }
  );
}

export function updateTechnicianAvailability(
  availability: Record<string, boolean>
) {
  return apiRequest<{
    message: string;
    availability: Record<string, boolean>;
  }>("/technician/availability", {
    method: "PATCH",
    body: { availability },
    auth: true,
  });
}

export function updateTechnicianBookingAction(
  bookingId: string,
  action: "accept" | "reject" | "complete",
  options?: boolean | { cashCollected?: boolean; declineReason?: string }
) {
  const cashCollected =
    typeof options === "boolean" ? options : options?.cashCollected;
  const declineReason =
    typeof options === "object" && options?.declineReason
      ? options.declineReason.trim()
      : undefined;
  return apiRequest<{ message: string; booking: BookingItem }>(
    `/technician/bookings/${bookingId}/action`,
    {
      method: "PATCH",
      body: {
        action,
        ...(cashCollected !== undefined ? { cashCollected } : {}),
        ...(declineReason ? { declineReason } : {}),
      },
      auth: true,
    }
  );
}

// ==================== ADMIN & SUPPORT ====================
export function fetchAdminAnalytics() {
  return apiRequest<AdminAnalytics>("/admin/analytics", { auth: true });
}

export function fetchAdminServices() {
  return apiRequest<ServiceItem[]>("/admin/services", { auth: true });
}

export function createAdminService(input: {
  name: string;
  description: string;
  category: string;
  price: number;
  etaMinutes?: number;
  image?: string;
  imagePublicId?: string;
}) {
  return apiRequest<ServiceItem>("/admin/services", {
    method: "POST",
    body: input,
    auth: true,
  });
}

export function updateAdminService(
  serviceId: string,
  input: Partial<{
    name: string;
    description: string;
    category: string;
    price: number;
    etaMinutes: number;
    image: string;
    imagePublicId: string;
  }>
) {
  return apiRequest<ServiceItem>(`/admin/services/${serviceId}`, {
    method: "PUT",
    body: input,
    auth: true,
  });
}

export function toggleAdminService(serviceId: string) {
  return apiRequest<ServiceItem>(`/admin/services/${serviceId}/toggle`, {
    method: "PATCH",
    auth: true,
  });
}

export async function uploadServiceImage(file: File, kind: "services" | "products" | "avatars" = "services") {
  activeRequestsCount += 1;
  activeMutationsCount += 1;
  currentActivityLabel = "Uploading file";
  emitActivity();

  try {
    const token = localStorage.getItem("token");
    const formData = new FormData();
    formData.append("image", file);
    const response = await fetch(`${API_BASE_URL}/admin/uploads/image?kind=${encodeURIComponent(kind)}`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((payload as { message?: string }).message || "Upload failed");
    }
    const result = payload as { url?: string; secureUrl?: string; publicId?: string };
    const imageUrl = result.secureUrl || result.url || "";
    return {
      message: "Image uploaded successfully",
      imageUrl,
      filename: result.publicId || imageUrl,
    };
  } finally {
    activeRequestsCount = Math.max(0, activeRequestsCount - 1);
    activeMutationsCount = Math.max(0, activeMutationsCount - 1);
    if (activeRequestsCount === 0) currentActivityLabel = "";
    emitActivity();
  }
}

export function fetchAdminBookings() {
  return apiRequest<BookingItem[]>("/admin/bookings", { auth: true });
}

export function updateAdminBookingStatus(
  bookingId: string,
  status: "pending" | "assigned" | "completed" | "cancelled"
) {
  return apiRequest<BookingItem>(`/admin/bookings/${bookingId}/status`, {
    method: "PATCH",
    body: { status },
    auth: true,
  });
}

export function assignTechnicianToBooking(
  bookingId: string,
  technicianId: string
) {
  return apiRequest<{ message: string; booking: BookingItem }>(
    `/admin/bookings/${bookingId}/assign`,
    {
      method: "PATCH",
      body: { technicianId },
      auth: true,
    }
  );
}

export function verifyAdminBookingPayment(
  bookingId: string,
  input: {
    paymentStatus: "pending" | "paid" | "failed";
    paymentMethod?: PaymentMethod;
    paymentNote?: string;
  }
) {
  return apiRequest<{ message: string; booking: BookingItem }>(
    `/admin/bookings/${bookingId}/payment`,
    {
      method: "PATCH",
      body: input,
      auth: true,
    }
  );
}

export async function uploadAdminPrivateDocument(
  file: File,
  docType: "id_proof" | "certificate"
) {
  activeRequestsCount += 1;
  activeMutationsCount += 1;
  currentActivityLabel = "Uploading private document";
  emitActivity();

  try {
    const token = localStorage.getItem("token");
    const formData = new FormData();
    formData.append("document", file);
    const response = await fetch(
      `${API_BASE_URL}/admin/uploads/document?docType=${encodeURIComponent(docType)}`,
      {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      }
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((payload as { message?: string }).message || "Document upload failed");
    }
    return payload as { publicId: string; hasDocument: boolean; storage: string };
  } finally {
    activeRequestsCount = Math.max(0, activeRequestsCount - 1);
    activeMutationsCount = Math.max(0, activeMutationsCount - 1);
    if (activeRequestsCount === 0) currentActivityLabel = "";
    emitActivity();
  }
}

export function fetchProviderDocumentUrl(
  providerId: string,
  doc: "idProof" | "certificate"
) {
  return apiRequest<{ url: string; expiresInSeconds: number }>(
    `/admin/providers/${providerId}/document-url?doc=${encodeURIComponent(doc)}`,
    { auth: true }
  );
}

export async function fetchAdminProviders(approved?: boolean) {
  const qs =
    approved === undefined ? "" : `?approved=${approved ? "true" : "false"}`;
  const raw = await apiRequest<AuthUser[]>(`/admin/providers${qs}`, { auth: true });
  return validateApiResponse(
    ProvidersListSchema,
    raw,
    "technician providers"
  ) as unknown as AuthUser[];
}

export function createAdminProvider(input: {
  name: string;
  email: string;
  phone: string;
  password: string;
  skills: string[];
  city: string;
  experienceYears: number;
  aadhaarNumber: string;
  panNumber?: string;
  idProofUrl?: string;
  idProofPublicId?: string;
  skillCertificateUrl?: string;
  skillCertificatePublicId?: string;
  documentsVerified: boolean;
  verificationNotes?: string;
}) {
  return apiRequest<{ message: string; technician: AuthUser }>(
    "/admin/providers",
    {
      method: "POST",
      body: input,
      auth: true,
    }
  );
}

export function updateProviderApproval(
  providerId: string,
  isApproved: boolean
) {
  return apiRequest<{ message: string; provider: AuthUser }>(
    `/admin/providers/${providerId}/approval`,
    {
      method: "PATCH",
      body: { isApproved },
      auth: true,
    }
  );
}

export function createSupportAccount(input: {
  name: string;
  phone: string;
  password: string;
  email?: string;
}) {
  return apiRequest<{ message: string; user: AuthUser }>(
    "/admin/staff/support",
    {
      method: "POST",
      body: input,
      auth: true,
    }
  );
}

export function fetchAdminUsers(role = "all") {
  return apiRequest<AuthUser[]>(
    `/admin/users?role=${encodeURIComponent(role)}`,
    { auth: true }
  );
}

export function updateUserBlockStatus(userId: string, isBlocked: boolean) {
  return apiRequest<{ message: string; user: AuthUser }>(
    `/admin/users/${userId}/block`,
    {
      method: "PATCH",
      body: { isBlocked },
      auth: true,
    }
  );
}

export function searchSupportCustomers(query: string) {
  return apiRequest<AuthUser[]>(
    `/admin/support/customers/search?query=${encodeURIComponent(query)}`,
    { auth: true }
  );
}

export function fetchSupportCustomerProfile(query: string) {
  return apiRequest<{ customer: AuthUser; bookings: BookingItem[] }>(
    `/admin/support/customers/profile?query=${encodeURIComponent(query)}`,
    { auth: true }
  );
}

export function createSupportCallerBooking(input: {
  customerPhone: string;
  customerEmail?: string;
  customerName?: string;
  serviceId: string;
  date: string;
  time?: string;
  location: string;
  paymentMethod?: "upi" | "card" | "cash";
}) {
  return apiRequest<{ message: string; booking: BookingItem }>(
    "/admin/support/bookings/caller",
    {
      method: "POST",
      body: input,
      auth: true,
    }
  );
}

export interface ReverseGeocodedLocation {
  addressLine1?: string;
  addressLine2?: string;
  landmark?: string;
  city?: string;
  state?: string;
  pincode?: string;
  displayName?: string;
}

export async function reverseGeocodeCoordinates(
  lat: number,
  lng: number,
  fallbackCity = "Godda",
  fallbackState = "Jharkhand"
): Promise<ReverseGeocodedLocation | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "Accept-Language": "en" },
    });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      display_name?: string;
      address?: Record<string, string>;
    };
    const a = data.address || {};
    const roadPart = [a.house_number, a.building, a.road || a.pedestrian || a.residential]
      .filter(Boolean)
      .join(", ");
    const areaPart = a.neighbourhood || a.suburb || a.quarter || a.locality || a.village || a.town || "";
    const fallbackDisplay = (data.display_name || "")
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(", ");
    const streetCombined = [roadPart, areaPart && areaPart !== roadPart ? areaPart : ""]
      .filter(Boolean)
      .join(", ");
    const city = a.city || a.town || a.village || a.county || a.state_district || fallbackCity;
    const state = a.state || fallbackState;
    const pincode = (a.postcode || "").replace(/\D/g, "").slice(0, 6);
    const landmark = a.amenity || a.shop || a.landmark || areaPart || "";
    return {
      addressLine1: streetCombined || fallbackDisplay || "",
      addressLine2: areaPart,
      landmark,
      city,
      state,
      pincode,
      displayName: data.display_name || "",
    };
  } catch {
    return null;
  }
}

// ==================== PAYMENT LEDGER, VARIABLE PRICING & CASH ====================

function newIdempotencyKey() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function fetchPaymentsConfig() {
  return apiRequest<PaymentConfigPayload>("/payments/config", { auth: true });
}

export function fetchBookingPaymentSummary(bookingId: string) {
  return apiRequest<BookingPaymentSummary>(`/bookings/${bookingId}/payment-summary`, {
    auth: true,
  });
}

export function createBookingOnlinePayment(
  bookingId: string,
  input: {
    purpose?: "prepaid" | "visit_due" | "extra_due";
    method?: "online_upi" | "online_other";
    idempotencyKey?: string;
  } = {}
) {
  const key = input.idempotencyKey || newIdempotencyKey();
  return apiRequest<{
    payment: PaymentLedgerItem;
    orderId: string;
    keyId: string;
    amountPaise: number;
    currency: "INR";
    reused?: boolean;
  }>(`/bookings/${bookingId}/payments/online`, {
    method: "POST",
    body: {
      purpose: input.purpose || "visit_due",
      method: input.method || "online_upi",
      idempotencyKey: key,
    },
    headers: { "Idempotency-Key": key },
    auth: true,
  });
}

export function verifyLedgerPayment(
  paymentId: string,
  payload: {
    razorpay_order_id?: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }
) {
  return apiRequest<{
    message: string;
    state: string;
    payment: PaymentLedgerItem;
    totals: BookingPaymentSummary["totals"];
    booking: BookingItem;
  }>(`/payments/${paymentId}/verify`, {
    method: "POST",
    body: payload,
    auth: true,
  });
}

export function cancelLedgerPayment(paymentId: string, reason = "Cancelled by customer") {
  return apiRequest<{ message: string; payment: PaymentLedgerItem }>(
    `/payments/${paymentId}/cancel`,
    { method: "POST", body: { reason }, auth: true }
  );
}

export function failLedgerPayment(paymentId: string, reason = "Payment failed") {
  return apiRequest<{ message: string; payment: PaymentLedgerItem }>(
    `/payments/${paymentId}/fail`,
    { method: "POST", body: { reason }, auth: true }
  );
}

export function recheckLedgerPayment(paymentId: string) {
  return apiRequest<{
    message: string;
    state: string;
    payment: PaymentLedgerItem;
    totals: BookingPaymentSummary["totals"];
  }>(`/payments/${paymentId}/recheck`, { method: "POST", auth: true });
}

export function confirmCashPayment(
  bookingId: string,
  paymentId: string,
  payload: { decision: "confirm" | "dispute"; note?: string }
) {
  return apiRequest<{
    message: string;
    payment: PaymentLedgerItem;
    totals: BookingPaymentSummary["totals"];
    paymentState: string;
  }>(`/bookings/${bookingId}/payments/${paymentId}/confirm-cash`, {
    method: "POST",
    body: payload,
    auth: true,
  });
}

export function respondBookingCharge(
  bookingId: string,
  chargeId: string,
  payload: { decision: "approve" | "decline"; note?: string }
) {
  return apiRequest<{
    message: string;
    totals: BookingPaymentSummary["totals"];
    paymentState: string;
  }>(`/bookings/${bookingId}/charges/${encodeURIComponent(chargeId)}/respond`, {
    method: "POST",
    body: payload,
    auth: true,
  });
}

export function addBookingCharge(
  bookingId: string,
  payload: {
    type: "extra_service" | "part" | "custom" | "discount" | "adjustment";
    name: string;
    serviceId?: string | null;
    productId?: string | null;
    amountPaise?: number;
    amountInr?: number;
    reason: string;
  }
) {
  return apiRequest<{
    message: string;
    totals: BookingPaymentSummary["totals"];
    paymentState: string;
  }>(`/bookings/${bookingId}/charges`, {
    method: "POST",
    body: payload,
    auth: true,
  });
}

export function removeBookingCharge(bookingId: string, chargeId: string) {
  return apiRequest<{
    message: string;
    totals: BookingPaymentSummary["totals"];
    paymentState: string;
  }>(`/bookings/${bookingId}/charges/${encodeURIComponent(chargeId)}`, {
    method: "DELETE",
    auth: true,
  });
}

export function confirmBookingFinalAmount(bookingId: string) {
  return apiRequest<{
    message: string;
    finalAmountConfirmedAt: string;
    totals: BookingPaymentSummary["totals"];
    paymentState: string;
  }>(`/bookings/${bookingId}/final-amount/confirm`, {
    method: "POST",
    body: {},
    auth: true,
  });
}

export function createTechnicianPayLink(
  bookingId: string,
  input: { method?: "online_upi" | "online_other"; idempotencyKey?: string } = {}
) {
  const key = input.idempotencyKey || newIdempotencyKey();
  return apiRequest<{
    payment: PaymentLedgerItem;
    orderId: string;
    keyId: string;
    amountPaise: number;
    totals: BookingPaymentSummary["totals"];
    payLink: { token: string; payUrl: string; qrDataUrl: string; expiresAt: string } | null;
    qrFallbackUsed: boolean;
  }>(`/technician/bookings/${bookingId}/payments/online/link`, {
    method: "POST",
    body: { method: input.method || "online_upi", idempotencyKey: key },
    headers: { "Idempotency-Key": key },
    auth: true,
  });
}

export function recordTechnicianCash(
  bookingId: string,
  input: {
    amountPaise?: number;
    amountInr?: number;
    note?: string;
    confirmCode?: string;
    idempotencyKey?: string;
  } = {}
) {
  const key = input.idempotencyKey || newIdempotencyKey();
  return apiRequest<{
    message?: string;
    payment: PaymentLedgerItem;
    totals: BookingPaymentSummary["totals"];
    paymentState: string;
    awaitingCustomerConfirm?: boolean;
  }>(`/technician/bookings/${bookingId}/payments/cash`, {
    method: "POST",
    body: {
      ...(input.amountPaise !== undefined ? { amountPaise: input.amountPaise } : {}),
      ...(input.amountInr !== undefined ? { amountInr: input.amountInr } : {}),
      ...(input.note ? { note: input.note } : {}),
      ...(input.confirmCode ? { confirmCode: input.confirmCode } : {}),
      idempotencyKey: key,
    },
    headers: { "Idempotency-Key": key },
    auth: true,
  });
}

export function verifyTechnicianCashCode(
  bookingId: string,
  paymentId: string,
  code: string
) {
  return apiRequest<{
    message: string;
    payment: PaymentLedgerItem;
    totals: BookingPaymentSummary["totals"];
    paymentState: string;
  }>(`/technician/bookings/${bookingId}/payments/${paymentId}/verify-cash-code`, {
    method: "POST",
    body: { code },
    auth: true,
  });
}

export function fetchTechnicianCashSummary() {
  return apiRequest<{
    collectedPaise: number;
    settledPaise: number;
    cashInHandPaise: number;
    collectedCount: number;
    settlements: Array<{
      id: string;
      amountPaise: number;
      note: string;
      date: string;
      recordedByName: string;
    }>;
    recentCash: Array<PaymentLedgerItem & { serviceName?: string; bookingDate?: string }>;
  }>("/technician/cash-summary", { auth: true });
}

export function fetchPublicPayLink(token: string) {
  return apiRequest<{
    payment: PaymentLedgerItem;
    booking: {
      id: string;
      serviceName: string;
      date: string;
      time?: string;
      status: string;
      paymentState: string;
      totals?: BookingPaymentSummary["totals"];
    };
    orderId: string;
    keyId: string;
    onlineAvailable: boolean;
  }>(`/pay-links/${encodeURIComponent(token)}`);
}

export function verifyPublicPayLink(
  token: string,
  payload: {
    razorpay_order_id?: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }
) {
  return apiRequest<{
    message: string;
    state: string;
    payment: PaymentLedgerItem;
    totals: BookingPaymentSummary["totals"];
  }>(`/pay-links/${encodeURIComponent(token)}/verify`, {
    method: "POST",
    body: payload,
  });
}

export function failPublicPayLink(token: string, reason = "Pay link cancelled or failed") {
  return apiRequest<{ ok: boolean; state: string }>(
    `/pay-links/${encodeURIComponent(token)}/fail`,
    { method: "POST", body: { reason } }
  );
}
