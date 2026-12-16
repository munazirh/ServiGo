import { Icon } from "../components/Icons";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSocket } from "../shared/socket/SocketProvider";
import {
  CardsSkeleton,
  DashboardSkeleton,
  DrawerSkeleton,
  SplitInboxSkeleton,
  TableSkeleton,
} from "../components/loading";
import { assignTechnicianToBooking, markNotificationRead } from "../shared/services/api";
import type {
  AdminAnalytics,
  AuthUser,
  BookingItem,
  NotificationItem,
  ProductItem,
  ServiceItem,
  TicketItem,
} from "../types";
import { AdminShell } from "./components/AdminShell";
import { Drawer } from "./components/Drawer";
import { SectionErrorBoundary } from "./components/ErrorBoundary";
import { formatRelativeTime } from "./utils/format";
import { useAdminNavigation } from "./hooks/useAdminNavigation";
import {
  createAdminQueryClient,
  useDashboardQuery,
  useOnlineStatus,
  useTabVisible,
} from "./hooks/useAdminQueries";
import { adminApi } from "./services/adminApiClient";
import type { AdminNavParams, AdminRoute } from "./types";

const loadDashboardScreen = () =>
  import("./screens/DashboardScreen").then((m) => ({ default: m.DashboardScreen }));
const loadBookingsScreen = () =>
  import("./screens/BookingsScreen").then((m) => ({ default: m.BookingsScreen }));
const loadPaymentsScreen = () =>
  import("./screens/PaymentsScreen").then((m) => ({ default: m.PaymentsScreen }));
const loadPhoneBookingScreen = () =>
  import("./screens/PhoneBookingScreen").then((m) => ({ default: m.PhoneBookingScreen }));
const loadServicesScreen = () =>
  import("./screens/CatalogScreens").then((m) => ({ default: m.ServicesScreen }));
const loadProductsScreen = () =>
  import("./screens/CatalogScreens").then((m) => ({ default: m.ProductsScreen }));
const loadTechniciansScreen = () =>
  import("./screens/TechniciansScreen").then((m) => ({ default: m.TechniciansScreen }));
const loadCustomersScreen = () =>
  import("./screens/PeopleScreens").then((m) => ({ default: m.CustomersScreen }));
const loadStaffScreen = () =>
  import("./screens/PeopleScreens").then((m) => ({ default: m.StaffScreen }));
const loadTicketsScreen = () =>
  import("./screens/TicketsScreen").then((m) => ({ default: m.TicketsScreen }));
const loadReportsScreen = () =>
  import("./screens/ReportsScreen").then((m) => ({ default: m.ReportsScreen }));
const loadAccountScreen = () =>
  import("./screens/AccountScreen").then((m) => ({ default: m.AccountScreen }));
const loadCommandPalette = () =>
  import("./components/CommandPalette").then((m) => ({ default: m.CommandPalette }));

const DashboardScreen = lazy(loadDashboardScreen);
const BookingsScreen = lazy(loadBookingsScreen);
const PaymentsScreen = lazy(loadPaymentsScreen);
const PhoneBookingScreen = lazy(loadPhoneBookingScreen);
const ServicesScreen = lazy(loadServicesScreen);
const ProductsScreen = lazy(loadProductsScreen);
const TechniciansScreen = lazy(loadTechniciansScreen);
const CustomersScreen = lazy(loadCustomersScreen);
const StaffScreen = lazy(loadStaffScreen);
const TicketsScreen = lazy(loadTicketsScreen);
const ReportsScreen = lazy(loadReportsScreen);
const AccountScreen = lazy(loadAccountScreen);
const CommandPalette = lazy(loadCommandPalette);

const PREFETCH_MAP: Record<AdminRoute, () => Promise<unknown>> = {
  dashboard: loadDashboardScreen,
  bookings: loadBookingsScreen,
  payments: loadPaymentsScreen,
  "phone-booking": loadPhoneBookingScreen,
  services: loadServicesScreen,
  products: loadProductsScreen,
  technicians: loadTechniciansScreen,
  customers: loadCustomersScreen,
  staff: loadStaffScreen,
  tickets: loadTicketsScreen,
  reports: loadReportsScreen,
  account: loadAccountScreen,
};

interface AdminWorkspaceProps {
  user: AuthUser | null;
  analytics: AdminAnalytics | null;
  bookings: BookingItem[];
  services: ServiceItem[];
  providers: AuthUser[];
  users: AuthUser[];
  products: ProductItem[];
  tickets: TicketItem[];
  notifications?: NotificationItem[];
  unreadNotifications: number;
  loading?: boolean;
  onRefreshAll: () => Promise<void> | void;
  onNotificationsUpdated?: (items: NotificationItem[]) => void;
  onOpenNotifications?: () => void;
  onLogout: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

function AdminWorkspaceInner({
  user,
  analytics,
  bookings,
  services,
  providers,
  users,
  products,
  tickets,
  notifications = [],
  unreadNotifications,
  loading = false,
  onRefreshAll,
  onNotificationsUpdated,
  onOpenNotifications,
  onLogout,
  onNotify,
}: AdminWorkspaceProps) {
  const {
    route,
    params,
    actionSeq,
    clearActionParam,
    navigate,
    collapsed,
    toggleCollapsed,
    dateRange,
    setDateRange,
  } = useAdminNavigation();

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [retrySeconds, setRetrySeconds] = useState(0);

  const isOnline = useOnlineStatus();
  const tabVisible = useTabVisible();
  const queryClient = useQueryClient();
  const { subscribeEvents } = useSocket();

  useEffect(() => {
    return subscribeEvents((ev) => {
      if (
        ev.type === "booking:updated" ||
        ev.type === "payment:updated" ||
        ev.type === "booking:charges-updated" ||
        ev.type === "ticket:updated" ||
        ev.type === "provider:updated" ||
        ev.type === "user:updated"
      ) {
        void queryClient.invalidateQueries();
      }
    });
  }, [queryClient, subscribeEvents]);

  const dashboardQuery = useDashboardQuery(
    dateRange,
    isOnline && route === "dashboard"
  );

  // Check /ready when offline recovery or dashboard error happens
  const checkBackendReady = useCallback(async () => {
    try {
      await adminApi.checkReady();
      setBackendUnavailable(false);
      setRetrySeconds(0);
    } catch {
      setBackendUnavailable(true);
      setRetrySeconds(15);
    }
  }, []);

  useEffect(() => {
    if (!isOnline) return;
    if (dashboardQuery.isError) {
      void checkBackendReady();
    } else if (dashboardQuery.isSuccess && backendUnavailable) {
      setBackendUnavailable(false);
      setRetrySeconds(0);
    }
  }, [
    isOnline,
    dashboardQuery.isError,
    dashboardQuery.isSuccess,
    backendUnavailable,
    checkBackendReady,
  ]);

  // Countdown & auto-retry when backend /ready reports unavailable
  useEffect(() => {
    if (!backendUnavailable || !isOnline) return;
    const id = window.setInterval(() => {
      setRetrySeconds((sec) => {
        if (sec <= 1) {
          void checkBackendReady();
          void onRefreshAll();
          return 15;
        }
        return sec - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [backendUnavailable, isOnline, checkBackendReady, onRefreshAll]);

  // Live 30s background ticket polling while viewing tickets & tab is visible
  useEffect(() => {
    if (!isOnline || !tabVisible || route !== "tickets") return;
    const id = window.setInterval(() => {
      void onRefreshAll();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [isOnline, tabVisible, route, onRefreshAll]);

  const counts = useMemo(
    () => ({
      pendingBookings: bookings.filter((b) => b.status === "pending").length,
      pendingTechnicians: providers.filter((p) => p.isApproved === false).length,
      openTickets: tickets.filter(
        (t) => t.status === "open" || t.status === "in_progress"
      ).length,
    }),
    [bookings, providers, tickets]
  );

  const attentionAlerts = useMemo(() => {
    const lowStockProducts = products.filter((p) => (p.stock ?? 0) <= 5).length;
    const list: {
      id: string;
      label: string;
      count: number;
      tone: "warn" | "amber" | "teal" | "slate";
      route: AdminRoute;
      params?: AdminNavParams;
    }[] = [
      {
        id: "pending-bookings",
        label: "pending bookings",
        count: counts.pendingBookings,
        tone: "warn",
        route: "bookings",
        params: { status: "pending" },
      },
      {
        id: "pending-providers",
        label: "pending technicians",
        count: counts.pendingTechnicians,
        tone: "amber",
        route: "technicians",
        params: { status: "pending" },
      },
      {
        id: "active-tickets",
        label: "active tickets",
        count: counts.openTickets,
        tone: "teal",
        route: "tickets",
        params: { status: "open" },
      },
      {
        id: "low-stock",
        label: "low-stock products",
        count: lowStockProducts,
        tone: "slate",
        route: "products",
        params: { status: "low-stock" },
      },
    ];
    return list.filter((item) => item.count > 0);
  }, [counts, products]);

  const totalBellCount =
    unreadNotifications + attentionAlerts.reduce((s, a) => s + a.count, 0);

  const openNotificationsDrawer = useCallback(() => {
    if (onNotificationsUpdated || attentionAlerts.length >= 0) {
      setNotifDrawerOpen(true);
    } else {
      onOpenNotifications?.();
    }
  }, [onNotificationsUpdated, attentionAlerts.length, onOpenNotifications]);

  const handleMarkNotifRead = async (id: string) => {
    try {
      await markNotificationRead(id);
      onNotificationsUpdated?.(
        notifications.map((n) => (n._id === id ? { ...n, isRead: true } : n))
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not update notification",
        true
      );
    }
  };

  const handleQuickAssign = async (bookingId: string, technicianId: string) => {
    try {
      await assignTechnicianToBooking(bookingId, technicianId);
      onNotify("Technician assigned to booking.");
      await onRefreshAll();
      void dashboardQuery.refetch();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to assign technician",
        true
      );
    }
  };

  const handlePrefetchRoute = useCallback((nextRoute: AdminRoute) => {
    void PREFETCH_MAP[nextRoute]?.();
  }, []);

  const mobileFab = useMemo<{ label: string; onClick: () => void } | null>(() => {
    switch (route) {
      case "dashboard":
      case "bookings":
        return {
          label: "New booking",
          onClick: () => navigate("phone-booking"),
        };
      case "services":
        return {
          label: "Add service",
          onClick: () => navigate("services", { action: "new" }),
        };
      case "products":
        return {
          label: "Add product",
          onClick: () => navigate("products", { action: "new" }),
        };
      case "technicians":
        return {
          label: "Verify tech",
          onClick: () => navigate("technicians", { action: "new" }),
        };
      default:
        return null;
    }
  }, [route, navigate]);

  const getFallbackForRoute = (r: AdminRoute) => {
    if (r === "dashboard") return <DashboardSkeleton />;
    if (r === "tickets") return <SplitInboxSkeleton />;
    if (r === "phone-booking") return <DrawerSkeleton />;
    if (r === "services" || r === "products" || r === "technicians") {
      return <CardsSkeleton />;
    }
    return <TableSkeleton rows={7} />;
  };

  const renderScreen = () => {
    let element: React.ReactNode;
    switch (route) {
      case "bookings":
        element = (
          <BookingsScreen
            bookings={bookings}
            providers={providers}
            services={services}
            products={products}
            dateRange={dateRange}
            params={params}
            onNavigate={navigate}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
        break;
      case "payments":
        element = (
          <PaymentsScreen
            dateRange={dateRange}
            params={params}
            onNavigate={navigate}
            onRefreshAll={onRefreshAll}
            onNotify={onNotify}
          />
        );
        break;
      case "phone-booking":
        element = (
          <PhoneBookingScreen
            services={services}
            users={users}
            params={params}
            onNavigate={navigate}
            onCreated={onRefreshAll}
            onNotify={onNotify}
          />
        );
        break;
      case "services":
        element = (
          <ServicesScreen
            services={services}
            params={params}
            actionSeq={actionSeq}
            onConsumeAction={clearActionParam}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
        break;
      case "products":
        element = (
          <ProductsScreen
            products={products}
            params={params}
            actionSeq={actionSeq}
            onConsumeAction={clearActionParam}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
        break;
      case "technicians":
        element = (
          <TechniciansScreen
            providers={providers}
            bookings={bookings}
            params={params}
            actionSeq={actionSeq}
            onConsumeAction={clearActionParam}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
        break;
      case "customers":
        element = (
          <CustomersScreen
            users={users}
            bookings={bookings}
            tickets={tickets}
            params={params}
            onNavigate={navigate}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
        break;
      case "staff":
        element = (
          <StaffScreen
            users={users}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
        break;
      case "tickets":
        element = (
          <TicketsScreen
            tickets={tickets}
            bookings={bookings}
            params={params}
            onNavigate={navigate}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
        break;
      case "reports":
        element = (
          <ReportsScreen
            bookings={bookings}
            providers={providers}
            tickets={tickets}
            dateRange={dateRange}
            onNotify={onNotify}
          />
        );
        break;
      case "account":
        element = (
          <AccountScreen
            user={user}
            unreadNotifications={totalBellCount}
            onOpenNotifications={openNotificationsDrawer}
            onNavigate={navigate}
            onLogout={onLogout}
          />
        );
        break;
      case "dashboard":
      default:
        element = (
          <DashboardScreen
            analytics={analytics}
            serverDashboard={dashboardQuery.data || null}
            bookings={bookings}
            services={services}
            providers={providers}
            users={users}
            products={products}
            tickets={tickets}
            dateRange={dateRange}
            loading={loading || (dashboardQuery.isLoading && bookings.length === 0)}
            dashboardError={dashboardQuery.isError ? dashboardQuery.error : null}
            onRetryDashboard={() => void dashboardQuery.refetch()}
            onNavigate={navigate}
            onQuickAssign={handleQuickAssign}
          />
        );
        break;
    }

    return (
      <SectionErrorBoundary
        key={route}
        scope={`Admin ${route}`}
        onReset={() => void onRefreshAll()}
      >
        <Suspense fallback={getFallbackForRoute(route)}>{element}</Suspense>
      </SectionErrorBoundary>
    );
  };

  const handleOpenCommandPalette = useCallback(() => {
    void loadCommandPalette();
    setPaletteOpen(true);
  }, []);

  return (
    <AdminShell
      route={route}
      onNavigate={(r, p) => {
        navigate(r, p);
        void PREFETCH_MAP[r]?.();
      }}
      collapsed={collapsed}
      onToggleCollapsed={toggleCollapsed}
      dateRange={dateRange}
      onDateRangeChange={setDateRange}
      user={user}
      unreadNotifications={totalBellCount}
      counts={counts}
      onOpenNotifications={openNotificationsDrawer}
      onOpenCommandPalette={handleOpenCommandPalette}
      onLogout={onLogout}
      isFetching={loading || dashboardQuery.isFetching}
      isOffline={!isOnline}
      backendUnavailable={backendUnavailable}
      retrySeconds={retrySeconds}
      onRetryBackend={() => {
        void checkBackendReady();
        void onRefreshAll();
      }}
      onPrefetchRoute={handlePrefetchRoute}
      mobileFab={mobileFab}
    >
      {renderScreen()}

      {paletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            onNavigate={navigate}
            bookings={bookings}
            users={users}
            providers={providers}
            services={services}
            products={products}
            tickets={tickets}
          />
        </Suspense>
      )}

      <Drawer
        open={notifDrawerOpen}
        onClose={() => setNotifDrawerOpen(false)}
        title="Notifications & alerts"
        subtitle="Operational queue status and live portal updates"
        size="md"
      >
        <div className="adm-notif-drawer-body">
          <div className="adm-detail-block">
            <h4>Needs attention</h4>
            {attentionAlerts.length === 0 ? (
              <div className="adm-all-clear">
                <Icon name="check" size={16} />
                <span>
                  All clear — no pending dispatch, technician approvals, urgent tickets, or low-stock alerts.
                </span>
              </div>
            ) : (
              <div className="adm-attention-chips">
                {attentionAlerts.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className={`adm-att-chip tone-${chip.tone}`}
                    onClick={() => {
                      setNotifDrawerOpen(false);
                      navigate(chip.route, chip.params);
                    }}
                  >
                    <strong className="tnum">{chip.count}</strong>
                    <span>{chip.label}</span>
                    <Icon name="chevron" size={14} />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="adm-detail-block">
            <h4>Live updates</h4>
            {notifications.length === 0 ? (
              <div className="adm-panel-empty">
                No notifications yet. Booking &amp; assignment updates appear here.
              </div>
            ) : (
              <ul className="adm-notif-list">
                {notifications.map((item) => (
                  <li
                    key={item._id}
                    className={`adm-notif-card ${item.isRead ? "" : "is-unread"}`}
                  >
                    <div className="adm-notif-copy">
                      <b>{item.title}</b>
                      <p>{item.message}</p>
                      <small className="tnum">{formatRelativeTime(item.createdAt)}</small>
                    </div>
                    {!item.isRead && (
                      <button
                        type="button"
                        className="adm-mini-btn"
                        onClick={() => void handleMarkNotifRead(item._id)}
                      >
                        Mark read
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Drawer>
    </AdminShell>
  );
}

export function AdminWorkspace(props: AdminWorkspaceProps) {
  const queryClient = useMemo(() => createAdminQueryClient(), []);
  return (
    <QueryClientProvider client={queryClient}>
      <AdminWorkspaceInner {...props} />
    </QueryClientProvider>
  );
}
