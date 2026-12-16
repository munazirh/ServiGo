export type Role = "customer" | "technician" | "support" | "admin";
export type RawRole = Role | "user";
export type PaymentMethod = "upi" | "card" | "netbanking" | "wallet" | "emi" | "paylater" | "cash";

export interface AuthUser {
  _id?: string;
  id?: string;
  name: string;
  email: string;
  phone?: string;
  role: RawRole;
  emailVerified?: boolean;
  isApproved?: boolean;
  isBlocked?: boolean;
  technicianProfile?: {
    skills?: string[];
    city?: string;
    experienceYears?: number;
    aadhaarNumber?: string;
    panNumber?: string;
    idProofUrl?: string;
    idProofPublicId?: string;
    skillCertificateUrl?: string;
    skillCertificatePublicId?: string;
    hasIdProof?: boolean;
    hasSkillCertificate?: boolean;
    hasDocument?: boolean;
    documentsVerified?: boolean;
    verificationNotes?: string;
    availability?: Record<string, boolean>;
  };
}

export interface SessionState {
  token: string;
  user: AuthUser;
  role: Role;
}

export interface ServiceItem {
  _id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image?: string;
  imagePublicId?: string;
  etaMinutes?: number;
  isActive: boolean;
  createdAt?: string;
}

export interface BookingAddress {
  fullName?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  landmark?: string;
  city?: string;
  state?: string;
  pincode?: string;
  googleMapsLink?: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface BookingItem {
  _id: string;
  user?: {
    _id?: string;
    name?: string;
    email?: string;
    phone?: string;
    role?: string;
    isBlocked?: boolean;
  } | string;
  service?: ServiceItem | string;
  technician?: {
    _id?: string;
    name?: string;
    email?: string;
    phone?: string;
    technicianProfile?: { city?: string };
  } | null;
  serviceName: string;
  category: string;
  location: string;
  address?: BookingAddress;
  date: string;
  time?: string;
  price: number;
  paymentMethod: PaymentMethod;
  paymentStatus: "pending" | "paid" | "failed";
  paymentReference?: string;
  paymentVerifiedBy?: { _id?: string; name?: string; role?: string } | string | null;
  paymentVerifiedAt?: string | null;
  paymentVerificationMethod?: "none" | "cash_collected" | "staff_verified" | "razorpay";
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpayMethod?: string;
  paymentNote?: string;
  charges?: BookingChargeLine[];
  totals?: BookingTotals;
  paymentState?: PaymentState;
  dueVersion?: number;
  finalAmountConfirmedAt?: string | null;
  cancelReason?: string;
  status: "pending" | "assigned" | "completed" | "cancelled";
  technicianAction?: "none" | "accepted" | "rejected";
  declineReason?: string;
  rating?: number;
  review?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface NotificationItem {
  _id: string;
  recipient: string;
  title: string;
  message: string;
  type: "booking" | "job" | "support" | "system" | "info";
  isRead: boolean;
  entity?: { kind: string; id: string };
  deepLink?: string;
  readAt?: string | null;
  meta?: Record<string, unknown>;
  createdAt: string;
}

export type TicketCategory = "billing" | "technical" | "service" | "feedback" | "complaint" | "other";
export type TicketPriority = "low" | "medium" | "high" | "urgent";
export type TicketStatus = "open" | "in_progress" | "resolved" | "closed";

export interface TicketItem {
  _id: string;
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  createdBy?: {
    _id?: string;
    name?: string;
    email?: string;
    phone?: string;
  } | string;
  assignedTo?: string | null;
  resolvedBy?: { _id?: string; name?: string } | string | null;
  resolution?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface ProductItem {
  _id: string;
  name: string;
  description?: string;
  price: number;
  category: string;
  stock: number;
  images: string[];
  imagePublicId?: string;
  isFeatured: boolean;
  createdAt?: string;
}

export interface TechnicianDashboardData {
  profile: {
    name: string;
    email: string;
    phone: string;
    skills: string[];
    city: string;
    availability: Record<string, boolean>;
  };
  stats: {
    activeJobs: number;
    completedJobs: number;
    totalEarnings: number;
  };
  assignedJobs: BookingItem[];
  historyJobs: BookingItem[];
}

export interface AdminAnalytics {
  totalServices: number;
  totalBookings: number;
  totalCustomers: number;
  totalTechnicians: number;
  pendingProviders: number;
  pendingBookings: number;
  assignedBookings: number;
  completedBookings: number;
  blockedUsers: number;
  totalRevenue: number;
}

export interface SavedAddress {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
  isDefault?: boolean;
}

export type PaymentState =
  | "unpaid"
  | "partially_paid"
  | "paid"
  | "on_hold"
  | "overpaid"
  | "refund_pending"
  | "refunded";

export type LedgerPaymentStatus =
  | "created"
  | "pending"
  | "verifying"
  | "on_hold"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "superseded"
  | "refund_pending"
  | "refunded"
  | "partially_refunded";

export interface BookingChargeLine {
  chargeId: string;
  type: "base_service" | "extra_service" | "part" | "custom" | "discount" | "adjustment";
  name: string;
  serviceId?: string | null;
  productId?: string | null;
  snapshotPricePaise?: number;
  amountPaise: number;
  reason?: string;
  photoUrl?: string;
  addedBy?: { userId?: string | null; role?: string; name?: string };
  status: "applied" | "pending_customer_approval" | "declined" | "removed";
  customerResponse?: { at?: string | null; decision?: string; note?: string };
  createdAt?: string;
}

export interface BookingTotals {
  basePaise: number;
  extrasPaise: number;
  discountsPaise: number;
  payablePaise: number;
  paidPaise: number;
  pendingPaise: number;
  duePaise: number;
  overpaidPaise: number;
  refundedPaise: number;
}

export interface PaymentLedgerItem {
  id: string;
  _id: string;
  booking: string;
  customer: string;
  collectedBy?: string | null;
  collectedByRole?: string;
  purpose: "prepaid" | "visit_due" | "extra_due" | "manual";
  method: "online_upi" | "online_other" | "cash" | "manual";
  amountPaise: number;
  currency: "INR";
  status: LedgerPaymentStatus;
  needsReview: boolean;
  dueVersion: number;
  razorpay?: {
    orderId?: string;
    paymentId?: string;
    qrId?: string;
    qrImageUrl?: string;
    signatureVerified?: boolean;
    method?: string;
    vpaMasked?: string;
    amountReceivedPaise?: number;
  };
  cash?: {
    confirmedByCustomer?: boolean;
    confirmedAt?: string | null;
    disputedAt?: string | null;
    technicianNote?: string;
    adminDecisionReason?: string;
    confirmCode?: string;
  };
  failureReason?: string;
  note?: string;
  expiresAt?: string | null;
  refunds?: Array<{
    amountPaise: number;
    razorpayRefundId?: string;
    reason: string;
    method: string;
    status: string;
    createdAt: string;
  }>;
  history?: Array<{
    from?: string;
    to: string;
    at: string;
    actorRole?: string;
    note?: string;
  }>;
  bookingInfo?: {
    id: string;
    serviceName?: string;
    status?: string;
    date?: string;
    time?: string;
    paymentState?: PaymentState;
    totals?: BookingTotals;
  } | null;
  customerInfo?: { id: string; name?: string; phone?: string } | null;
  collectedByInfo?: { id: string; name?: string; role?: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface BookingPaymentSummary {
  bookingId: string;
  status: BookingItem["status"];
  paymentMethod: PaymentMethod;
  paymentStatus: BookingItem["paymentStatus"];
  paymentVerificationMethod?: string;
  paymentReference?: string;
  paymentVerifiedAt?: string | null;
  paymentState: PaymentState;
  dueVersion: number;
  isLegacy: boolean;
  finalAmountConfirmedAt?: string | null;
  charges: BookingChargeLine[];
  totals: BookingTotals;
  payments: PaymentLedgerItem[];
  nextAction: "approve_charge" | "confirm_cash" | "verifying_payment" | "pay_due" | "confirm_final_amount" | "refund_pending" | "none";
  onlineAvailable: boolean;
  qrEnabled: boolean;
  cashCodeEnabled: boolean;
  requirePaidBeforeComplete: boolean;
}

export interface PaymentConfigPayload {
  enabled: boolean;
  configured: boolean;
  keyId: string;
  webhookConfigured: boolean;
  qrEnabled: boolean;
  currency: "INR";
  rules: {
    customerApprovalThresholds: {
      technicianAutoApproveUpToPaise: number;
      technicianAutoApprovePct: number;
    };
    maxTechnicianDiscountPaise: number;
    cashConfirmTimeoutMinutes: number;
    requirePaidBeforeComplete: boolean;
    cashCodeEnabled: boolean;
  };
}

export interface CashLedgerTechnician {
  technicianId: string;
  name: string;
  phone: string;
  city: string;
  collectedPaise: number;
  settledPaise: number;
  cashInHandPaise: number;
  cashPaymentsCount: number;
  lastSettledAt: string | null;
}

export interface CashSettlementItem {
  id: string;
  technicianId?: string;
  technicianName?: string;
  amountPaise: number;
  note: string;
  date: string;
  recordedByName: string;
}
