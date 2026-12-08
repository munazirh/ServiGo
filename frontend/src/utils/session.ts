import type { AuthUser, RawRole, Role, SavedAddress, SessionState } from "../types";

const TOKEN_KEY = "token";
const USER_KEY = "user";
const REMEMBER_EMAIL_KEY = "servigo-remembered-email";
const LOGIN_SEEN_KEY = "servigo-login-seen";
const ADDRESSES_KEY = "servigo-saved-addresses";

export function normalizeRole(role?: RawRole | string): Role {
  if (role === "technician" || role === "support" || role === "admin") {
    return role;
  }
  return "customer";
}

export function normalizeIndianPhone(value: string): string {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  if (digits.length === 13 && digits.startsWith("091")) return `+91${digits.slice(3)}`;
  return value.trim();
}

export function extract10Digits(value = ""): string {
  return String(value).replace(/\D/g, "").slice(-10);
}

export function getStoredSession(): SessionState | null {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    if (!token || !rawUser) return null;
    const user = JSON.parse(rawUser) as AuthUser;
    if (!user || !user.email) return null;
    return {
      token,
      user,
      role: normalizeRole(user.role),
    };
  } catch {
    return null;
  }
}

export function saveAuthSession(token: string, user: AuthUser): SessionState {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  localStorage.setItem(LOGIN_SEEN_KEY, "true");
  return {
    token,
    user,
    role: normalizeRole(user.role),
  };
}

export function clearAuthSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getRememberedIdentifier(): string {
  return localStorage.getItem(REMEMBER_EMAIL_KEY) || "";
}

export function setRememberedIdentifier(identifier: string): void {
  if (identifier) {
    localStorage.setItem(REMEMBER_EMAIL_KEY, identifier);
  } else {
    localStorage.removeItem(REMEMBER_EMAIL_KEY);
  }
}

export function getLoginSeen(): boolean {
  return localStorage.getItem(LOGIN_SEEN_KEY) === "true";
}

export function markLoginSeen(): void {
  localStorage.setItem(LOGIN_SEEN_KEY, "true");
}

export function getSavedAddresses(): SavedAddress[] {
  try {
    const raw = localStorage.getItem(ADDRESSES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveAddressesList(addresses: SavedAddress[]): void {
  localStorage.setItem(ADDRESSES_KEY, JSON.stringify(addresses));
}
