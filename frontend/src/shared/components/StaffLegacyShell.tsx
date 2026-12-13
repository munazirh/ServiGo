import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "../../components/Icons";
import NotificationsSheet from "../../components/NotificationsSheet";
import type { NotificationItem, Role, SessionState } from "../../types";
import { getInitials } from "../../utils/catalog";

interface StaffLegacyShellProps {
  role: "technician" | "support";
  session: SessionState | null;
  tab: string;
  onTabChange: (tab: string) => void;
  navItems: [IconName, string][];
  subtitle: string;
  badgeCount?: number;
  unreadNotifications: number;
  notifications: NotificationItem[];
  onNotificationsUpdated: (items: NotificationItem[]) => void;
  notifOpen: boolean;
  onNotifOpenChange: (open: boolean) => void;
  onOpenSupportAction: () => void;
  onLogout: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
  children: ReactNode;
}

export function StaffLegacyShell({
  role,
  session,
  tab,
  onTabChange,
  navItems,
  subtitle,
  badgeCount = 0,
  unreadNotifications,
  notifications,
  onNotificationsUpdated,
  notifOpen,
  onNotifOpenChange,
  onOpenSupportAction,
  onLogout,
  onNotify,
  children,
}: StaffLegacyShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const touchStartX = useRef<number | null>(null);

  const firstName = session?.user?.name?.split(" ")[0] || "";
  const title =
    role === "technician"
      ? firstName
        ? `Hello, ${firstName}`
        : "Technician Hub"
      : "Support desk";

  const handleDismiss = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    setDrawerOpen(false);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (drawerOpen && !dialog.open) dialog.showModal();
    else if (!drawerOpen && dialog.open) dialog.close();
  }, [drawerOpen]);

  return (
    <div className="app-shell">
      <div className="phone-canvas">
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            id="drawer-open"
            className="icon-button mobile-menu-btn"
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            aria-controls="servigo-mobile-drawer"
            onClick={() => setDrawerOpen(true)}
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
            onClick={() => onNotifOpenChange(true)}
          >
            <Icon name="bell" size={21} />
            {unreadNotifications > 0 && <span />}
          </button>
          <button
            type="button"
            className={`avatar ${session?.user?.name ? "" : "avatar-guest"}`}
            onClick={() => onTabChange("Profile")}
            aria-label="Open account"
            title={session?.user?.name || "Account"}
          >
            {session?.user?.name ? getInitials(session.user.name) : <Icon name="user" size={19} />}
          </button>
        </div>
      </header>

      <main className="content">{children}</main>
      </div>

      <nav className="bottom-nav" aria-label="Main navigation">
        <div className="desktop-nav-logo">
          <span>S</span>
          <div>
            <b>ServiGo</b>
            <small>Repair. Track. Relax.</small>
          </div>
        </div>
        {navItems.map(([icon, label], index) => (
          <button
            type="button"
            className={tab === label ? "active" : ""}
            onClick={() => onTabChange(label)}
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
          <button type="button" onClick={onOpenSupportAction}>
            Get support
          </button>
        </div>
      </nav>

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
            if (deltaX < -64) handleDismiss();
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
              onClick={handleDismiss}
            >
              <Icon name="close" size={18} />
            </button>
          </div>

          <div className="drawer-account-card">
            <div className="drawer-avatar">{getInitials(session?.user?.name)}</div>
            <div>
              <b>{session?.user?.name || "User"}</b>
              <small>
                {(role as Role).toUpperCase()} · {session?.user?.email}
              </small>
            </div>
          </div>

          <div className="drawer-section">
            <span className="drawer-label">WORKSPACE MENU</span>
            {navItems.map(([icon, label]) => (
              <button
                type="button"
                key={label}
                className={`drawer-nav-item ${tab === label ? "active" : ""}`}
                onClick={() => {
                  onTabChange(label);
                  handleDismiss();
                }}
              >
                <Icon name={icon} size={18} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="drawer-section">
            <span className="drawer-label">EXPLORE &amp; HELP</span>
            <button
              type="button"
              className="drawer-nav-item"
              onClick={() => {
                handleDismiss();
                onNotifOpenChange(true);
              }}
            >
              <Icon name="bell" size={18} />
              <span>Notifications{unreadNotifications > 0 ? ` (${unreadNotifications})` : ""}</span>
            </button>
            <a href="tel:+917970503756" className="drawer-nav-item">
              <Icon name="phone" size={18} />
              <span>Helpline · +91 79705 03756</span>
            </a>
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
          </div>
        </nav>
      </dialog>

      {notifOpen && (
        <NotificationsSheet
          open={notifOpen}
          notifications={notifications}
          onClose={() => onNotifOpenChange(false)}
          onUpdated={onNotificationsUpdated}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
