import { useMemo, useState } from "react";
import type { IconName } from "../../components/Icons";
import ProfilePage from "../../components/ProfilePage";
import {
  TechnicianEarningsPage,
  TechnicianJobsWorkspace,
  TechnicianPortal,
} from "../../components/TechnicianViews";
import { PortalErrorBoundary } from "../../shared/components/PortalErrorBoundary";
import { StaffLegacyShell } from "../../shared/components/StaffLegacyShell";
import { useHashRoute } from "../../shared/hooks/useHashRoute";
import type {
  NotificationItem,
  SessionState,
  TechnicianDashboardData,
} from "../../types";

interface TechnicianPortalEntryProps {
  session: SessionState | null;
  techData: TechnicianDashboardData | null;
  loading: boolean;
  error: string;
  notifications: NotificationItem[];
  unreadNotifications: number;
  onNotificationsUpdated: (items: NotificationItem[]) => void;
  onRefresh: () => Promise<void> | void;
  onLogout: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const TECH_NAV: [IconName, string][] = [
  ["home", "Overview"],
  ["tools", "Jobs"],
  ["wallet", "Earnings"],
  ["user", "Profile"],
];

function screenToTab(screen: string): string {
  switch (screen.toLowerCase()) {
    case "jobs":
      return "Jobs";
    case "earnings":
      return "Earnings";
    case "profile":
      return "Profile";
    default:
      return "Overview";
  }
}

export default function TechnicianPortalEntry({
  session,
  techData,
  loading,
  error,
  notifications,
  unreadNotifications,
  onNotificationsUpdated,
  onRefresh,
  onLogout,
  onNotify,
}: TechnicianPortalEntryProps) {
  const { route, navigate } = useHashRoute("technician");
  const [notifOpen, setNotifOpen] = useState(false);

  const tab = useMemo(() => screenToTab(route.screen), [route.screen]);
  const activeCount = techData?.stats?.activeJobs || 0;

  return (
    <PortalErrorBoundary portalName="Technician Portal" onReset={() => void onRefresh()}>
      <StaffLegacyShell
        role="technician"
        session={session}
        tab={tab}
        onTabChange={(nextTab) => navigate(nextTab.toLowerCase())}
        navItems={TECH_NAV}
        subtitle="Manage assigned field visits & daily availability"
        badgeCount={activeCount}
        unreadNotifications={unreadNotifications}
        notifications={notifications}
        onNotificationsUpdated={onNotificationsUpdated}
        notifOpen={notifOpen}
        onNotifOpenChange={setNotifOpen}
        onOpenSupportAction={() => setNotifOpen(true)}
        onLogout={onLogout}
        onNotify={onNotify}
      >
        {tab === "Jobs" ? (
          <TechnicianJobsWorkspace
            data={techData}
            onRefresh={onRefresh}
            onNotify={onNotify}
          />
        ) : tab === "Earnings" ? (
          <TechnicianEarningsPage data={techData} />
        ) : tab === "Profile" ? (
          <ProfilePage
            role="technician"
            user={session?.user || null}
            techData={techData}
            onRefreshTech={onRefresh}
            onOpenNotifications={() => setNotifOpen(true)}
            onOpenSupport={() => setNotifOpen(true)}
            onLogout={onLogout}
            onNotify={onNotify}
          />
        ) : (
          <TechnicianPortal
            data={techData}
            loading={loading}
            error={error}
            onRefresh={onRefresh}
            onNotify={onNotify}
          />
        )}
      </StaffLegacyShell>
    </PortalErrorBoundary>
  );
}
