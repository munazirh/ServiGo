export * from "../../services/api";
import { API_BASE_URL, apiRequest } from "../../services/api";
import type { AuthUser, Role } from "../../types";

export function fetchCurrentUser(): Promise<{ user: AuthUser; role: Role }> {
  return apiRequest<{ user: AuthUser; role: Role }>("/customer/me", {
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
