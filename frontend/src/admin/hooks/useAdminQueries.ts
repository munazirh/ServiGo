import { useEffect, useState } from "react";
import {
  keepPreviousData,
  QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { AdminApiError, adminApi } from "../services/adminApiClient";
import type { DateRangeState } from "../types";
import { resolveDateWindow } from "../utils/format";

export function createAdminQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        placeholderData: keepPreviousData,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        retry: (failureCount, err) => {
          if (err instanceof AdminApiError && err.status >= 400 && err.status < 500) {
            return false;
          }
          return failureCount < 2;
        },
      },
    },
  });
}

export function useOnlineStatus() {
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  return online;
}

export function useTabVisible() {
  const [visible, setVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState === "visible"
  );

  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  return visible;
}

export function useDashboardQuery(dateRange: DateRangeState, enabled = true) {
  const visible = useTabVisible();
  const win = resolveDateWindow(dateRange);
  const from = win.currentStart.toISOString().slice(0, 10);
  const to = win.currentEnd.toISOString().slice(0, 10);

  return useQuery({
    queryKey: ["admin", "dashboard", from, to, dateRange.compare],
    queryFn: ({ signal }) =>
      adminApi.getDashboard({ from, to, compare: dateRange.compare, signal }),
    enabled,
    refetchInterval: visible ? 60_000 : false,
  });
}

export function useReportQuery<T = Record<string, unknown>>(
  type: "revenue" | "bookings" | "quality" | "technicians",
  dateRange: DateRangeState,
  enabled = true
) {
  const win = resolveDateWindow(dateRange);
  const from = win.currentStart.toISOString().slice(0, 10);
  const to = win.currentEnd.toISOString().slice(0, 10);

  return useQuery({
    queryKey: ["admin", "report", type, from, to, dateRange.compare],
    queryFn: ({ signal }) =>
      adminApi.getReport<T>(type, { from, to, compare: dateRange.compare, signal }),
    enabled,
  });
}

export function usePrefetchAdminDetails() {
  const qc = useQueryClient();
  return {
    prefetchBooking: (id: string) =>
      qc.prefetchQuery({
        queryKey: ["admin", "booking-detail", id],
        queryFn: ({ signal }) => adminApi.getBookingDetail(id, signal),
        staleTime: 20_000,
      }),
    prefetchUser360: (id: string) =>
      qc.prefetchQuery({
        queryKey: ["admin", "user-360", id],
        queryFn: ({ signal }) => adminApi.getUser360(id, signal),
        staleTime: 20_000,
      }),
    prefetchProvider: (id: string) =>
      qc.prefetchQuery({
        queryKey: ["admin", "provider-detail", id],
        queryFn: ({ signal }) => adminApi.getProviderDetail(id, signal),
        staleTime: 20_000,
      }),
  };
}
