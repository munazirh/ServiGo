import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { CustomerBookings, CustomerHome, CustomerTicketsPage } from "./components/CustomerViews";
import { Icon, PortalLoader, type IconName } from "./components/Icons";
import NotificationsSheet from "./components/NotificationsSheet";
import ProfilePage from "./components/ProfilePage";
import {
  AdminPortal,
  ReportsPage,
  SupportPortal,
  WorkspaceModules,
} from "./components/SupportAndAdminViews";
import {
  TechnicianEarningsPage,
  TechnicianJobsWorkspace,
  TechnicianPortal,
} from "./components/TechnicianViews";
import {
  fetchAdminAnalytics,
  fetchAdminBookings,
  fetchAdminProviders,
  fetchAdminServices,
  fetchAdminUsers,
  fetchAllTickets,
  fetchMyBookings,
  fetchMyNotifications,
  fetchMyTickets,
  fetchProducts,
  fetchServices,
  fetchTechnicianDashboard,
  registerUnauthorizedHandler,
} from "./services/api";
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
import { getInitials } from "./utils/catalog";
import {
  clearAuthSession,
  getLoginSeen,
  getStoredSession,
  markLoginSeen,
} from "./utils/session";

const LoginPanel = lazy(() => import("./components/LoginPanel"));
const BookingSheet = lazy(() => import("./components/BookingSheet"));

const roleMeta: Record<Role, { label: string; subtitle: string }> = {
  customer: { label: "Customer", subtitle: "What needs fixing today?" },
  technician: { label: "Technician", subtitle: "Your day is looking productive" },
  support: { label: "Support", subtitle: "Keep every customer delighted" },
  admin: { label: "Admin", subtitle: "Here is your business pulse" },
};

function Header({
  role,
  userName,
  unreadCount,
  onNotifications,
  onProfile,
}: {
  role: Role;
  userName?: string;
  unreadCount: number;
  onNotifications: () => void;
  onProfile: () => void;
}) {
  const firstName = userName?.split(" ")[0] || "";
  const title =
    role === "customer"
      ? firstName
        ? `Hello, ${firstName}`
        : "Welcome to ServiGo"
      : role === "technician"
      ? firstName
        ? `Hello, ${firstName}`
        : "Technician Hub"
      : role === "support"
      ? "Support desk"
      : "Control center";

  return (
    <header className="topbar">
      <div>
        <div className="location-chip">
          <Icon name="location" size={15} />
          <span>Godda, Jharkhand</span>
        </div>
        <h1>{title}</h1>
        <p>{roleMeta[role].subtitle}</p>
      </div>
      <div className="header-actions">
        <button
          type="button"
          className="icon-button notification"
          aria-label="Notifications"
          onClick={onNotifications}
        >
          <Icon name="bell" size={21} />
          {unreadCount > 0 && <span />}
        </button>
        <button
          type="button"
          className="avatar"
          onClick={onProfile}
          aria-label="Open account"
        >
          {userName ? getInitials(userName) : "SG"}
        </button>
      </div>
    </header>
  );
}

function BottomNav({
  role,
  tab,
  badgeCount,
  onTab,
  onSupportClick,
}: {
  role: Role;
  tab: string;
  badgeCount?: number;
  onTab: (tab: string) => void;
  onSupportClick: () => void;
}) {
  const items: [IconName, string][] =
    role === "customer"
      ? [
          ["home", "Home"],
          ["calendar", "Bookings"],
          ["headset", "Support"],
          ["user", "Account"],
        ]
      : role === "technician"
      ? [
          ["home", "Overview"],
          ["tools", "Jobs"],
          ["wallet", "Earnings"],
          ["user", "Profile"],
        ]
      : role === "support"
      ? [
          ["home", "Overview"],
          ["headset", "Inbox"],
          ["ticket", "Tools"],
          ["user", "Profile"],
        ]
      : [
          ["home", "Overview"],
          ["grid", "Manage"],
          ["ticket", "Reports"],
          ["user", "Account"],
        ];

  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      <div className="desktop-nav-logo">
        <span>S</span>
        <div>
          <b>ServiGo</b>
          <small>Repair. Track. Relax.</small>
        </div>
      </div>
      {items.map(([icon, label], index) => (
        <button
          type="button"
          className={
            tab === label || (index === 0 && tab === "Home") ? "active" : ""
          }
          onClick={() => onTab(label)}
          key={label}
        >
          <Icon name={icon} />
          <span>{label}</span>
          {index === 1 && Boolean(badgeCount) && <i>{badgeCount}</i>}
        </button>
      ))}
      <div className="desktop-help">
        <span>
          <Icon name="headset" />
        </span>
        <b>Need assistance?</b>
        <small>Our operations team is available.</small>
        <button type="button" onClick={onSupportClick}>
          Get support
        </button>
      </div>
    </nav>
  );
}

export default function App() {
  const [session, setSession] = useState<SessionState | null>(() =>
    getStoredSession()
  );
  const [tab, setTab] = useState("Home");
  const [manageModule, setManageModule] = useState<string | undefined>(
    undefined
  );
  const [bookingModal, setBookingModal] = useState<{
    open: boolean;
    idOrCat?: string;
  }>({ open: false });
  const [loginOpen, setLoginOpen] = useState(
    () => !getStoredSession() && !getLoginSeen()
  );
  const [notifOpen, setNotifOpen] = useState(false);

  const [toast, setToast] = useState<{
    message: string;
    isError: boolean;
  } | null>(null);

  // Public & Customer state
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [ticketApiBlocked, setTicketApiBlocked] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // Technician state
  const [techData, setTechData] = useState<TechnicianDashboardData | null>(
    null
  );
  const [techLoading, setTechLoading] = useState(false);
  const [techError, setTechError] = useState("");

  // Admin & Support state
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [staffBookings, setStaffBookings] = useState<BookingItem[]>([]);
  const [staffServices, setStaffServices] = useState<ServiceItem[]>([]);
  const [staffProviders, setStaffProviders] = useState<AuthUser[]>([]);
  const [staffUsers, setStaffUsers] = useState<AuthUser[]>([]);
  const [adminTickets, setAdminTickets] = useState<TicketItem[]>([]);

  const role: Role = session?.role || "customer";

  const notify = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const logout = useCallback(() => {
    clearAuthSession();
    setSession(null);
    setBookings([]);
    setTickets([]);
    setNotifications([]);
    setTechData(null);
    setAnalytics(null);
    setStaffBookings([]);
    setLoginOpen(true);
    setTab("Home");
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setSession(null);
      setLoginOpen(true);
      notify("Session expired. Please sign in again.", true);
    });
  }, [notify]);

  const loadPublicCatalog = useCallback(async () => {
    try {
      setLoadingServices(true);
      const [srvList, prodList] = await Promise.all([
        fetchServices("all"),
        fetchProducts().catch(() => []),
      ]);
      setServices(Array.isArray(srvList) ? srvList : []);
      setProducts(Array.isArray(prodList) ? prodList : []);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "Could not load services",
        true
      );
    } finally {
      setLoadingServices(false);
    }
  }, [notify]);

  const loadRoleData = useCallback(async () => {
    if (!session) return;

    // Note: in backend/index.js, technicianRoutes mounts `router.use(auth, technician)` on `/api`
    // before notificationRoutes and ticketRoutes, so non-technicians receive 403 on those endpoints.
    if (session.role === "technician") {
      fetchMyNotifications()
        .then((list) => setNotifications(Array.isArray(list) ? list : []))
        .catch(() => setNotifications([]));
    } else {
      setNotifications([]);
    }

    if (session.role === "customer") {
      try {
        setLoadingBookings(true);
        setLoadingTickets(true);
        const myBk = await fetchMyBookings().catch(() => []);
        setBookings(Array.isArray(myBk) ? myBk : []);
        try {
          const myTk = await fetchMyTickets();
          setTickets(Array.isArray(myTk) ? myTk : []);
          setTicketApiBlocked(false);
        } catch (tkErr) {
          const msg = tkErr instanceof Error ? tkErr.message : "";
          if (msg.toLowerCase().includes("technician only")) {
            setTicketApiBlocked(true);
          }
          setTickets([]);
        }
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
            : "Unable to load technician dashboard"
        );
      } finally {
        setTechLoading(false);
      }
      return;
    }

    if (session.role === "support" || session.role === "admin") {
      const promises: Promise<unknown>[] = [
        fetchAdminBookings().then((d) => setStaffBookings(d || [])),
        fetchAdminServices().then((d) => setStaffServices(d || [])),
        fetchAdminProviders().then((d) => setStaffProviders(d || [])),
        fetchAdminUsers("all").then((d) => setStaffUsers(d || [])),
        fetchProducts()
          .then((d) => setProducts(d || []))
          .catch(() => {}),
      ];

      if (session.role === "admin") {
        promises.push(
          fetchAdminAnalytics()
            .then((d) => setAnalytics(d))
            .catch(() => {}),
          fetchAllTickets()
            .then((d) => setAdminTickets(d.tickets || []))
            .catch(() => setAdminTickets([]))
        );
      }

      await Promise.allSettled(promises);
    }
  }, [session]);

  useEffect(() => {
    loadPublicCatalog();
  }, [loadPublicCatalog]);

  useEffect(() => {
    loadRoleData();
  }, [loadRoleData]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [role, tab]);

  const authenticate = (nextSession: SessionState) => {
    setSession(nextSession);
    setLoginOpen(false);
    setTab("Home");
  };

  const closeLogin = () => {
    markLoginSeen();
    setLoginOpen(false);
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const pendingStaffBookings = staffBookings.filter(
    (b) => b.status === "pending"
  ).length;

  const openModule = (modName: string) => {
    setManageModule(modName);
    setTab(role === "support" ? "Tools" : "Manage");
  };

  const renderContent = () => {
    if (role === "customer") {
      if (tab === "Bookings") {
        if (!session) {
          return (
            <section className="page-section">
              <div className="empty-mini">
                <p>Sign in to view and track your service bookings.</p>
                <button
                  type="button"
                  className="primary-pill-btn"
                  onClick={() => setLoginOpen(true)}
                >
                  Sign in
                </button>
              </div>
            </section>
          );
        }
        return (
          <CustomerBookings
            bookings={bookings}
            loading={loadingBookings}
            onRefresh={loadRoleData}
            onBookAgain={(cat) => setBookingModal({ open: true, idOrCat: cat })}
            onNeedHelp={() => setTab("Support")}
            onNotify={notify}
          />
        );
      }

      if (tab === "Support") {
        if (!session) {
          return (
            <section className="page-section">
              <div className="empty-mini">
                <p>Sign in to raise a support ticket or call +91 79705 03756.</p>
                <button
                  type="button"
                  className="primary-pill-btn"
                  onClick={() => setLoginOpen(true)}
                >
                  Sign in
                </button>
              </div>
            </section>
          );
        }
        return (
          <CustomerTicketsPage
            tickets={tickets}
            loading={loadingTickets}
            ticketApiBlocked={ticketApiBlocked}
            onRefresh={loadRoleData}
            onNotify={notify}
          />
        );
      }

      if (tab === "Account") {
        if (!session) {
          return (
            <section className="page-section">
              <div className="empty-mini">
                <p>Sign in to access your profile, saved addresses and bookings.</p>
                <button
                  type="button"
                  className="primary-pill-btn"
                  onClick={() => setLoginOpen(true)}
                >
                  Sign in securely
                </button>
              </div>
            </section>
          );
        }
        return (
          <ProfilePage
            role={role}
            user={session.user}
            onOpenNotifications={() => setNotifOpen(true)}
            onOpenSupport={() => setTab("Support")}
            onLogout={logout}
            onNotify={notify}
          />
        );
      }

      return (
        <CustomerHome
          services={services}
          products={products}
          bookings={bookings}
          loadingServices={loadingServices}
          onBook={(idOrCat) =>
            session
              ? setBookingModal({ open: true, idOrCat })
              : setLoginOpen(true)
          }
          onTrack={() =>
            session ? setTab("Bookings") : setLoginOpen(true)
          }
          onSupport={() =>
            session ? setTab("Support") : setLoginOpen(true)
          }
          onRefreshServices={loadPublicCatalog}
          onNotify={notify}
        />
      );
    }

    if (role === "technician") {
      if (tab === "Jobs") {
        return (
          <TechnicianJobsWorkspace
            data={techData}
            onRefresh={loadRoleData}
            onNotify={notify}
          />
        );
      }
      if (tab === "Earnings") {
        return <TechnicianEarningsPage data={techData} />;
      }
      if (tab === "Profile") {
        return (
          <ProfilePage
            role={role}
            user={session?.user || null}
            techData={techData}
            onRefreshTech={loadRoleData}
            onOpenNotifications={() => setNotifOpen(true)}
            onOpenSupport={() => setNotifOpen(true)}
            onLogout={logout}
            onNotify={notify}
          />
        );
      }
      return (
        <TechnicianPortal
          data={techData}
          loading={techLoading}
          error={techError}
          onRefresh={loadRoleData}
          onNotify={notify}
        />
      );
    }

    if (role === "support") {
      if (tab === "Inbox" || tab === "Home" || tab === "Overview") {
        return (
          <SupportPortal
            bookings={staffBookings}
            providers={staffProviders}
            onNavigateModule={openModule}
            onAssignBooking={loadRoleData}
            onNotify={notify}
          />
        );
      }
      if (tab === "Profile") {
        return (
          <ProfilePage
            role={role}
            user={session?.user || null}
            onOpenNotifications={() => setNotifOpen(true)}
            onOpenSupport={() => openModule("Caller booking")}
            onLogout={logout}
            onNotify={notify}
          />
        );
      }
      return (
        <WorkspaceModules
          role={role}
          initialModule={manageModule}
          bookings={staffBookings}
          services={staffServices}
          providers={staffProviders}
          users={staffUsers}
          products={products}
          tickets={adminTickets}
          onRefreshAll={loadRoleData}
          onNotify={notify}
        />
      );
    }

    // Admin
    if (tab === "Manage") {
      return (
        <WorkspaceModules
          role={role}
          initialModule={manageModule}
          bookings={staffBookings}
          services={staffServices}
          providers={staffProviders}
          users={staffUsers}
          products={products}
          tickets={adminTickets}
          onRefreshAll={async () => {
            await Promise.all([loadRoleData(), loadPublicCatalog()]);
          }}
          onNotify={notify}
        />
      );
    }
    if (tab === "Reports") {
      return (
        <ReportsPage
          analytics={analytics}
          bookings={staffBookings}
          onNotify={notify}
        />
      );
    }
    if (tab === "Account") {
      return (
        <ProfilePage
          role={role}
          user={session?.user || null}
          onOpenNotifications={() => setNotifOpen(true)}
          onOpenSupport={() => openModule("Support tickets")}
          onLogout={logout}
          onNotify={notify}
        />
      );
    }
    return (
      <AdminPortal
        analytics={analytics}
        bookings={staffBookings}
        tickets={adminTickets}
        onNavigateModule={openModule}
      />
    );
  };

  return (
    <div className={`app-shell role-${role}`}>
      <main className="phone-canvas">
        <Header
          role={role}
          userName={session?.user?.name}
          unreadCount={unreadCount}
          onNotifications={() =>
            session ? setNotifOpen(true) : setLoginOpen(true)
          }
          onProfile={() =>
            session
              ? setTab(
                  role === "customer" || role === "admin"
                    ? "Account"
                    : "Profile"
                )
              : setLoginOpen(true)
          }
        />
        <div className="content portal-content" key={`${role}-${tab}`}>
          {renderContent()}
        </div>
        <BottomNav
          role={role}
          tab={tab}
          badgeCount={role === "support" ? pendingStaffBookings : undefined}
          onTab={(newTab) => setTab(newTab)}
          onSupportClick={() => {
            if (!session) {
              setLoginOpen(true);
            } else if (role === "customer") {
              setTab("Support");
            } else if (role === "admin") {
              openModule("Support tickets");
            } else if (role === "support") {
              setTab("Inbox");
            } else {
              setNotifOpen(true);
            }
          }}
        />
      </main>

      {toast && (
        <div
          className={`servigo-toast ${toast.isError ? "error" : ""}`}
          role="status"
          aria-live="polite"
        >
          <span>{toast.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            ×
          </button>
        </div>
      )}

      {bookingModal.open && (
        <Suspense fallback={<PortalLoader label="Loading booking form" />}>
          <BookingSheet
            open={bookingModal.open}
            services={services}
            initialCategoryOrServiceId={bookingModal.idOrCat}
            user={session?.user}
            onClose={() => setBookingModal({ open: false })}
            onBooked={() => {
              loadRoleData();
            }}
            onServicesUpdated={loadPublicCatalog}
            onNotify={notify}
          />
        </Suspense>
      )}

      {notifOpen && (
        <NotificationsSheet
          open={notifOpen}
          notifications={notifications}
          onClose={() => setNotifOpen(false)}
          onUpdated={setNotifications}
          onNotify={notify}
        />
      )}

      {loginOpen && (
        <Suspense fallback={<PortalLoader label="Opening secure sign in" />}>
          <LoginPanel
            open={loginOpen}
            onAuthenticated={authenticate}
            onClose={closeLogin}
            onNotify={notify}
          />
        </Suspense>
      )}
    </div>
  );
}
