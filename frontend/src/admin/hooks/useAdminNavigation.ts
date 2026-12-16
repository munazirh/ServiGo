import { useCallback, useEffect, useState } from "react";
import type { AdminNavParams, AdminRoute, DateRangeState } from "../types";

const VALID_ROUTES = new Set<AdminRoute>([
  "dashboard",
  "bookings",
  "payments",
  "phone-booking",
  "services",
  "products",
  "technicians",
  "customers",
  "staff",
  "tickets",
  "reports",
  "account",
]);

function parseHashRoute(
  prefix: "admin" | "support",
  fallbackRoute: AdminRoute
): { route: AdminRoute; params: AdminNavParams } {
  if (typeof window === "undefined") {
    return { route: fallbackRoute, params: {} };
  }
  const rawHash = window.location.hash || "";
  const regex = new RegExp(`^#/${prefix}/([^?]+)(?:\\?(.*))?$`);
  const match = rawHash.match(regex);
  if (!match) {
    return { route: fallbackRoute, params: {} };
  }
  const candidate = match[1] as AdminRoute;
  const route = VALID_ROUTES.has(candidate) ? candidate : fallbackRoute;
  const searchParams = new URLSearchParams(match[2] || "");
  const params: AdminNavParams = {};
  const status = searchParams.get("status");
  const search = searchParams.get("search");
  const id = searchParams.get("id");
  const action = searchParams.get("action");
  if (status) params.status = status;
  if (search) params.search = search;
  if (id) params.id = id;
  if (action) params.action = action;
  return { route, params };
}

function buildHashUrl(
  prefix: "admin" | "support",
  route: AdminRoute,
  params?: AdminNavParams
): string {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.search) qs.set("search", params.search);
  if (params?.id) qs.set("id", params.id);
  if (params?.action) qs.set("action", params.action);
  const query = qs.toString();
  return `#/${prefix}/${route}${query ? `?${query}` : ""}`;
}

const SIDEBAR_STORAGE_KEY = "servigo_admin_sidebar_collapsed";

export function useAdminNavigation(
  prefix: "admin" | "support" = "admin",
  defaultRoute: AdminRoute = prefix === "support" ? "bookings" : "dashboard"
) {
  const [nav, setNav] = useState<{ route: AdminRoute; params: AdminNavParams }>(() =>
    parseHashRoute(prefix, defaultRoute)
  );
  const [actionSeq, setActionSeq] = useState(0);

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const [dateRange, setDateRange] = useState<DateRangeState>(() => ({
    preset: "30d",
    compare: true,
    customFrom: new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10),
    customTo: new Date().toISOString().slice(0, 10),
  }));

  useEffect(() => {
    const handleHashChange = () => {
      const parsed = parseHashRoute(prefix, defaultRoute);
      setNav(parsed);
      if (parsed.params.action) {
        setActionSeq((s) => s + 1);
      }
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [prefix, defaultRoute]);

  const navigate = useCallback((route: AdminRoute, params: AdminNavParams = {}) => {
    const nextHash = buildHashUrl(prefix, route, params);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    setNav({ route, params });
    if (params.action) {
      setActionSeq((s) => s + 1);
    }
  }, [prefix]);

  const clearActionParam = useCallback(() => {
    setNav((prev) => {
      if (!prev.params.action) return prev;
      const nextParams = { ...prev.params };
      delete nextParams.action;
      const nextHash = buildHashUrl(prefix, prev.route, nextParams);
      if (typeof window !== "undefined" && window.location.hash !== nextHash) {
        window.history.replaceState(null, "", nextHash);
      }
      return { route: prev.route, params: nextParams };
    });
  }, [prefix]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, []);

  return {
    route: nav.route,
    params: nav.params,
    actionSeq,
    clearActionParam,
    navigate,
    collapsed,
    toggleCollapsed,
    dateRange,
    setDateRange,
  };
}
