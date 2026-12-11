import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { CustomerBookings, CustomerHome, CustomerTicketsPage } from "./components/CustomerViews";
import { Icon, PortalLoader, ScreenLoaderOverlay, type IconName } from "./components/Icons";
import NotificationsSheet from "./components/NotificationsSheet";
import ProfilePage from "./components/ProfilePage";
import {
  SupportPortal,
  WorkspaceModules,
} from "./components/SupportAndAdminViews";

const AdminWorkspace = lazy(() =>
  import("./admin/AdminWorkspace").then((m) => ({ default: m.AdminWorkspace }))
);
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
  subscribeApiActivity,
  type ApiActivitySnapshot,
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
import { CATEGORY_PRESETS, getInitials } from "./utils/catalog";
import {
  clearAuthSession,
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

function getRoleNavItems(role: Role): [IconName, string][] {
  if (role === "customer") {
    return [
      ["home", "Home"],
      ["calendar", "Bookings"],
      ["headset", "Support"],
      ["user", "Account"],
    ];
  }
  if (role === "technician") {
    return [
      ["home", "Overview"],
      ["tools", "Jobs"],
      ["wallet", "Earnings"],
      ["user", "Profile"],
    ];
  }
  if (role === "support") {
    return [
      ["home", "Overview"],
      ["headset", "Inbox"],
      ["ticket", "Tools"],
      ["user", "Profile"],
    ];
  }
  return [
    ["home", "Overview"],
    ["grid", "Manage"],
    ["ticket", "Reports"],
    ["user", "Account"],
  ];
}

function Header({
  role,
  tab,
  manageModule,
  userName,
  unreadCount,
  drawerOpen,
  onOpenDrawer,
  onNotifications,
  onProfile,
}: {
  role: Role;
  tab: string;
  manageModule?: string;
  userName?: string;
  unreadCount: number;
  drawerOpen: boolean;
  onOpenDrawer: () => void;
  onNotifications: () => void;
  onProfile: () => void;
}) {
  const firstName = userName?.split(" ")[0] || "";
  const adminHeader =
    tab === "Manage"
      ? {
          title: manageModule ? `Manage · ${manageModule}` : "Manage workspace",
          subtitle: "Dispatch bookings, pricing, verified team & customer directory",
        }
      : tab === "Reports"
      ? {
          title: "Reports & analytics",
          subtitle: "Revenue performance, booking flow & exportable metrics",
        }
      : tab === "Account"
      ? {
          title: "Admin account",
          subtitle: "Profile details, alerts & desk contacts",
        }
      : {
          title: "Control center",
          subtitle: "Business pulse & daily operations",
        };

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
      : adminHeader.title;

  const subtitle = role === "admin" ? adminHeader.subtitle : roleMeta[role].subtitle;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          id="drawer-open"
          className="icon-button mobile-menu-btn"
          aria-label="Open navigation menu"
          aria-expanded={drawerOpen}
          aria-controls="servigo-mobile-drawer"
          onClick={onOpenDrawer}
        >
          <Icon name="menu" size={20} />
        </button>
        <div>
          <div className="location-chip">
            <Icon name="location" size={15} />
            <span>Godda, Jharkhand</span>
          </div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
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
          className={`avatar ${userName ? "" : "avatar-guest"}`}
          onClick={onProfile}
          aria-label={userName ? "Open account" : "Sign in"}
          title={userName ? userName : "Sign in"}
        >
          {userName ? getInitials(userName) : <Icon name="user" size={19} />}
        </button>
      </div>
    </header>
  );
}

function MobileNavDrawer({
  open,
  role,
  tab,
  session,
  unreadCount,
  onClose,
  onTab,
  onSelectCategory,
  onOpenBrands,
  onOpenNotifications,
  onOpenLogin,
  onLogout,
}: {
  open: boolean;
  role: Role;
  tab: string;
  session: SessionState | null;
  unreadCount: number;
  onClose: () => void;
  onTab: (tab: string) => void;
  onSelectCategory: (catId: string) => void;
  onOpenBrands: () => void;
  onOpenNotifications: () => void;
  onOpenLogin: () => void;
  onLogout: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const touchStartX = useRef<number | null>(null);

  const handleDismiss = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    onClose();
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const navItems = getRoleNavItems(role);

  return (
    <dialog
      ref={dialogRef}
      id="servigo-mobile-drawer"
      className="Drawer"
      aria-label="ServiGo navigation menu"
      onCancel={(e) => {
        e.preventDefault();
        handleDismiss();
      }}
      onClick={(e) => {
        if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
          handleDismiss();
        }
      }}
    >
      <nav
        ref={sheetRef}
        className="Drawer-sheet"
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null) return;
          const deltaX = (e.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
          touchStartX.current = null;
          if (deltaX < -64) {
            handleDismiss();
          }
        }}
      >
        <div className="drawer-top">
          <div className="drawer-brand">
            <span>S</span>
            <div>
              <b>ServiGo</b>
              <small>Repair. Track. Relax.</small>
            </div>
          </div>
          <button
            type="button"
            id="drawer-close"
            className="drawer-close-btn"
            aria-label="Close navigation menu"
            autoFocus
            onClick={handleDismiss}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="drawer-account-card">
          {session ? (
            <>
              <div className="drawer-avatar">{getInitials(session.user.name)}</div>
              <div>
                <b>{session.user.name}</b>
                <small>
                  {role.toUpperCase()} · {session.user.email}
                </small>
              </div>
            </>
          ) : (
            <>
              <div className="drawer-avatar guest">
                <Icon name="user" size={18} />
              </div>
              <div>
                <b>Guest User</b>
                <small>Sign in for live booking & tracking</small>
              </div>
              <button
                type="button"
                className="drawer-signin-btn"
                onClick={() => {
                  handleDismiss();
                  onOpenLogin();
                }}
              >
                Sign in
              </button>
            </>
          )}
        </div>

        <div className="drawer-section">
          <span className="drawer-label">WORKSPACE MENU</span>
          {navItems.map(([icon, label], index) => {
            const isActive = tab === label || (index === 0 && tab === "Home");
            return (
              <button
                type="button"
                key={label}
                className={`drawer-nav-item ${isActive ? "active" : ""}`}
                onClick={() => {
                  onTab(label);
                  handleDismiss();
                }}
              >
                <Icon name={icon} size={18} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {role === "customer" && (
          <div className="drawer-section">
            <span className="drawer-label">APPLIANCE SERVICES</span>
            <div className="drawer-cat-chips">
              {CATEGORY_PRESETS.map((cat) => (
                <button
                  type="button"
                  key={cat.id}
                  onClick={() => {
                    onSelectCategory(cat.id);
                    handleDismiss();
                  }}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="drawer-section">
          <span className="drawer-label">EXPLORE & HELP</span>
          {role === "customer" && (
            <button
              type="button"
              className="drawer-nav-item"
              onClick={() => {
                handleDismiss();
                onOpenBrands();
              }}
            >
              <Icon name="grid" size={18} />
              <span>All Supported Brands</span>
            </button>
          )}
          <button
            type="button"
            className="drawer-nav-item"
            onClick={() => {
              handleDismiss();
              onOpenNotifications();
            }}
          >
            <Icon name="bell" size={18} />
            <span>Notifications{unreadCount > 0 ? ` (${unreadCount})` : ""}</span>
          </button>
          <a href="tel:+917970503756" className="drawer-nav-item">
            <Icon name="phone" size={18} />
            <span>Helpline · +91 79705 03756</span>
          </a>
          {session && (
            <button
              type="button"
              className="drawer-nav-item danger"
              onClick={() => {
                handleDismiss();
                onLogout();
              }}
            >
              <Icon name="close" size={18} />
              <span>Sign out</span>
            </button>
          )}
        </div>
      </nav>
    </dialog>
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
  const items = getRoleNavItems(role);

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
          <Icon name={role === "admin" ? "ticket" : "headset"} />
        </span>
        <b>{role === "admin" ? "Operations queue" : "Need assistance?"}</b>
        <small>
          {role === "admin"
            ? "Jump straight to customer support tickets."
            : "Our operations team is available."}
        </small>
        <button type="button" onClick={onSupportClick}>
          {role === "admin" ? "Open tickets" : "Get support"}
        </button>
      </div>
    </nav>
  );
}

function getInitialTabForRole(role: Role): string {
  if (typeof window === "undefined") return "Home";
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  if (role === "customer") {
    if (path === "/bookings") return "Bookings";
    if (path === "/support") return "Support";
    if (path === "/account") return "Account";
    return "Home";
  }
  if (role === "technician") {
    if (path === "/jobs") return "Jobs";
    if (path === "/earnings") return "Earnings";
    if (path === "/profile") return "Profile";
    return "Overview";
  }
  if (role === "support") {
    if (path === "/inbox") return "Inbox";
    if (path === "/tools") return "Tools";
    if (path === "/profile") return "Profile";
    return "Overview";
  }
  if (path === "/manage") return "Manage";
  if (path === "/reports") return "Reports";
  if (path === "/account") return "Account";
  return "Overview";
}

function getPathForTab(role: Role, tab: string): string {
  if (tab === "Home" || tab === "Overview") return "/";
  const slug = tab.toLowerCase().replace(/\s+/g, "-");
  if (role === "customer" && ["bookings", "support", "account"].includes(slug)) {
    return `/${slug}`;
  }
  if (role === "technician" && ["jobs", "earnings", "profile"].includes(slug)) {
    return `/${slug}`;
  }
  if (role === "support" && ["inbox", "tools", "profile"].includes(slug)) {
    return `/${slug}`;
  }
  if (role === "admin" && ["manage", "reports", "account"].includes(slug)) {
    return `/${slug}`;
  }
  return "/";
}

export default function App() {
  const [session, setSession] = useState<SessionState | null>(() =>
    getStoredSession()
  );
  const [tab, setTab] = useState(() =>
    getInitialTabForRole(getStoredSession()?.role || "customer")
  );
  const [manageModule, setManageModule] = useState<string | undefined>(
    undefined
  );
  const [bookingModal, setBookingModal] = useState<{
    open: boolean;
    idOrCat?: string;
  }>({ open: false });
  const [loginOpen, setLoginOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [brandsOpen, setBrandsOpen] = useState(false);
  const [slowLoad, setSlowLoad] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [apiActivity, setApiActivity] = useState<ApiActivitySnapshot>({
    activeRequests: 0,
    activeMutations: 0,
    activeLabel: "",
  });

  useEffect(() => {
    return subscribeApiActivity(setApiActivity);
  }, []);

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
    const slowTimer = window.setTimeout(() => setSlowLoad(true), 2500);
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
      window.clearTimeout(slowTimer);
      setSlowLoad(false);
      setLoadingServices(false);
    }
  }, [notify]);

  const loadRoleData = useCallback(async () => {
    if (!session) return;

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
        setTicketApiBlocked(false);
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
      const promises: Promise<unknown>[] = [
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
        promises.push(
          fetchAdminAnalytics()
            .then((d) => setAnalytics(d))
            .catch(() => {})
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
    const nextPath = getPathForTab(role, tab);
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, "", nextPath);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [role, tab]);

  useEffect(() => {
    const onPopState = () => {
      setTab(getInitialTabForRole(role));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [role]);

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
          slowLoad={slowLoad}
          catalogError={catalogError}
          activeCategory={selectedCategory}
          onCategoryChange={setSelectedCategory}
          brandsOpen={brandsOpen}
          onBrandsOpenChange={setBrandsOpen}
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
            onOpenSupport={() => openModule("Phone Booking")}
            onLogout={logout}
            onNotify={notify}
          />
        );
      }
      return (
        <WorkspaceModules
          role={role}
          initialModule={manageModule}
          onModuleChange={setManageModule}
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

    return null;
  };

  const showBlockingLoader = apiActivity.activeMutations > 0;

  if (role === "admin") {
    return (
      <div className="app-shell role-admin">
        {apiActivity.activeRequests > 0 && (
          <div className="servigo-top-progress" role="progressbar" aria-label="Loading" />
        )}
        <Suspense fallback={<PortalLoader label="Loading admin workspace..." />}>
          <AdminWorkspace
            user={session?.user || null}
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
            onOpenNotifications={() => setNotifOpen(true)}
            onLogout={logout}
            onNotify={notify}
          />
        </Suspense>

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

        {notifOpen && (
          <NotificationsSheet
            open={notifOpen}
            notifications={notifications}
            onClose={() => setNotifOpen(false)}
            onUpdated={setNotifications}
            onNotify={notify}
          />
        )}

        <ScreenLoaderOverlay
          open={showBlockingLoader}
          label={apiActivity.activeLabel || "Please wait..."}
        />
      </div>
    );
  }

  return (
    <div className={`app-shell role-${role}`}>
      {apiActivity.activeRequests > 0 && (
        <div className="servigo-top-progress" role="progressbar" aria-label="Loading" />
      )}
      <main className="phone-canvas">
        <Header
          role={role}
          tab={tab}
          manageModule={manageModule}
          userName={session?.user?.name}
          unreadCount={unreadCount}
          drawerOpen={drawerOpen}
          onOpenDrawer={() => setDrawerOpen(true)}
          onNotifications={() =>
            session ? setNotifOpen(true) : setLoginOpen(true)
          }
          onProfile={() =>
            session
              ? setTab(role === "customer" ? "Account" : "Profile")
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
        <Suspense fallback={<PortalLoader label="Loading..." compact />}>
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
        <Suspense fallback={<PortalLoader label="Loading..." compact />}>
          <LoginPanel
            open={loginOpen}
            onAuthenticated={authenticate}
            onClose={closeLogin}
            onNotify={notify}
          />
        </Suspense>
      )}

      <MobileNavDrawer
        open={drawerOpen}
        role={role}
        tab={tab}
        session={session}
        unreadCount={unreadCount}
        onClose={() => setDrawerOpen(false)}
        onTab={(nextTab) => setTab(nextTab)}
        onSelectCategory={(catId) => {
          setTab("Home");
          setSelectedCategory(catId);
        }}
        onOpenBrands={() => {
          setTab("Home");
          setBrandsOpen(true);
        }}
        onOpenNotifications={() =>
          session ? setNotifOpen(true) : setLoginOpen(true)
        }
        onOpenLogin={() => setLoginOpen(true)}
        onLogout={logout}
      />
      <ScreenLoaderOverlay
        open={showBlockingLoader}
        label={apiActivity.activeLabel || "Please wait..."}
      />
    </div>
  );
}
