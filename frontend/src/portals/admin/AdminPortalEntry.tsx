import "../../styles/admin.css";
import { PortalErrorBoundary } from "../../shared/components/PortalErrorBoundary";
import { AdminWorkspace } from "../../admin/AdminWorkspace";
import type {
  AdminAnalytics,
  AuthUser,
  BookingItem,
  NotificationItem,
  ProductItem,
  ServiceItem,
  TicketItem,
} from "../../types";

export interface AdminPortalEntryProps {
  user: AuthUser | null;
  analytics: AdminAnalytics | null;
  bookings: BookingItem[];
  services: ServiceItem[];
  providers: AuthUser[];
  users: AuthUser[];
  products: ProductItem[];
  tickets: TicketItem[];
  notifications?: NotificationItem[];
  unreadNotifications: number;
  loading?: boolean;
  onRefreshAll: () => Promise<void> | void;
  onNotificationsUpdated?: (items: NotificationItem[]) => void;
  onOpenNotifications?: () => void;
  onLogout: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export default function AdminPortalEntry(props: AdminPortalEntryProps) {
  return (
    <PortalErrorBoundary portalName="Admin Workspace" onReset={() => void props.onRefreshAll()}>
      <div className="app-shell role-admin">
        <AdminWorkspace {...props} />
      </div>
    </PortalErrorBoundary>
  );
}
