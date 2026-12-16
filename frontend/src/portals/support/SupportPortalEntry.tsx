import "../../styles/admin.css";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icons";
import {
  CardsSkeleton,
  DrawerSkeleton,
  SplitInboxSkeleton,
  TableSkeleton,
} from "../../components/loading";
import { markNotificationRead } from "../../shared/services/api";
import { PortalErrorBoundary } from "../../shared/components/PortalErrorBoundary";
import { getStaffCapabilities } from "../../shared/config/capabilities";
import { useDocumentTitle } from "../../shared/hooks/useDocumentTitle";
import { AdminShell } from "../../admin/components/AdminShell";
import { Drawer } from "../../admin/components/Drawer";
import { SectionErrorBoundary } from "../../admin/components/ErrorBoundary";
import { useAdminNavigation } from "../../admin/hooks/useAdminNavigation";
import { useOnlineStatus, useTabVisible } from "../../admin/hooks/useAdminQueries";
import { adminApi } from "../../admin/services/adminApiClient";
import type { AdminNavParams, AdminRoute } from "../../admin/types";
import { formatRelativeTime } from "../../admin/utils/format";
import type {
  AuthUser,
  BookingItem,
  NotificationItem,
  ProductItem,
  ServiceItem,
  SessionState,
  TicketItem,
} from "../../types";

const loadBookingsScreen = () =>
  import("../../admin/screens/BookingsScreen").then((m) => ({ default: m.BookingsScreen }));
const loadPaymentsScreen = () =>
  import("../../admin/screens/PaymentsScreen").then((m) => ({ default: m.PaymentsScreen }));
const loadPhoneBookingScreen = () =>
  import("../../admin/screens/PhoneBookingScreen").then((m) => ({ default: m.PhoneBookingScreen }));
const loadTechniciansScreen = () =>
  import("../../admin/screens/TechniciansScreen").then((m) => ({ default: m.TechniciansScreen }));
const loadCustomersScreen = () =>
  import("../../admin/screens/PeopleScreens").then((m) => ({ default: m.CustomersScreen }));
const loadTicketsScreen = () =>
  import("../../admin/screens/TicketsScreen").then((m) => ({ default: m.TicketsScreen }));
const loadAccountScreen = () =>
  import("../../admin/screens/AccountScreen").then((m) => ({ default: m.AccountScreen }));
const loadCommandPalette = () =>
  import("../../admin/components/CommandPalette").then((m) => ({ default: m.CommandPalette }));

const BookingsScreen = lazy(loadBookingsScreen);
const PaymentsScreen = lazy(loadPaymentsScreen);
const PhoneBookingScreen = lazy(loadPhoneBookingScreen);
const TechniciansScreen = lazy(loadTechniciansScreen);
const CustomersScreen = lazy(loadCustomersScreen);
const TicketsScreen = lazy(loadTicketsScreen);
const AccountScreen = lazy(loadAccountScreen);
const CommandPalette = lazy(loadCommandPalette);

const SUPPORT_ALLOWED_ROUTES = new Set<AdminRoute>([
  "bookings",
  "payments",
  "phone-booking",
  "technicians",
  "customers",
  "tickets",
  "account",
]);

interface SupportPortalEntryProps {
  session: SessionState | null;
  bookings: BookingItem[];
  services: ServiceItem[];
  providers: AuthUser[];
  users: AuthUser[];
  products: ProductItem[];
  tickets: TicketItem[];
  notifications: NotificationItem[];
  unreadNotifications: number;
  onNotificationsUpdated: (items: NotificationItem[]) => void;
  onRefreshAll: () => Promise<void> | void;
  onLogout: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export default function SupportPortalEntry({
  session,
  bookings,
  services,
  providers,
  users,
  products,
  tickets,
  notifications,
  unreadNotifications,
  onNotificationsUpdated,
  onRefreshAll,
  onLogout,
  onNotify,
}: SupportPortalEntryProps) {
  useDocumentTitle("Support · ServiGo", unreadNotifications);
  const capabilities = useMemo(() => getStaffCapabilities("support"), []);
  const {
    route: rawRoute,
    params,
    navigate: rawNavigate,
    collapsed,
    toggleCollapsed,
    dateRange,
    setDateRange,
  } = useAdminNavigation("support", "bookings");

  const route: AdminRoute = SUPPORT_ALLOWED_ROUTES.has(rawRoute) ? rawRoute : "bookings";

  useEffect(() => {
    if (!SUPPORT_ALLOWED_ROUTES.has(rawRoute)) {
      rawNavigate("bookings");
    }
  }, [rawRoute, rawNavigate]);

  const navigate = useCallback(
    (nextRoute: AdminRoute, nextParams?: AdminNavParams) => {
      if (!SUPPORT_ALLOWED_ROUTES.has(nextRoute)) {
        rawNavigate("bookings", nextParams);
        return;
      }
      rawNavigate(nextRoute, nextParams);
    },
    [rawNavigate]
  );

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [retrySeconds, setRetrySeconds] = useState(0);

  const isOnline = useOnlineStatus();
  const tabVisible = useTabVisible();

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
      pendingTechnicians: 0,
      openTickets: tickets.filter((t) => t.status === "open" || t.status === "in_progress").length,
    }),
    [bookings, tickets]
  );

  const attentionAlerts = useMemo(() => {
    const items: {
      id: string;
      label: string;
      count: number;
      tone: "amber" | "teal";
      route: AdminRoute;
      params?: AdminNavParams;
    }[] = [
      {
        id: "sup-pending-bookings",
        label: "pending bookings",
        count: counts.pendingBookings,
        tone: "amber",
        route: "bookings",
        params: { status: "pending" },
      },
      {
        id: "sup-open-tickets",
        label: "open tickets",
        count: counts.openTickets,
        tone: "teal",
        route: "tickets",
        params: { status: "open" },
      },
    ];
    return items.filter((item) => item.count > 0);
  }, [counts]);

  const totalBellCount = Math.max(unreadNotifications, attentionAlerts.length);

  const handleMarkNotifRead = async (id: string) => {
    try {
      await markNotificationRead(id);
      onNotificationsUpdated(
        notifications.map((n) => (n._id === id ? { ...n, isRead: true } : n))
      );
    } catch {
      // ignore non-critical error
    }
  };

  const handlePrefetchRoute = useCallback((nextRoute: AdminRoute) => {
    switch (nextRoute) {
      case "bookings":
        void loadBookingsScreen();
        break;
      case "phone-booking":
        void loadPhoneBookingScreen();
        break;
      case "technicians":
        void loadTechniciansScreen();
        break;
      case "customers":
        void loadCustomersScreen();
        break;
      case "tickets":
        void loadTicketsScreen();
        break;
      case "account":
        void loadAccountScreen();
        break;
      default:
        break;
    }
  }, []);

  const mobileFab = useMemo<{ label: string; onClick: () => void } | null>(() => {
    if (route === "bookings") {
      return { label: "Phone booking", onClick: () => navigate("phone-booking") };
    }
    return null;
  }, [route, navigate]);

  const getFallback = (r: AdminRoute) => {
    if (r === "tickets") return <SplitInboxSkeleton />;
    if (r === "phone-booking") return <DrawerSkeleton />;
    if (r === "technicians") return <CardsSkeleton />;
    return <TableSkeleton rows={6} />;
  };

  const renderScreen = () => {
    let element: React.ReactNode;
    switch (route) {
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
      case "payments":
        element = (
          <PaymentsScreen
            dateRange={dateRange}
            params={params}
            capabilities={capabilities}
            onNavigate={navigate}
            onRefreshAll={onRefreshAll}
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
            readOnly={true}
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
            canBlockUsers={false}
            onNavigate={navigate}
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
      case "account":
        element = (
          <AccountScreen
            user={session?.user || null}
            roleLabel="Support Agent"
            accessLabel="Support Desk · Dispatch, Caller Booking & Tickets"
            portalLabel="Support Desk"
            unreadNotifications={totalBellCount}
            onOpenNotifications={() => setNotifDrawerOpen(true)}
            onNavigate={navigate}
            onLogout={onLogout}
          />
        );
        break;
      case "bookings":
      default:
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
    }

    return (
      <SectionErrorBoundary key={route} scope={`Support ${route}`} onReset={() => void onRefreshAll()}>
        <Suspense fallback={getFallback(route)}>{element}</Suspense>
      </SectionErrorBoundary>
    );
  };

  return (
    <PortalErrorBoundary portalName="Support Desk" onReset={() => void onRefreshAll()}>
      <div className="app-shell role-support">
        <AdminShell
          route={route}
          onNavigate={(r, p) => {
            navigate(r, p);
            handlePrefetchRoute(r);
          }}
          collapsed={collapsed}
          onToggleCollapsed={toggleCollapsed}
          dateRange={dateRange}
          onDateRangeChange={setDateRange}
          user={session?.user || null}
          portalTitle="Support Desk"
          rootCrumb="Support"
          capabilities={capabilities}
          unreadNotifications={totalBellCount}
          counts={counts}
          onOpenNotifications={() => setNotifDrawerOpen(true)}
          onOpenCommandPalette={() => {
            void loadCommandPalette();
            setPaletteOpen(true);
          }}
          onLogout={onLogout}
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
                capabilities={capabilities}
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
            title="Support desk alerts"
            subtitle="Live dispatch queue and ticket notifications"
            size="md"
          >
            <div className="adm-notif-drawer-body">
              <div className="adm-detail-block">
                <h4>Needs attention</h4>
                {attentionAlerts.length === 0 ? (
                  <div className="adm-all-clear">
                    <Icon name="check" size={16} />
                    <span>All clear — no pending dispatch or open support tickets.</span>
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
                    No notifications yet. Live updates appear here as bookings move.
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
      </div>
    </PortalErrorBoundary>
  );
}
