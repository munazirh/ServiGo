import { useCallback, useEffect, useState } from "react";
import type { AdminNavParams, AdminRoute, DateRangeState } from "../types";

const VALID_ROUTES = new Set<AdminRoute>([
  "dashboard",
  "bookings",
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

function parseHashRoute(): { route: AdminRoute; params: AdminNavParams } {
  if (typeof window === "undefined") {
    return { route: "dashboard", params: {} };
  }
  const rawHash = window.location.hash || "";
  const match = rawHash.match(/^#\/admin\/([^?]+)(?:\?(.*))?$/);
  if (!match) {
    return { route: "dashboard", params: {} };
  }
  const candidate = match[1] as AdminRoute;
  const route = VALID_ROUTES.has(candidate) ? candidate : "dashboard";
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

function buildHashUrl(route: AdminRoute, params?: AdminNavParams): string {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.search) qs.set("search", params.search);
  if (params?.id) qs.set("id", params.id);
  if (params?.action) qs.set("action", params.action);
  const query = qs.toString();
  return `#/admin/${route}${query ? `?${query}` : ""}`;
}

const SIDEBAR_STORAGE_KEY = "servigo_admin_sidebar_collapsed";

export function useAdminNavigation() {
  const [nav, setNav] = useState<{ route: AdminRoute; params: AdminNavParams }>(() =>
    parseHashRoute()
  );

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const [dateRange, setDateRange] = useState<DateRangeState>({
    preset: "30d",
    compare: true,
    customFrom: new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10),
    customTo: new Date().toISOString().slice(0, 10),
  });

  useEffect(() => {
    const handleHashChange = () => {
      setNav(parseHashRoute());
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  const navigate = useCallback((route: AdminRoute, params: AdminNavParams = {}) => {
    const nextHash = buildHashUrl(route, params);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    setNav({ route, params });
  }, []);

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
    navigate,
    collapsed,
    toggleCollapsed,
    dateRange,
    setDateRange,
  };
}
