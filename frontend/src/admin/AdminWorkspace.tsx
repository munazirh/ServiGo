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
import { AdminShell } from "./components/AdminShell";
import { CommandPalette } from "./components/CommandPalette";
import { useAdminNavigation } from "./hooks/useAdminNavigation";
import { AccountScreen } from "./screens/AccountScreen";
import { BookingsScreen } from "./screens/BookingsScreen";
import { ProductsScreen, ServicesScreen } from "./screens/CatalogScreens";
import { DashboardScreen } from "./screens/DashboardScreen";
import { CustomersScreen, StaffScreen } from "./screens/PeopleScreens";
import { PhoneBookingScreen } from "./screens/PhoneBookingScreen";
import { ReportsScreen } from "./screens/ReportsScreen";
import { TechniciansScreen } from "./screens/TechniciansScreen";
import { TicketsScreen } from "./screens/TicketsScreen";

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
    params,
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
    switch (route) {
      case "bookings":
        return (
          <BookingsScreen
            bookings={bookings}
            providers={providers}
            dateRange={dateRange}
            params={params}
            onNavigate={navigate}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
      case "phone-booking":
        return (
          <PhoneBookingScreen
            services={services}
            users={users}
            params={params}
            onNavigate={navigate}
            onCreated={onRefreshAll}
            onNotify={onNotify}
          />
        );
      case "services":
        return (
          <ServicesScreen
            services={services}
            params={params}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
      case "products":
        return (
          <ProductsScreen
            products={products}
            params={params}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
      case "technicians":
        return (
          <TechniciansScreen
            providers={providers}
            bookings={bookings}
            params={params}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
      case "customers":
        return (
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
      case "staff":
        return (
          <StaffScreen
            users={users}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
      case "tickets":
        return (
          <TicketsScreen
            tickets={tickets}
            bookings={bookings}
            params={params}
            onNavigate={navigate}
            onRefresh={onRefreshAll}
            onNotify={onNotify}
          />
        );
      case "reports":
        return (
          <ReportsScreen
            bookings={bookings}
            providers={providers}
            tickets={tickets}
            dateRange={dateRange}
            onNotify={onNotify}
          />
        );
      case "account":
        return (
          <AccountScreen
            user={user}
            unreadNotifications={unreadNotifications}
            onOpenNotifications={onOpenNotifications}
            onNavigate={navigate}
            onLogout={onLogout}
          />
        );
      case "dashboard":
      default:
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
