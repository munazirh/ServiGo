import { useEffect, useState } from "react";
import { BrandLogo } from "../../components/BrandLogo";
import { Icon, type IconName } from "../../components/Icons";
import { TopProgressBar } from "../../components/loading";
import type { AuthUser } from "../../types";
import { getInitials } from "../../utils/catalog";
import type {
  AdminNavParams,
  AdminRoute,
  DatePreset,
  DateRangeState,
} from "../types";
import { DATE_PRESET_LABELS } from "../utils/format";
import { SelectInput } from "./FormControls";
import { BUSINESS_CONFIG } from "../../config/business";
import { getStaffCapabilities, type StaffCapabilities } from "../../shared/config/capabilities";

interface NavItem {
  route: AdminRoute;
  label: string;
  icon: IconName;
  badge?: number;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

const ROUTE_BREADCRUMBS: Record<AdminRoute, [string, string]> = {
  dashboard: ["Overview", "Dashboard"],
  bookings: ["Operations", "Bookings"],
  payments: ["Operations", "Payments & Ledger"],
  "phone-booking": ["Operations", "Phone booking"],
  services: ["Catalog", "Services"],
  products: ["Catalog", "Products"],
  technicians: ["People", "Technicians"],
  customers: ["People", "Customers"],
  staff: ["People", "Staff"],
  tickets: ["Support", "Tickets"],
  reports: ["Insights", "Reports"],
  account: ["Settings", "Account"],
};

export function AdminPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="adm-page-header">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="adm-page-actions">{actions}</div>}
    </div>
  );
}

interface AdminShellProps {
  route: AdminRoute;
  onNavigate: (route: AdminRoute, params?: AdminNavParams) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  dateRange: DateRangeState;
  onDateRangeChange: (next: DateRangeState) => void;
  user: AuthUser | null;
  portalTitle?: string;
  rootCrumb?: string;
  capabilities?: StaffCapabilities;
  unreadNotifications: number;
  counts: {
    pendingBookings: number;
    pendingTechnicians: number;
    openTickets: number;
  };
  onOpenNotifications: () => void;
  onOpenCommandPalette: () => void;
  onLogout: () => void;
  isFetching?: boolean;
  isOffline?: boolean;
  backendUnavailable?: boolean;
  retrySeconds?: number;
  onRetryBackend?: () => void;
  onPrefetchRoute?: (route: AdminRoute) => void;
  mobileFab?: { label: string; onClick: () => void } | null;
  children: React.ReactNode;
}

export function AdminShell({
  route,
  onNavigate,
  collapsed,
  onToggleCollapsed,
  dateRange,
  onDateRangeChange,
  user,
  portalTitle = "Admin Workspace",
  rootCrumb = "Admin",
  capabilities = getStaffCapabilities("admin"),
  unreadNotifications,
  counts,
  onOpenNotifications,
  onOpenCommandPalette,
  onLogout,
  isFetching = false,
  isOffline = false,
  backendUnavailable = false,
  retrySeconds = 0,
  onRetryBackend,
  onPrefetchRoute,
  mobileFab = null,
  children,
}: AdminShellProps) {
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 767px)").matches
      : false
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const navGroups: NavGroup[] = [
    ...(capabilities.canViewDashboard
      ? [
          {
            heading: "OVERVIEW",
            items: [{ route: "dashboard" as AdminRoute, label: "Dashboard", icon: "home" as IconName }],
          },
        ]
      : []),
    {
      heading: "OPERATIONS",
      items: [
        {
          route: "bookings",
          label: "Bookings",
          icon: "calendar",
          badge: counts.pendingBookings || undefined,
        },
        ...(capabilities.canViewPayments
          ? [{ route: "payments" as AdminRoute, label: "Payments", icon: "wallet" as IconName }]
          : []),
        { route: "phone-booking", label: "Phone booking", icon: "phone" },
      ],
    },
    ...(capabilities.canViewCatalog
      ? [
          {
            heading: "CATALOG",
            items: [
              { route: "services" as AdminRoute, label: "Services", icon: "grid" as IconName },
              { route: "products" as AdminRoute, label: "Products", icon: "wallet" as IconName },
            ],
          },
        ]
      : []),
    {
      heading: "PEOPLE",
      items: [
        {
          route: "technicians",
          label: "Technicians",
          icon: "tools",
          badge: capabilities.canManageTechnicians ? counts.pendingTechnicians || undefined : undefined,
        },
        { route: "customers", label: "Customers", icon: "user" },
        ...(capabilities.canManageStaff
          ? [{ route: "staff" as AdminRoute, label: "Staff", icon: "shield" as IconName }]
          : []),
      ],
    },
    {
      heading: "SUPPORT",
      items: [
        {
          route: "tickets",
          label: "Tickets",
          icon: "ticket",
          badge: counts.openTickets || undefined,
        },
      ],
    },
    ...(capabilities.canViewReports
      ? [
          {
            heading: "INSIGHTS",
            items: [{ route: "reports" as AdminRoute, label: "Reports", icon: "arrow" as IconName }],
          },
        ]
      : []),
  ];

  // Global Cmd/Ctrl + K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenCommandPalette();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpenCommandPalette]);

  // Close mobile-only drawers/sheets cleanly when window resizes across 1024px breakpoint
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onBreak = () => {
      if (mq.matches) {
        setMobileMenuOpen(false);
        setMoreSheetOpen(false);
      }
      setNewMenuOpen(false);
      setAvatarMenuOpen(false);
    };
    mq.addEventListener("change", onBreak);
    return () => mq.removeEventListener("change", onBreak);
  }, []);

  // Re-measure charts smoothly after sidebar collapse toggle finishes CSS transition
  useEffect(() => {
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new Event("resize"));
    }, 210);
    return () => window.clearTimeout(timer);
  }, [collapsed]);

  // Close menus on outside click / Escape
  useEffect(() => {
    if (!newMenuOpen && !avatarMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest(".adm-popover-anchor")) {
        setNewMenuOpen(false);
        setAvatarMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [newMenuOpen, avatarMenuOpen]);

  const [crumbGroup, crumbLabel] = ROUTE_BREADCRUMBS[route];

  const handleSelectNav = (nextRoute: AdminRoute, params?: AdminNavParams) => {
    onNavigate(nextRoute, params);
    setMobileMenuOpen(false);
    setMoreSheetOpen(false);
    setNewMenuOpen(false);
    setAvatarMenuOpen(false);
  };

  const homeRoute: AdminRoute = capabilities.canViewDashboard ? "dashboard" : "bookings";

  return (
    <div className={`adm-shell ${collapsed ? "is-collapsed" : ""}`}>
      {/* Desktop Sidebar (248px / 72px collapsible rail) */}
      <aside className="adm-sidebar" aria-label={`${portalTitle} navigation`}>
        <div className="adm-sidebar-brand">
          <button
            type="button"
            className="adm-brand-btn"
            onClick={() => handleSelectNav(homeRoute)}
            aria-label={`ServiGo ${portalTitle}`}
          >
            <span className="adm-brand-mark">
              <BrandLogo variant="symbol" tone="dark" size="md" decorative />
            </span>
            {!collapsed && (
              <span className="adm-brand-text">
                <b>ServiGo</b>
                <small>{portalTitle}</small>
              </span>
            )}
          </button>
          <button
            type="button"
            className="adm-collapse-btn"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <Icon name={collapsed ? "chevron" : "back"} size={16} />
          </button>
        </div>

        <nav className="adm-nav-scroll" aria-label="Admin sections">
          {navGroups.map((grp) => (
            <div className="adm-nav-group" key={grp.heading}>
              {!collapsed && <span className="adm-nav-heading">{grp.heading}</span>}
              {grp.items.map((item) => {
                const active = route === item.route;
                return (
                  <button
                    type="button"
                    key={item.route}
                    className={`adm-nav-item ${active ? "is-active" : ""}`}
                    onClick={() => handleSelectNav(item.route)}
                    onMouseEnter={() => onPrefetchRoute?.(item.route)}
                    onFocus={() => onPrefetchRoute?.(item.route)}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? "page" : undefined}
                  >
                    <span className="adm-nav-icon">
                      <Icon name={item.icon} size={18} />
                    </span>
                    {!collapsed && <span className="adm-nav-label">{item.label}</span>}
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="adm-nav-badge tnum">{item.badge}</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="adm-sidebar-foot">
          <button
            type="button"
            className={`adm-nav-item ${route === "account" ? "is-active" : ""}`}
            onClick={() => handleSelectNav("account")}
            title={collapsed ? "Account & settings" : undefined}
          >
            <span className="adm-nav-icon">
              <Icon name="user" size={18} />
            </span>
            {!collapsed && <span className="adm-nav-label">Account &amp; settings</span>}
          </button>

          <div className="adm-user-mini">
            <span className="adm-user-avatar">{getInitials(user?.name || "Admin")}</span>
            {!collapsed && (
              <div className="adm-user-meta">
                <b>{user?.name || rootCrumb}</b>
                <small>{capabilities.canManageStaff ? "Administrator" : "Support Agent"}</small>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="adm-main-col">
        <TopProgressBar active={isFetching} label="Updating..." />

        {isOffline && (
          <div className="adm-status-banner is-offline" role="status">
            <span className="adm-status-banner-copy">
              <Icon name="shield" size={16} />
              <span>You are offline — showing last synced data. Changes will pause until reconnected.</span>
            </span>
          </div>
        )}

        {!isOffline && backendUnavailable && (
          <div className="adm-status-banner" role="alert">
            <span className="adm-status-banner-copy">
              <Icon name="clock" size={16} />
              <span>
                Service temporarily unavailable
                {retrySeconds > 0 ? ` — retrying in ${retrySeconds}s` : "..."}
              </span>
            </span>
            {onRetryBackend && (
              <button
                type="button"
                className="adm-mini-btn"
                onClick={onRetryBackend}
              >
                Retry now
              </button>
            )}
          </div>
        )}

        {/* 64px Topbar */}
        <header className="adm-topbar">
          <div className="adm-topbar-left">
            <button
              type="button"
              className="adm-icon-btn adm-mobile-only"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Icon name="menu" size={20} />
            </button>
            <nav className="adm-breadcrumb" aria-label="Breadcrumb">
              <span className="adm-crumb-root">{rootCrumb}</span>
              <span className="adm-crumb-sep" aria-hidden="true">/</span>
              <span className="adm-crumb-group">{crumbGroup}</span>
              <span className="adm-crumb-sep" aria-hidden="true">/</span>
              <strong className="adm-crumb-current">{crumbLabel}</strong>
            </nav>
            <span className="adm-location-pill">
              <Icon name="location" size={13} />
              <span>{BUSINESS_CONFIG.regionShort}</span>
            </span>
          </div>

          <div className="adm-topbar-center">
            <button
              type="button"
              className="adm-search-trigger"
              onClick={onOpenCommandPalette}
              aria-label="Open global search and quick commands"
            >
              <Icon name="search" size={16} />
              <span className="adm-search-placeholder">
                Search bookings, customers, services...
              </span>
              <kbd className="adm-kbd">Ctrl K</kbd>
            </button>
          </div>

          <div className="adm-topbar-right">
            {!isMobileViewport && (
              <>
                <div className="adm-date-controls">
                  <SelectInput
                    aria-label="Global date range"
                    value={dateRange.preset}
                    onChange={(e) =>
                      onDateRangeChange({
                        ...dateRange,
                        preset: e.target.value as DatePreset,
                      })
                    }
                  >
                    {(Object.keys(DATE_PRESET_LABELS) as DatePreset[]).map((key) => (
                      <option key={key} value={key}>
                        {DATE_PRESET_LABELS[key]}
                      </option>
                    ))}
                  </SelectInput>

                  <button
                    type="button"
                    className={`adm-compare-btn ${dateRange.compare ? "is-active" : ""}`}
                    aria-pressed={dateRange.compare}
                    aria-label="Compare to previous period"
                    title="Compare to previous period"
                    onClick={() =>
                      onDateRangeChange({ ...dateRange, compare: !dateRange.compare })
                    }
                  >
                    <Icon name="compare" size={16} />
                    <span className="adm-compare-label">Compare</span>
                  </button>
                </div>

                {dateRange.preset === "custom" && (
                  <div className="adm-custom-dates">
                    <input
                      type="date"
                      aria-label="From date"
                      value={dateRange.customFrom}
                      onChange={(e) =>
                        onDateRangeChange({ ...dateRange, customFrom: e.target.value })
                      }
                    />
                    <input
                      type="date"
                      aria-label="To date"
                      value={dateRange.customTo}
                      onChange={(e) =>
                        onDateRangeChange({ ...dateRange, customTo: e.target.value })
                      }
                    />
                  </div>
                )}
              </>
            )}

            <div className="adm-popover-anchor adm-new-desktop">
              <button
                type="button"
                className="adm-new-btn"
                aria-expanded={newMenuOpen}
                onClick={() => {
                  setNewMenuOpen((v) => !v);
                  setAvatarMenuOpen(false);
                }}
              >
                <Icon name="plus" size={15} />
                <span>New</span>
              </button>
              {newMenuOpen && (
                <div className="adm-popover-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelectNav("phone-booking")}
                  >
                    <Icon name="phone" size={15} /> New phone booking
                  </button>
                  {capabilities.canManageServices && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleSelectNav("services", { action: "new" })}
                    >
                      <Icon name="grid" size={15} /> Add service
                    </button>
                  )}
                  {capabilities.canManageProducts && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleSelectNav("products", { action: "new" })}
                    >
                      <Icon name="wallet" size={15} /> Add product
                    </button>
                  )}
                  {capabilities.canManageTechnicians && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => handleSelectNav("technicians", { action: "new" })}
                    >
                      <Icon name="shield" size={15} /> Verify technician
                    </button>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="adm-icon-btn adm-bell-btn"
              aria-label="Notifications"
              onClick={onOpenNotifications}
            >
              <Icon name="bell" size={19} />
              {unreadNotifications > 0 && (
                <span className="adm-bell-badge tnum">
                  {unreadNotifications > 9 ? "9+" : unreadNotifications}
                </span>
              )}
            </button>

            <div className="adm-popover-anchor">
              <button
                type="button"
                className="adm-avatar-btn"
                aria-label="Account menu"
                aria-expanded={avatarMenuOpen}
                onClick={() => {
                  setAvatarMenuOpen((v) => !v);
                  setNewMenuOpen(false);
                }}
              >
                {getInitials(user?.name || "Admin")}
              </button>
              {avatarMenuOpen && (
                <div className="adm-popover-menu adm-popover-right" role="menu">
                  <div className="adm-popover-head">
                    <b>{user?.name || "Admin"}</b>
                    <small>{user?.email || ""}</small>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleSelectNav("account")}
                  >
                    <Icon name="user" size={15} /> Account &amp; settings
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="is-danger"
                    onClick={() => {
                      setAvatarMenuOpen(false);
                      onLogout();
                    }}
                  >
                    <Icon name="close" size={15} /> Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="adm-content" id="admin-main-content">
          {isMobileViewport &&
            (capabilities.canViewDashboard || route === "bookings" || route === "reports") && (
            <div className="adm-mobile-date-bar" aria-label="Date range and comparison">
              <SelectInput
                aria-label="Mobile date range"
                value={dateRange.preset}
                onChange={(e) =>
                  onDateRangeChange({
                    ...dateRange,
                    preset: e.target.value as DatePreset,
                  })
                }
              >
                {(Object.keys(DATE_PRESET_LABELS) as DatePreset[]).map((key) => (
                  <option key={key} value={key}>
                    {DATE_PRESET_LABELS[key]}
                  </option>
                ))}
              </SelectInput>
              <button
                type="button"
                className={`adm-compare-btn ${dateRange.compare ? "is-active" : ""}`}
                aria-pressed={dateRange.compare}
                aria-label="Compare to previous period"
                onClick={() =>
                  onDateRangeChange({ ...dateRange, compare: !dateRange.compare })
                }
              >
                <Icon name="compare" size={16} />
                <span>Compare</span>
              </button>
              {dateRange.preset === "custom" && (
                <div className="adm-mobile-custom-dates">
                  <input
                    type="date"
                    aria-label="Mobile from date"
                    value={dateRange.customFrom}
                    onChange={(e) =>
                      onDateRangeChange({ ...dateRange, customFrom: e.target.value })
                    }
                  />
                  <input
                    type="date"
                    aria-label="Mobile to date"
                    value={dateRange.customTo}
                    onChange={(e) =>
                      onDateRangeChange({ ...dateRange, customTo: e.target.value })
                    }
                  />
                </div>
              )}
            </div>
            )}
          {children}
        </main>

        {mobileFab && (
          <button
            type="button"
            className="adm-mobile-fab"
            onClick={mobileFab.onClick}
            aria-label={mobileFab.label}
          >
            <Icon name="plus" size={18} />
            <span>{mobileFab.label}</span>
          </button>
        )}
      </div>

      {/* Mobile Fixed Bottom Nav */}
      <nav className="adm-mobile-bottom" aria-label={`${portalTitle} mobile navigation`}>
        {capabilities.canViewDashboard ? (
          <button
            type="button"
            className={route === "dashboard" ? "is-active" : ""}
            onClick={() => handleSelectNav("dashboard")}
          >
            <Icon name="home" size={19} />
            <span>Dashboard</span>
          </button>
        ) : (
          <button
            type="button"
            className={route === "tickets" ? "is-active" : ""}
            onClick={() => handleSelectNav("tickets")}
          >
            <Icon name="ticket" size={19} />
            <span>Tickets</span>
            {counts.openTickets > 0 && (
              <em className="adm-bottom-dot tnum">{counts.openTickets}</em>
            )}
          </button>
        )}
        <button
          type="button"
          className={route === "bookings" ? "is-active" : ""}
          onClick={() => handleSelectNav("bookings")}
        >
          <Icon name="calendar" size={19} />
          <span>Bookings</span>
          {counts.pendingBookings > 0 && (
            <em className="adm-bottom-dot tnum">{counts.pendingBookings}</em>
          )}
        </button>
        {capabilities.canViewReports ? (
          <button
            type="button"
            className={route === "reports" ? "is-active" : ""}
            onClick={() => handleSelectNav("reports")}
          >
            <Icon name="arrow" size={19} />
            <span>Reports</span>
          </button>
        ) : (
          <button
            type="button"
            className={route === "phone-booking" ? "is-active" : ""}
            onClick={() => handleSelectNav("phone-booking")}
          >
            <Icon name="phone" size={19} />
            <span>Caller</span>
          </button>
        )}
        <button
          type="button"
          className={moreSheetOpen ? "is-active" : ""}
          onClick={() => setMoreSheetOpen(true)}
        >
          <Icon name="grid" size={19} />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile Slide-Over Hamburger Drawer */}
      {mobileMenuOpen && (
        <div
          className="adm-drawer-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside
            className="adm-mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Admin navigation menu"
          >
            <div className="adm-drawer-head">
              <div className="adm-brand-row">
                <span className="adm-brand-mark">
              <BrandLogo variant="symbol" tone="dark" size="md" decorative />
            </span>
                <div>
                  <b>ServiGo</b>
                  <small>{portalTitle}</small>
                </div>
              </div>
              <button
                type="button"
                className="adm-icon-btn"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="adm-mobile-drawer-body">
              {navGroups.map((grp) => (
                <div className="adm-nav-group" key={grp.heading}>
                  <span className="adm-nav-heading">{grp.heading}</span>
                  {grp.items.map((item) => (
                    <button
                      type="button"
                      key={item.route}
                      className={`adm-nav-item ${route === item.route ? "is-active" : ""}`}
                      onClick={() => handleSelectNav(item.route)}
                    >
                      <span className="adm-nav-icon">
                        <Icon name={item.icon} size={18} />
                      </span>
                      <span className="adm-nav-label">{item.label}</span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="adm-nav-badge tnum">{item.badge}</span>
                      )}
                    </button>
                  ))}
                </div>
              ))}
              <button
                type="button"
                className={`adm-nav-item ${route === "account" ? "is-active" : ""}`}
                onClick={() => handleSelectNav("account")}
              >
                <span className="adm-nav-icon">
                  <Icon name="user" size={18} />
                </span>
                <span className="adm-nav-label">Account &amp; settings</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Mobile "More" Bottom Sheet */}
      {moreSheetOpen && (
        <div
          className="adm-sheet-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreSheetOpen(false);
          }}
        >
          <div
            className="adm-more-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="More admin sections"
          >
            <div className="adm-drawer-head">
              <h2>All {rootCrumb.toLowerCase()} sections</h2>
              <button
                type="button"
                className="adm-icon-btn"
                aria-label="Close sections menu"
                onClick={() => setMoreSheetOpen(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="adm-more-grid">
              {(
                [
                  ["phone-booking", "Phone booking", "phone", 0, true],
                  ["services", "Services", "grid", 0, capabilities.canViewCatalog],
                  ["products", "Products", "wallet", 0, capabilities.canViewCatalog],
                  ["technicians", "Technicians", "tools", capabilities.canManageTechnicians ? counts.pendingTechnicians : 0, true],
                  ["customers", "Customers", "user", 0, true],
                  ["staff", "Staff", "shield", 0, capabilities.canManageStaff],
                  ["tickets", "Tickets", "ticket", counts.openTickets, true],
                  ["account", "Account", "user", 0, true],
                ] as const
              )
                .filter(([, , , , allowed]) => allowed)
                .map(([r, label, icon, badge]) => (
                <button
                  type="button"
                  key={r}
                  className={`adm-more-tile ${route === r ? "is-active" : ""}`}
                  onClick={() => handleSelectNav(r)}
                >
                  <Icon name={icon} size={18} />
                  <span>{label}</span>
                  {badge > 0 && <em className="adm-nav-badge tnum">{badge}</em>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
