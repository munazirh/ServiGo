import { useMemo, useState } from "react";
import { assignTechnicianToBooking } from "../services/api";
import type {
  AdminAnalytics,
  AuthUser,
  BookingItem,
  ProductItem,
  ServiceItem,
  TicketItem,
} from "../types";
import ProfilePage from "../components/ProfilePage";
import { ReportsPage, WorkspaceModules } from "../components/SupportAndAdminViews";
import { AdminPageHeader, AdminShell } from "./components/AdminShell";
import { CommandPalette } from "./components/CommandPalette";
import { useAdminNavigation } from "./hooks/useAdminNavigation";
import { DashboardScreen } from "./screens/DashboardScreen";
import type { AdminRoute } from "./types";

interface AdminWorkspaceProps {
  user: AuthUser | null;
  analytics: AdminAnalytics | null;
  bookings: BookingItem[];
  services: ServiceItem[];
  providers: AuthUser[];
  users: AuthUser[];
  products: ProductItem[];
  tickets: TicketItem[];
  unreadNotifications: number;
  loading?: boolean;
  onRefreshAll: () => Promise<void> | void;
  onOpenNotifications: () => void;
  onLogout: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const LEGACY_MODULE_MAP: Record<AdminRoute, string> = {
  dashboard: "Bookings",
  bookings: "Bookings",
  "phone-booking": "Phone Booking",
  services: "Services",
  products: "Products",
  technicians: "Technicians",
  customers: "Users",
  staff: "Users",
  tickets: "Support tickets",
  reports: "Reports",
  account: "Account",
};

export function AdminWorkspace({
  user,
  analytics,
  bookings,
  services,
  providers,
  users,
  products,
  tickets,
  unreadNotifications,
  loading = false,
  onRefreshAll,
  onOpenNotifications,
  onLogout,
  onNotify,
}: AdminWorkspaceProps) {
  const {
    route,
    navigate,
    collapsed,
    toggleCollapsed,
    dateRange,
    setDateRange,
  } = useAdminNavigation();

  const [paletteOpen, setPaletteOpen] = useState(false);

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

  const handleQuickAssign = async (bookingId: string, technicianId: string) => {
    try {
      await assignTechnicianToBooking(bookingId, technicianId);
      onNotify("Technician assigned to booking.");
      await onRefreshAll();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to assign technician",
        true
      );
    }
  };

  const renderScreen = () => {
    if (route === "dashboard") {
      return (
        <DashboardScreen
          analytics={analytics}
          bookings={bookings}
          services={services}
          providers={providers}
          users={users}
          products={products}
          tickets={tickets}
          dateRange={dateRange}
          loading={loading}
          onNavigate={navigate}
          onQuickAssign={handleQuickAssign}
        />
      );
    }

    if (route === "reports") {
      return (
        <div className="adm-screen">
          <AdminPageHeader
            title="Operations Reports"
            description="Revenue, fulfillment quality and technician analytics."
          />
          <ReportsPage
            analytics={analytics}
            bookings={bookings}
            onNotify={(msg) => onNotify(msg)}
          />
        </div>
      );
    }

    if (route === "account") {
      return (
        <div className="adm-screen">
          <AdminPageHeader
            title="Account & Settings"
            description="Admin profile, alerts preferences and workspace session."
          />
          <ProfilePage
            role="admin"
            user={user}
            onOpenNotifications={onOpenNotifications}
            onOpenSupport={() => navigate("tickets")}
            onLogout={onLogout}
            onNotify={onNotify}
          />
        </div>
      );
    }

    return (
      <div className="adm-screen">
        <WorkspaceModules
          key={route}
          role="admin"
          initialModule={LEGACY_MODULE_MAP[route]}
          bookings={bookings}
          services={services}
          providers={providers}
          users={users}
          products={products}
          tickets={tickets}
          onRefreshAll={onRefreshAll}
          onNotify={onNotify}
        />
      </div>
    );
  };

  return (
    <AdminShell
      route={route}
      onNavigate={navigate}
      collapsed={collapsed}
      onToggleCollapsed={toggleCollapsed}
      dateRange={dateRange}
      onDateRangeChange={setDateRange}
      user={user}
      unreadNotifications={unreadNotifications}
      counts={counts}
      onOpenNotifications={onOpenNotifications}
      onOpenCommandPalette={() => setPaletteOpen(true)}
      onLogout={onLogout}
    >
      {renderScreen()}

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
    </AdminShell>
  );
}
