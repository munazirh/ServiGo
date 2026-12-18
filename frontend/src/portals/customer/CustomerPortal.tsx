import { useEffect, useMemo, useState } from "react";
import { BrandLogo } from "../../components/BrandLogo";
import { Icon } from "../../components/Icons";
import { EmptyState } from "../../components/ui";
import { BUSINESS_CONFIG } from "../../config/business";
import { PortalErrorBoundary } from "../../shared/components/PortalErrorBoundary";
import { useDocumentTitle } from "../../shared/hooks/useDocumentTitle";
import { useHashRoute } from "../../shared/hooks/useHashRoute";
import {
  markAllNotificationsRead,
  markNotificationRead,
} from "../../shared/services/api";
import { useSocket } from "../../shared/socket/SocketProvider";
import type {
  BookingItem,
  NotificationItem,
  ProductItem,
  ServiceItem,
  SessionState,
  TicketItem,
} from "../../types";
import { getInitials } from "../../utils/catalog";
import { CustomerAccount } from "./CustomerAccount";
import { CustomerBookings } from "./CustomerBookings";
import { CustomerBookingWizard } from "./CustomerBookingWizard";
import { CustomerHome } from "./CustomerHome";
import { CustomerNotificationsPanel } from "./CustomerNotificationsPanel";
import { CustomerServiceCatalog } from "./CustomerServiceCatalog";
import { CustomerSupport } from "./CustomerSupport";

interface CustomerPortalProps {
  session: SessionState | null;
  services: ServiceItem[];
  products: ProductItem[];
  bookings: BookingItem[];
  tickets: TicketItem[];
  notifications: NotificationItem[];
  loadingServices: boolean;
  loadingBookings: boolean;
  loadingTickets: boolean;
  catalogError: string;
  isLiveConnected?: boolean;
  pendingBookTarget?: string | null;
  onClearPendingBookTarget?: () => void;
  onNotificationsUpdated: (items: NotificationItem[]) => void;
  onRefreshServices: () => Promise<void> | void;
  onRefreshRoleData: () => Promise<void> | void;
  onUserUpdated?: (user: SessionState["user"]) => void;
  onRequireLogin: (intent?: { type: "book"; idOrCat?: string } | { type: "screen"; screen: string }) => void;
  onLogout: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export default function CustomerPortal({
  session,
  services,
  products,
  bookings,
  tickets,
  notifications,
  loadingServices,
  loadingBookings,
  loadingTickets,
  catalogError,
  isLiveConnected = false,
  pendingBookTarget,
  onClearPendingBookTarget,
  onNotificationsUpdated,
  onRefreshServices,
  onRefreshRoleData,
  onUserUpdated,
  onRequireLogin,
  onLogout,
  onNotify,
}: CustomerPortalProps) {
  const { route, navigate } = useHashRoute("customer");
  const { isLive: socketLive, markNotificationReadSocket, markAllReadSocket } = useSocket();
  const [activeCategory, setActiveCategory] = useState("all");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [notifOpen, setNotifOpen] = useState(false);
  const [wizardState, setWizardState] = useState<{
    open: boolean;
    idOrCat?: string;
  }>({ open: false });
  const [prelinkedSupportBooking, setPrelinkedSupportBooking] =
    useState<BookingItem | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  // Fulfill preserved booking intent right after customer signs in
  useEffect(() => {
    if (session && pendingBookTarget !== undefined && pendingBookTarget !== null) {
      setWizardState({ open: true, idOrCat: pendingBookTarget || undefined });
      onClearPendingBookTarget?.();
    }
  }, [session, pendingBookTarget, onClearPendingBookTarget]);

  // Reset scroll & close transient overlays cleanly when switching customer routes
  useEffect(() => {
    setWizardState({ open: false });
    setNotifOpen(false);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [route.screen, route.id]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  useDocumentTitle(
    session ? "ServiGo" : `ServiGo | Doorstep appliance repair in ${BUSINESS_CONFIG.city}`,
    session ? unreadCount : 0
  );

  const selectedService = useMemo(() => {
    if (route.screen !== "services" || !route.id) return null;
    return services.find((s) => s._id === route.id) || null;
  }, [route.screen, route.id, services]);

  const handleOpenBook = (idOrCat?: string) => {
    if (!session) {
      onRequireLogin({ type: "book", idOrCat });
      return;
    }
    setWizardState({ open: true, idOrCat });
  };

  const handleMarkRead = async (id: string) => {
    try {
      await markNotificationRead(id);
      markNotificationReadSocket(id);
      onNotificationsUpdated(
        notifications.map((n) => (n._id === id ? { ...n, isRead: true } : n))
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not mark notification read.",
        true
      );
    }
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.isRead);
    if (unread.length === 0) return;
    try {
      await markAllNotificationsRead();
      markAllReadSocket();
      onNotificationsUpdated(notifications.map((n) => ({ ...n, isRead: true })));
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not mark all notifications read.",
        true
      );
    }
  };

  const handleOpenDeepLink = (item: NotificationItem) => {
    if (item.deepLink && item.deepLink.startsWith("#/customer/")) {
      window.location.hash = item.deepLink;
      return;
    }
    const meta = (item.meta || {}) as { bookingId?: string; ticketId?: string };
    if (meta.bookingId) {
      navigate("bookings", String(meta.bookingId));
      return;
    }
    if (meta.ticketId || item.type === "support" || item.type === "system") {
      navigate("support");
      return;
    }
    navigate("bookings");
  };

  const renderMainContent = () => {
    if (route.screen === "services") {
      return (
        <CustomerServiceCatalog
          services={services}
          loading={loadingServices}
          selectedService={selectedService}
          activeCategory={activeCategory}
          initialSearch={catalogSearch}
          onCategoryChange={setActiveCategory}
          onSelectService={(srv) =>
            srv ? navigate("services", srv._id) : navigate("services")
          }
          onBook={(srvId) => handleOpenBook(srvId)}
          onBackHome={() => {
            setCatalogSearch("");
            navigate("home");
          }}
        />
      );
    }

    if (route.screen === "bookings") {
      if (!session) {
        return (
          <EmptyState
            icon="calendar"
            title="Sign in to view your bookings"
            description="Track live technician status, invoices, ratings, and visit details."
            action={
              <button
                type="button"
                className="cust-btn cust-btn-primary"
                onClick={() => onRequireLogin({ type: "screen", screen: "bookings" })}
              >
                Sign in
              </button>
            }
          />
        );
      }
      return (
        <CustomerBookings
          bookings={bookings}
          loading={loadingBookings}
          selectedBookingId={route.id}
          isLiveConnected={isLiveConnected || socketLive}
          onSelectBooking={(id) => navigate("bookings", id)}
          onRefresh={onRefreshRoleData}
          onBookAgain={(idOrCat) => handleOpenBook(idOrCat)}
          onRaiseTicketForBooking={(bk) => {
            setPrelinkedSupportBooking(bk);
            navigate("support");
          }}
          onNotify={onNotify}
        />
      );
    }

    if (route.screen === "support") {
      if (!session) {
        return (
          <EmptyState
            icon="headset"
            title="Sign in for ticket support"
            description="Or call our local helpline directly at +91 79705 03756."
            action={
              <button
                type="button"
                className="cust-btn cust-btn-primary"
                onClick={() => onRequireLogin({ type: "screen", screen: "support" })}
              >
                Sign in
              </button>
            }
          />
        );
      }
      return (
        <CustomerSupport
          tickets={tickets}
          bookings={bookings}
          loading={loadingTickets}
          prelinkedBooking={prelinkedSupportBooking}
          onRefresh={onRefreshRoleData}
          onNotify={onNotify}
        />
      );
    }

    if (route.screen === "account") {
      if (!session) {
        return (
          <EmptyState
            icon="user"
            title="Sign in to your account"
            description="Manage saved home addresses, alerts, and order preferences."
            action={
              <button
                type="button"
                className="cust-btn cust-btn-primary"
                onClick={() => onRequireLogin({ type: "screen", screen: "account" })}
              >
                Sign in securely
              </button>
            }
          />
        );
      }
      return (
        <CustomerAccount
          user={session.user}
          onUserUpdated={onUserUpdated}
          onOpenSupport={() => navigate("support")}
          onLogout={onLogout}
          onNotify={onNotify}
        />
      );
    }

    return (
      <CustomerHome
        userName={session?.user?.name}
        services={services}
        products={products}
        bookings={bookings}
        loadingServices={loadingServices}
        catalogError={catalogError}
        activeCategory={activeCategory}
        onCategoryChange={setActiveCategory}
        onOpenService={(srv) => navigate("services", srv._id)}
        onOpenCatalog={(cat, searchTerm) => {
          if (cat) setActiveCategory(cat);
          setCatalogSearch(searchTerm || "");
          navigate("services");
        }}
        onBook={(idOrCat) => handleOpenBook(idOrCat)}
        onTrack={() =>
          session
            ? navigate("bookings")
            : onRequireLogin({ type: "screen", screen: "bookings" })
        }
        onSupport={() =>
          session
            ? navigate("support")
            : onRequireLogin({ type: "screen", screen: "support" })
        }
        onRefreshServices={onRefreshServices}
        onNotify={onNotify}
      />
    );
  };

  return (
    <PortalErrorBoundary portalName="Customer Portal" onReset={() => void onRefreshServices()}>
      <div className="cust-shell">
        {!isOnline && (
          <div className="cust-offline-bar" role="status">
            You are offline — showing last loaded data. Reconnect to place or update bookings.
          </div>
        )}

        {/* Consumer Top Bar (max width 1200px) */}
        <header className="cust-topbar">
          <div className="cust-topbar-inner">
            <button
              type="button"
              className="cust-brand"
              onClick={() => navigate("home")}
              aria-label="ServiGo Home"
            >
              <span className="cust-brand-mark is-brand-logo">
                <BrandLogo variant="symbol" tone="dark" size="md" decorative />
              </span>
              <span className="cust-brand-text">
                <b>ServiGo</b>
                <small>Repair. Track. Relax.</small>
              </span>
            </button>

            <nav className="cust-desktop-nav" aria-label="Customer navigation">
              <button
                type="button"
                className={`cust-nav-pill ${route.screen === "home" ? "is-active" : ""}`}
                onClick={() => navigate("home")}
              >
                Home
              </button>
              <button
                type="button"
                className={`cust-nav-pill ${route.screen === "services" ? "is-active" : ""}`}
                onClick={() => navigate("services")}
              >
                Services
              </button>
              <button
                type="button"
                className={`cust-nav-pill ${route.screen === "bookings" ? "is-active" : ""}`}
                onClick={() => navigate("bookings")}
              >
                Bookings
              </button>
              <button
                type="button"
                className={`cust-nav-pill ${route.screen === "support" ? "is-active" : ""}`}
                onClick={() => navigate("support")}
              >
                Support
              </button>
            </nav>

            <div className="cust-top-actions">
              <button
                type="button"
                className="cust-icon-btn cust-top-search-btn"
                aria-label="Search services"
                onClick={() => navigate("services")}
              >
                <Icon name="search" size={18} />
              </button>

              <span className="cust-loc-chip">
                <Icon name="location" size={14} /> {BUSINESS_CONFIG.regionShort}
              </span>

              {session && (
                <button
                  type="button"
                  className="cust-icon-btn"
                  aria-label="Notifications"
                  onClick={() => {
                    setNotifOpen(true);
                    void onRefreshRoleData();
                  }}
                >
                  <Icon name="bell" size={19} />
                  {unreadCount > 0 && (
                    <span className="cust-notif-badge cust-tnum">{unreadCount}</span>
                  )}
                </button>
              )}

              <button
                type="button"
                className={`cust-avatar-btn ${session ? "" : "is-guest"}`}
                aria-label={session ? "Account" : "Sign in"}
                onClick={() =>
                  session ? navigate("account") : onRequireLogin()
                }
              >
                {session ? (
                  <>
                    <span>{getInitials(session.user.name)}</span>
                  </>
                ) : (
                  <>
                    <Icon name="user" size={16} />
                    <span>Sign in</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </header>

        <main className="cust-main">{renderMainContent()}</main>

        {/* Mobile Bottom Bar with center Book emphasis */}
        <nav className="cust-bottom-nav" aria-label="Mobile navigation">
          <button
            type="button"
            className={`cust-bottom-btn ${route.screen === "home" ? "is-active" : ""}`}
            onClick={() => navigate("home")}
          >
            <Icon name="home" size={19} />
            <span>Home</span>
          </button>
          <button
            type="button"
            className={`cust-bottom-btn ${route.screen === "bookings" ? "is-active" : ""}`}
            onClick={() => navigate("bookings")}
          >
            <Icon name="calendar" size={19} />
            <span>Bookings</span>
          </button>
          <button
            type="button"
            className="cust-bottom-btn is-book-cta"
            onClick={() => handleOpenBook()}
          >
            <Icon name="plus" size={20} />
            <span>Book</span>
          </button>
          <button
            type="button"
            className={`cust-bottom-btn ${route.screen === "support" ? "is-active" : ""}`}
            onClick={() => navigate("support")}
          >
            <Icon name="headset" size={19} />
            <span>Support</span>
          </button>
          <button
            type="button"
            className={`cust-bottom-btn ${route.screen === "account" ? "is-active" : ""}`}
            onClick={() => navigate("account")}
          >
            <Icon name="user" size={19} />
            <span>Account</span>
          </button>
        </nav>

        <CustomerBookingWizard
          open={wizardState.open}
          services={services}
          initialCategoryOrServiceId={wizardState.idOrCat}
          user={session?.user || null}
          onClose={() => setWizardState({ open: false })}
          onBooked={() => void onRefreshRoleData()}
          onTrackBooking={(id) => navigate("bookings", id)}
          onNotify={onNotify}
        />

        <CustomerNotificationsPanel
          open={notifOpen}
          notifications={notifications}
          onClose={() => setNotifOpen(false)}
          onMarkRead={handleMarkRead}
          onMarkAllRead={handleMarkAllRead}
          onOpenDeepLink={handleOpenDeepLink}
        />
      </div>
    </PortalErrorBoundary>
  );
}
