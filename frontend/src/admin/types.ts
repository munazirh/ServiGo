export type AdminRoute =
  | "dashboard"
  | "bookings"
  | "payments"
  | "phone-booking"
  | "services"
  | "products"
  | "technicians"
  | "customers"
  | "staff"
  | "tickets"
  | "reports"
  | "account";

export type DatePreset =
  | "today"
  | "7d"
  | "30d"
  | "90d"
  | "month"
  | "all"
  | "custom";

export interface DateRangeState {
  preset: DatePreset;
  compare: boolean;
  customFrom: string;
  customTo: string;
}

export interface AdminNavParams {
  status?: string;
  search?: string;
  id?: string;
  action?: string;
}

export type BookingViewMode = "table" | "board" | "calendar";

export interface ActivityEvent {
  id: string;
  kind: "booking" | "ticket" | "technician" | "customer";
  title: string;
  detail: string;
  timestamp: string;
  route: AdminRoute;
  targetId?: string;
}
