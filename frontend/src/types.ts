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
