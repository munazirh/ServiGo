export * from "../../services/api";
import { API_BASE_URL, apiRequest } from "../../services/api";
import type { AuthUser, NotificationItem, Role } from "../../types";
import { MeResponseSchema, validateApiResponse } from "../validation/schemas";

export async function fetchCurrentUser(): Promise<{ user: AuthUser; role: Role }> {
  const raw = await apiRequest<{ user: AuthUser; role: Role }>("/customer/me", {
    auth: true,
  });
  return validateApiResponse(MeResponseSchema, raw, "profile session") as unknown as {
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
