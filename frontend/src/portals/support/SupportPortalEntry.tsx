import { useMemo, useState } from "react";
import type { IconName } from "../../components/Icons";
import ProfilePage from "../../components/ProfilePage";
import {
  SupportPortal,
  WorkspaceModules,
} from "../../components/SupportAndAdminViews";
import { PortalErrorBoundary } from "../../shared/components/PortalErrorBoundary";
import { StaffLegacyShell } from "../../shared/components/StaffLegacyShell";
import { useHashRoute } from "../../shared/hooks/useHashRoute";
import type {
  AuthUser,
  BookingItem,
  NotificationItem,
  ProductItem,
  ServiceItem,
  SessionState,
  TicketItem,
} from "../../types";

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

const SUPPORT_NAV: [IconName, string][] = [
  ["home", "Overview"],
  ["tools", "Tools"],
  ["user", "Profile"],
];

function screenToTab(screen: string): string {
  switch (screen.toLowerCase()) {
    case "tools":
      return "Tools";
    case "profile":
      return "Profile";
    default:
      return "Overview";
  }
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
  const { route, navigate } = useHashRoute("support");
  const [manageModule, setManageModule] = useState<string | undefined>(undefined);
  const [notifOpen, setNotifOpen] = useState(false);

  const tab = useMemo(() => screenToTab(route.screen), [route.screen]);
  const pendingStaffBookings = bookings.filter((b) => b.status === "pending").length;

  const openModule = (modName: string) => {
    setManageModule(modName);
    navigate("tools");
  };

  return (
    <PortalErrorBoundary portalName="Support Desk" onReset={() => void onRefreshAll()}>
      <StaffLegacyShell
        role="support"
        session={session}
        tab={tab}
        onTabChange={(nextTab) => navigate(nextTab.toLowerCase())}
        navItems={SUPPORT_NAV}
        subtitle="Customer calls, ticket inbox & live dispatch support"
        badgeCount={pendingStaffBookings}
        unreadNotifications={unreadNotifications}
        notifications={notifications}
        onNotificationsUpdated={onNotificationsUpdated}
        notifOpen={notifOpen}
        onNotifOpenChange={setNotifOpen}
        onOpenSupportAction={() => openModule("Phone Booking")}
        onLogout={onLogout}
        onNotify={onNotify}
      >
        {tab === "Profile" ? (
          <ProfilePage
            role="support"
            user={session?.user || null}
            onOpenNotifications={() => setNotifOpen(true)}
            onOpenSupport={() => openModule("Phone Booking")}
            onLogout={onLogout}
            onNotify={onNotify}
          />
        ) : tab === "Tools" ? (
          <WorkspaceModules
            role="support"
            initialModule={manageModule}
            onModuleChange={setManageModule}
            bookings={bookings}
            services={services}
            providers={providers}
            users={users}
            products={products}
            tickets={tickets}
            onRefreshAll={onRefreshAll}
            onNotify={onNotify}
          />
        ) : (
          <SupportPortal
            bookings={bookings}
            providers={providers}
            onNavigateModule={openModule}
            onAssignBooking={onRefreshAll}
            onNotify={onNotify}
          />
        )}
      </StaffLegacyShell>
    </PortalErrorBoundary>
  );
}
