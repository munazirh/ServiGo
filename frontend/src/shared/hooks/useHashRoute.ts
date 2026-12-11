import { useCallback, useEffect, useState } from "react";
import type { Role } from "../../types";

export interface HashRouteState {
  portal: Role;
  screen: string;
  id?: string;
  query: Record<string, string>;
}

const DEFAULT_SCREEN: Record<Role, string> = {
  customer: "home",
  technician: "overview",
  support: "overview",
  admin: "dashboard",
};

function mapLegacyPathnameToScreen(role: Role): { screen: string; id?: string } | null {
  if (typeof window === "undefined") return null;
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  if (path === "/") return null;
  if (role === "customer") {
    if (path === "/bookings") return { screen: "bookings" };
    if (path === "/support") return { screen: "support" };
    if (path === "/account") return { screen: "account" };
    if (path === "/services") return { screen: "services" };
    if (path === "/book") return { screen: "book" };
  }
  if (role === "technician") {
    if (path === "/jobs") return { screen: "jobs" };
    if (path === "/earnings") return { screen: "earnings" };
    if (path === "/profile") return { screen: "profile" };
  }
  if (role === "support") {
    if (path === "/inbox") return { screen: "overview" };
    if (path === "/tools") return { screen: "tools" };
    if (path === "/profile") return { screen: "profile" };
  }
  return null;
}

export function parseHashForRole(role: Role, rawHash = ""): HashRouteState {
  const cleaned = rawHash.replace(/^#\/?/, "");
  if (!cleaned) {
    const legacy = mapLegacyPathnameToScreen(role);
    return {
      portal: role,
      screen: legacy?.screen || DEFAULT_SCREEN[role],
      id: legacy?.id,
      query: {},
    };
  }
  const [pathPart, qsPart] = cleaned.split("?");
  const parts = pathPart.split("/").filter(Boolean);
  const query: Record<string, string> = {};
  if (qsPart) {
    new URLSearchParams(qsPart).forEach((v, k) => {
      query[k] = v;
    });
  }

  // Strictly scope route to the server-verified active role
  const hashPortal = parts[0];
  if (hashPortal !== role) {
    return {
      portal: role,
      screen: DEFAULT_SCREEN[role],
      query: {},
    };
  }

  return {
    portal: role,
    screen: parts[1] || DEFAULT_SCREEN[role],
    id: parts[2] ? decodeURIComponent(parts[2]) : undefined,
    query,
  };
}

export function buildHashUrl(
  role: Role,
  screen: string,
  id?: string,
  query?: Record<string, string | undefined>
): string {
  const segs = [role, screen || DEFAULT_SCREEN[role]];
  if (id) segs.push(encodeURIComponent(id));
  const qs = new URLSearchParams();
  if (query) {
    Object.entries(query).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
  }
  const qStr = qs.toString();
  return `#/${segs.join("/")}${qStr ? `?${qStr}` : ""}`;
}

export function useHashRoute(role: Role) {
  const [route, setRoute] = useState<HashRouteState>(() =>
    parseHashForRole(role, typeof window !== "undefined" ? window.location.hash : "")
  );

  // When verified role changes (e.g., login/logout/session reconcile), enforce role hash
  useEffect(() => {
    if (typeof window === "undefined") return;
    const next = parseHashForRole(role, window.location.hash);
    setRoute(next);
    const expectedPrefix = `#/${role}/`;
    if (role !== "admin" && !window.location.hash.startsWith(expectedPrefix)) {
      const target = buildHashUrl(role, next.screen, next.id, next.query);
      window.history.replaceState(null, "", target);
    }
  }, [role]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onHash = () => {
      const parsed = parseHashForRole(role, window.location.hash);
      setRoute(parsed);
      if (role !== "admin" && window.location.hash && !window.location.hash.startsWith(`#/${role}/`)) {
        window.history.replaceState(null, "", buildHashUrl(role, parsed.screen));
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [role]);

  const navigate = useCallback(
    (screen: string, id?: string, query?: Record<string, string | undefined>) => {
      const nextHash = buildHashUrl(role, screen, id, query);
      if (typeof window !== "undefined") {
        if (window.location.hash !== nextHash) {
          window.location.hash = nextHash;
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      setRoute({
        portal: role,
        screen,
        id,
        query: Object.fromEntries(
          Object.entries(query || {}).filter(([, v]) => Boolean(v)) as [string, string][]
        ),
      });
    },
    [role]
  );

  return { route, navigate };
}
