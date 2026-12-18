import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { AppBootLoader, GearLoader } from "./components/loading";
import { PortalErrorBoundary } from "./shared/components/PortalErrorBoundary";
import { SocketProvider, type RealtimeDomainEvent } from "./shared/socket/SocketProvider";
import { COPY } from "./copy";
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
  isSessionInvalidError,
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
const PublicPayLinkView = lazy(() =>
  import("./portals/public/PublicPayLinkView").then((m) => ({ default: m.PublicPayLinkView }))
);

type LoginIntent =
  | { type: "book"; idOrCat?: string }
  | { type: "screen"; screen: string }
  | null;

const ROLE_HOME_HASH: Record<Role, string> = {
  customer: "#/customer/home",
  technician: "#/technician/today",
  support: "#/support/bookings",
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
  const [reconnectBanner, setReconnectBanner] = useState<{
    reconnecting: boolean;
    exhausted: boolean;
    attempt: number;
  }>({ reconnecting: false, exhausted: false, attempt: 0 });
  const [bootstrapRetryTick, setBootstrapRetryTick] = useState(0);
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
    const onError = (ev: ErrorEvent) => {
      if (ev.error) {
        notify(COPY.errors.unexpectedUi, true);
      }
    };
    const onUnhandledRejection = (ev: PromiseRejectionEvent) => {
      const reason = ev.reason;
      const msg =
        reason instanceof Error && reason.message
          ? reason.message
          : COPY.errors.genericRetry;
      if (import.meta.env.DEV) {
        console.warn("[UnhandledRejection]", reason);
      }
      notify(msg, true);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, [notify]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      clearSessionState();
      setLoginOpen(true);
      notify("Session expired. Please sign in again.", true);
    });
  }, [clearSessionState, notify]);

  // Server-verified role reconciliation: ONLY clear session on true 401/blocked 403;
  // on 503/network/timeout (e.g. Render wake-up) keep session and retry up to ~60s.
  useEffect(() => {
    const stored = getStoredSession();
    if (!stored) {
      setVerifyingSession(false);
      setReconnectBanner({ reconnecting: false, exhausted: false, attempt: 0 });
      return;
    }

    let cancelled = false;
    let retryTimer: number | null = null;
    const BACKOFF_MS = [2000, 4000, 8000, 12000, 15000, 15000]; // ~56s total wake window

    const verify = async (attemptIdx: number) => {
      try {
        const res = await fetchCurrentUser();
        if (cancelled) return;
        const verified = saveAuthSession(stored.token, res.user);
        setSession(verified);
        setReconnectBanner({ reconnecting: false, exhausted: false, attempt: 0 });
        setVerifyingSession(false);
        if (!window.location.hash.startsWith(`#/${verified.role}/`)) {
          window.location.hash = ROLE_HOME_HASH[verified.role];
        }
      } catch (err) {
        if (cancelled) return;
        if (isSessionInvalidError(err)) {
          clearSessionState();
          setReconnectBanner({ reconnecting: false, exhausted: false, attempt: 0 });
          setVerifyingSession(false);
          window.location.hash = ROLE_HOME_HASH.customer;
          notify("Session expired. Please sign in again.", true);
          return;
        }
        // Network error / timeout / 5xx / 503 DB_UNAVAILABLE -> preserve session & retry calmly
        const delayMs = BACKOFF_MS[attemptIdx];
        if (delayMs !== undefined) {
          setReconnectBanner({ reconnecting: true, exhausted: false, attempt: attemptIdx + 1 });
          retryTimer = window.setTimeout(() => {
            void verify(attemptIdx + 1);
          }, delayMs);
        } else {
          setReconnectBanner({ reconnecting: true, exhausted: true, attempt: attemptIdx });
          setVerifyingSession(false);
        }
      }
    };

    void verify(0);

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [clearSessionState, notify, bootstrapRetryTick]);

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
        (event.type === "payment:updated" || event.type === "booking:charges-updated") &&
        typeof p.bookingId === "string"
      ) {
        const bId = p.bookingId;
        const nextPaymentState = p.paymentState as BookingItem["paymentState"] | undefined;
        const nextPaymentStatus = p.paymentStatus as BookingItem["paymentStatus"] | undefined;
        const nextTotals = p.totals as BookingItem["totals"] | undefined;
        const nextDueVersion = typeof p.dueVersion === "number" ? p.dueVersion : undefined;
        const patchItem = (b: BookingItem): BookingItem =>
          b._id === bId
            ? {
                ...b,
                ...(nextPaymentState ? { paymentState: nextPaymentState } : {}),
                ...(nextPaymentStatus ? { paymentStatus: nextPaymentStatus } : {}),
                ...(nextTotals ? { totals: nextTotals, price: Number((nextTotals.payablePaise / 100).toFixed(2)) } : {}),
                ...(nextDueVersion !== undefined ? { dueVersion: nextDueVersion } : {}),
              }
            : b;
        setBookings((prev) => prev.map(patchItem));
        setStaffBookings((prev) => prev.map(patchItem));
        setTechData((prev) =>
          prev
            ? {
                ...prev,
                assignedJobs: prev.assignedJobs.map(patchItem),
              }
            : prev
        );
        window.dispatchEvent(new CustomEvent("servigo:payment-sync", { detail: p }));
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
    if (reconnectBanner.reconnecting) {
      return (
        <div className="sg-boot-overlay" role="status" aria-live="polite">
          <GearLoader size="lg" label={COPY.errors.reconnecting} />
          <p className="sg-reconnect-copy">{COPY.errors.wakingServer}</p>
          <div className="sg-reconnect-actions">
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              onClick={() => {
                setReconnectBanner({ reconnecting: true, exhausted: false, attempt: 0 });
                setVerifyingSession(true);
                setBootstrapRetryTick((n) => n + 1);
              }}
            >
              Retry now
            </button>
          </div>
        </div>
      );
    }
    return <AppBootLoader label="Loading..." />;
  }

  const renderActivePortal = () => {
    const rawHash = typeof window !== "undefined" ? window.location.hash : "";
    const payMatch = rawHash.match(/^#\/pay\/([^/?#]+)/);
    if (payMatch?.[1]) {
      return <PublicPayLinkView token={decodeURIComponent(payMatch[1])} />;
    }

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
        onUserUpdated={(updatedUser) => {
          if (!session) return;
          setSession(saveAuthSession(session.token, updatedUser));
        }}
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

      {reconnectBanner.reconnecting && (
        <div className="cust-offline-bar" role="status">
          <span>
            {reconnectBanner.exhausted
              ? "Server is still waking up. Your session is preserved."
              : COPY.errors.reconnecting}
          </span>
          <button
            type="button"
            className="ui-btn ui-btn-sm ui-btn-secondary"
            onClick={() => {
              setReconnectBanner({ reconnecting: true, exhausted: false, attempt: 0 });
              setBootstrapRetryTick((n) => n + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}

      <PortalErrorBoundary portalName="ServiGo" onReset={() => window.location.reload()}>
        <Suspense fallback={<AppBootLoader label="Loading..." />}>
          {renderActivePortal()}
        </Suspense>
      </PortalErrorBoundary>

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
        <GearLoader
          size="md"
          variant="overlay"
          label={apiActivity.activeLabel || "Please wait..."}
          immediate={false}
        />
      )}
    </SocketProvider>
  );
}
