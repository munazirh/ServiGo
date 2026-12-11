import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { AppBootLoader, GearLoader } from "./components/loading";
import { SocketProvider, type RealtimeDomainEvent } from "./shared/socket/SocketProvider";
import {
  fetchAdminAnalytics,
  fetchAdminBookings,
  fetchAdminProviders,
  fetchAdminServices,
  fetchAdminUsers,
  fetchAllTickets,
  fetchCurrentUser,
  fetchMyBookings,
  fetchMyNotifications,
  fetchMyTickets,
  fetchProducts,
  fetchServices,
  fetchTechnicianDashboard,
  registerUnauthorizedHandler,
  subscribeApiActivity,
  type ApiActivitySnapshot,
} from "./shared/services/api";
import type {
  AdminAnalytics,
  AuthUser,
  BookingItem,
  NotificationItem,
  ProductItem,
  Role,
  ServiceItem,
  SessionState,
  TechnicianDashboardData,
  TicketItem,
} from "./types";
import {
  clearAuthSession,
  getStoredSession,
  markLoginSeen,
  saveAuthSession,
} from "./utils/session";

const LoginPanel = lazy(() => import("./components/LoginPanel"));
const CustomerPortal = lazy(() => import("./portals/customer/CustomerPortal"));
const TechnicianPortalEntry = lazy(
  () => import("./portals/technician/TechnicianPortalEntry")
);
const SupportPortalEntry = lazy(
  () => import("./portals/support/SupportPortalEntry")
);
const AdminPortalEntry = lazy(() => import("./portals/admin/AdminPortalEntry"));

type LoginIntent =
  | { type: "book"; idOrCat?: string }
  | { type: "screen"; screen: string }
  | null;

const ROLE_HOME_HASH: Record<Role, string> = {
  customer: "#/customer/home",
  technician: "#/technician/overview",
  support: "#/support/overview",
  admin: "#/admin/dashboard",
};

export default function App() {
  const [session, setSession] = useState<SessionState | null>(() =>
    getStoredSession()
  );
  const [verifyingSession, setVerifyingSession] = useState<boolean>(() => {
    const s = getStoredSession();
    return Boolean(s && s.role !== "customer");
  });
  const [loginOpen, setLoginOpen] = useState(false);
  const [pendingIntent, setPendingIntent] = useState<LoginIntent>(null);
  const [pendingBookTarget, setPendingBookTarget] = useState<string | null>(null);

  const [apiActivity, setApiActivity] = useState<ApiActivitySnapshot>({
    activeRequests: 0,
    activeMutations: 0,
    activeLabel: "",
  });
  useEffect(() => subscribeApiActivity(setApiActivity), []);

  const [toast, setToast] = useState<{
    message: string;
    isError: boolean;
    deepLink?: string;
  } | null>(null);

  // Catalog + role-scoped datasets
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const [catalogError, setCatalogError] = useState("");

  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const [techData, setTechData] = useState<TechnicianDashboardData | null>(null);
  const [techLoading, setTechLoading] = useState(false);
  const [techError, setTechError] = useState("");

  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [staffBookings, setStaffBookings] = useState<BookingItem[]>([]);
  const [staffServices, setStaffServices] = useState<ServiceItem[]>([]);
  const [staffProviders, setStaffProviders] = useState<AuthUser[]>([]);
  const [staffUsers, setStaffUsers] = useState<AuthUser[]>([]);
  const [adminTickets, setAdminTickets] = useState<TicketItem[]>([]);

  const role: Role = session?.role || "customer";

  const notify = useCallback((message: string, isError = false, deepLink?: string) => {
    setToast({ message, isError, deepLink });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const clearSessionState = useCallback(() => {
    clearAuthSession();
    setSession(null);
    setBookings([]);
    setTickets([]);
    setNotifications([]);
    setTechData(null);
    setAnalytics(null);
    setStaffBookings([]);
    setStaffServices([]);
    setStaffProviders([]);
    setStaffUsers([]);
    setAdminTickets([]);
  }, []);

  const logout = useCallback(() => {
    clearSessionState();
    window.location.hash = ROLE_HOME_HASH.customer;
    setLoginOpen(true);
  }, [clearSessionState]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      clearSessionState();
      setLoginOpen(true);
      notify("Session expired. Please sign in again.", true);
    });
  }, [clearSessionState, notify]);

  // Server-verified role reconciliation (prevents manual localStorage role tampering)
  useEffect(() => {
    const stored = getStoredSession();
    if (!stored) {
      setVerifyingSession(false);
      return;
    }
    let cancelled = false;
    fetchCurrentUser()
      .then((res) => {
        if (cancelled) return;
        const verified = saveAuthSession(stored.token, res.user);
        setSession(verified);
        if (!window.location.hash.startsWith(`#/${verified.role}/`)) {
          window.location.hash = ROLE_HOME_HASH[verified.role];
        }
      })
      .catch(() => {
        if (cancelled) return;
        clearSessionState();
        window.location.hash = ROLE_HOME_HASH.customer;
      })
      .finally(() => {
        if (!cancelled) setVerifyingSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clearSessionState]);

  const loadPublicCatalog = useCallback(async () => {
    try {
      setLoadingServices(true);
      setCatalogError("");
      const [srvList, prodList] = await Promise.all([
        fetchServices("all"),
        fetchProducts().catch(() => []),
      ]);
      setServices(Array.isArray(srvList) ? srvList : []);
      setProducts(Array.isArray(prodList) ? prodList : []);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unable to load services right now. Please tap Retry.";
      setCatalogError(msg);
      notify(msg, true);
    } finally {
      setLoadingServices(false);
    }
  }, [notify]);

  const loadRoleData = useCallback(async () => {
    if (!session || verifyingSession) return;

    fetchMyNotifications()
      .then((list) => setNotifications(Array.isArray(list) ? list : []))
      .catch(() => setNotifications([]));

    if (session.role === "customer") {
      try {
        setLoadingBookings(true);
        setLoadingTickets(true);
        const [myBk, myTk] = await Promise.all([
          fetchMyBookings().catch(() => []),
          fetchMyTickets().catch(() => []),
        ]);
        setBookings(Array.isArray(myBk) ? myBk : []);
        setTickets(Array.isArray(myTk) ? myTk : []);
      } finally {
        setLoadingBookings(false);
        setLoadingTickets(false);
      }
      return;
    }

    if (session.role === "technician") {
      try {
        setTechLoading(true);
        setTechError("");
        const data = await fetchTechnicianDashboard();
        setTechData(data);
      } catch (err) {
        setTechError(
          err instanceof Error
            ? err.message
            : "Unable to load your technician dashboard right now."
        );
      } finally {
        setTechLoading(false);
      }
      return;
    }

    if (session.role === "support" || session.role === "admin") {
      const tasks: Promise<unknown>[] = [
        fetchAdminBookings().then((d) => setStaffBookings(d || [])),
        fetchAdminServices().then((d) => setStaffServices(d || [])),
        fetchAdminProviders().then((d) => setStaffProviders(d || [])),
        fetchAdminUsers("all").then((d) => setStaffUsers(d || [])),
        fetchAllTickets()
          .then((d) => setAdminTickets(d.tickets || []))
          .catch(() => setAdminTickets([])),
        fetchProducts()
          .then((d) => setProducts(d || []))
          .catch(() => {}),
      ];
      if (session.role === "admin") {
        tasks.push(
          fetchAdminAnalytics()
            .then((d) => setAnalytics(d))
            .catch(() => {})
        );
      }
      await Promise.allSettled(tasks);
    }
  }, [session, verifyingSession]);

  useEffect(() => {
    if (role === "customer") {
      void loadPublicCatalog();
    }
  }, [role, loadPublicCatalog]);

  useEffect(() => {
    void loadRoleData();
  }, [loadRoleData]);

  const handleIncomingNotification = useCallback(
    (incoming: NotificationItem & { deepLink?: string }) => {
      setNotifications((prev) => {
        if (prev.some((n) => n._id === incoming._id)) return prev;
        return [incoming, ...prev].slice(0, 60);
      });
      notify(
        `${incoming.title}: ${incoming.message}`,
        false,
        incoming.deepLink || undefined
      );
    },
    [notify]
  );

  const handleDomainEvent = useCallback(
    (event: RealtimeDomainEvent) => {
      const p = event.payload || {};
      if (event.type === "booking:unassigned" && typeof p.bookingId === "string") {
        const dropId = p.bookingId;
        setTechData((prev) =>
          prev
            ? {
                ...prev,
                assignedJobs: prev.assignedJobs.filter((j) => j._id !== dropId),
                stats: {
                  ...prev.stats,
                  activeJobs: Math.max(
                    0,
                    prev.assignedJobs.filter((j) => j._id !== dropId).length
                  ),
                },
              }
            : prev
        );
      }

      if (
        event.type === "booking:updated" &&
        typeof p.bookingId === "string" &&
        typeof p.status === "string"
      ) {
        const bId = p.bookingId;
        const nextStatus = p.status as BookingItem["status"];
        setBookings((prev) =>
          prev.map((b) => (b._id === bId ? { ...b, status: nextStatus } : b))
        );
        setStaffBookings((prev) =>
          prev.map((b) => (b._id === bId ? { ...b, status: nextStatus } : b))
        );
      }

      void loadRoleData();
    },
    [loadRoleData]
  );

  const handleForceLogout = useCallback(
    (reason: string) => {
      clearSessionState();
      window.location.hash = ROLE_HOME_HASH.customer;
      setLoginOpen(true);
      notify(reason || "Session ended. Please sign in again.", true);
    },
    [clearSessionState, notify]
  );

  const authenticate = (nextSession: SessionState) => {
    setSession(nextSession);
    setLoginOpen(false);
    setVerifyingSession(false);

    if (nextSession.role === "customer") {
      if (pendingIntent?.type === "book") {
        setPendingBookTarget(pendingIntent.idOrCat || "");
        window.location.hash = "#/customer/home";
      } else if (pendingIntent?.type === "screen") {
        window.location.hash = `#/customer/${pendingIntent.screen}`;
      } else {
        window.location.hash = ROLE_HOME_HASH.customer;
      }
    } else {
      setPendingBookTarget(null);
      window.location.hash = ROLE_HOME_HASH[nextSession.role];
    }
    setPendingIntent(null);
  };

  const closeLogin = () => {
    markLoginSeen();
    setLoginOpen(false);
    setPendingIntent(null);
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const showBlockingLoader = apiActivity.activeMutations > 0;

  if (verifyingSession) {
    return <AppBootLoader label="Verifying your ServiGo portal..." />;
  }

  const renderActivePortal = () => {
    if (role === "admin" && session) {
      return (
        <AdminPortalEntry
          user={session.user}
          analytics={analytics}
          bookings={staffBookings}
          services={staffServices}
          providers={staffProviders}
          users={staffUsers}
          products={products}
          tickets={adminTickets}
          notifications={notifications}
          unreadNotifications={unreadCount}
          loading={apiActivity.activeRequests > 0 && !analytics}
          onRefreshAll={async () => {
            await Promise.all([loadRoleData(), loadPublicCatalog()]);
          }}
          onNotificationsUpdated={setNotifications}
          onLogout={logout}
          onNotify={notify}
        />
      );
    }

    if (role === "support" && session) {
      return (
        <SupportPortalEntry
          session={session}
          bookings={staffBookings}
          services={staffServices}
          providers={staffProviders}
          users={staffUsers}
          products={products}
          tickets={adminTickets}
          notifications={notifications}
          unreadNotifications={unreadCount}
          onNotificationsUpdated={setNotifications}
          onRefreshAll={loadRoleData}
          onLogout={logout}
          onNotify={notify}
        />
      );
    }

    if (role === "technician" && session) {
      return (
        <TechnicianPortalEntry
          session={session}
          techData={techData}
          loading={techLoading}
          error={techError}
          notifications={notifications}
          unreadNotifications={unreadCount}
          onNotificationsUpdated={setNotifications}
          onRefresh={loadRoleData}
          onLogout={logout}
          onNotify={notify}
        />
      );
    }

    return (
      <CustomerPortal
        session={session}
        services={services}
        products={products}
        bookings={bookings}
        tickets={tickets}
        notifications={notifications}
        loadingServices={loadingServices}
        loadingBookings={loadingBookings}
        loadingTickets={loadingTickets}
        catalogError={catalogError}
        pendingBookTarget={pendingBookTarget}
        onClearPendingBookTarget={() => setPendingBookTarget(null)}
        onNotificationsUpdated={setNotifications}
        onRefreshServices={loadPublicCatalog}
        onRefreshRoleData={loadRoleData}
        onRequireLogin={(intent) => {
          setPendingIntent(intent || null);
          setLoginOpen(true);
        }}
        onLogout={logout}
        onNotify={notify}
      />
    );
  };

  return (
    <SocketProvider
      token={verifyingSession ? null : session?.token || null}
      unreadCount={unreadCount}
      onIncomingNotification={handleIncomingNotification}
      onDomainEvent={handleDomainEvent}
      onReconnectSync={() => void loadRoleData()}
      onForceLogout={handleForceLogout}
    >
      {role !== "admin" && apiActivity.activeRequests > 0 && (
        <div className="servigo-top-progress" role="progressbar" aria-label="Loading" />
      )}

      <Suspense fallback={<AppBootLoader label="Loading your ServiGo workspace..." />}>
        {renderActivePortal()}
      </Suspense>

      {toast && (
        <div
          className={`servigo-toast ${toast.isError ? "error" : ""}`}
          role="status"
          aria-live="polite"
        >
          <span>{toast.message}</span>
          {toast.deepLink && (
            <button
              type="button"
              className="servigo-toast-link"
              onClick={() => {
                if (toast.deepLink) window.location.hash = toast.deepLink;
                setToast(null);
              }}
            >
              Open
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            ×
          </button>
        </div>
      )}

      {loginOpen && (
        <Suspense fallback={<AppBootLoader label="Loading..." />}>
          <LoginPanel
            open={loginOpen}
            onAuthenticated={authenticate}
            onClose={closeLogin}
            onNotify={notify}
          />
        </Suspense>
      )}

      {showBlockingLoader && (
        <div className="sg-boot-overlay" role="status" aria-live="polite">
          <GearLoader size="md" label={apiActivity.activeLabel || "Please wait..."} />
        </div>
      )}
    </SocketProvider>
  );
}
