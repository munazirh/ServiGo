import { z } from "zod";

export class SchemaMismatchError extends Error {
  label: string;
  requestId?: string;

  constructor(label: string, message: string, requestId?: string) {
    super(message);
    this.name = "SchemaMismatchError";
    this.label = label;
    this.requestId = requestId;
  }
}

export const AuthUserSchema = z
  .object({
    _id: z.string().optional(),
    id: z.string().optional(),
    name: z.string().nullish().transform((v) => v || "User"),
    email: z.string().nullish().transform((v) => v || ""),
    phone: z.string().nullish().transform((v) => v || ""),
    role: z.string(),
    isApproved: z.boolean().nullish(),
    isBlocked: z.boolean().nullish(),
  })
  .passthrough();

export const MeResponseSchema = z
  .object({
    user: AuthUserSchema,
  })
  .passthrough();

export const BookingItemSchema = z
  .object({
    _id: z.string(),
    serviceName: z.string().nullish().transform((v) => v || "Appliance service"),
    category: z.string().nullish().transform((v) => v || "general"),
    location: z.string().nullish().transform((v) => v || ""),
    date: z.string().nullish().transform((v) => v || ""),
    time: z.string().nullish().transform((v) => v || ""),
    price: z.coerce.number().finite().nonnegative().catch(0),
    paymentMethod: z.enum(["upi", "card", "netbanking", "wallet", "emi", "paylater", "cash"]).catch("cash"),
    paymentStatus: z.enum(["pending", "paid", "failed"]).catch("pending"),
    paymentReference: z.string().nullish().transform((v) => v || ""),
    declineReason: z.string().nullish().transform((v) => v || ""),
    status: z.enum(["pending", "assigned", "completed", "cancelled"]).catch("pending"),
  })
  .passthrough();

export const BookingsArraySchema = z.array(BookingItemSchema);

export const PaginatedBookingsSchema = z
  .object({
    data: z.array(BookingItemSchema),
    page: z.coerce.number().int().nonnegative(),
    limit: z.coerce.number().int().positive(),
    total: z.coerce.number().int().nonnegative(),
    totalPages: z.coerce.number().int().positive(),
  })
  .passthrough();

export const ProvidersListSchema = z.array(AuthUserSchema);

export const NotificationItemSchema = z
  .object({
    _id: z.string(),
    title: z.string().nullish().transform((v) => v || "Notification"),
    message: z.string().nullish().transform((v) => v || ""),
    isRead: z.boolean().catch(false),
    createdAt: z.string().nullish().transform((v) => v || new Date().toISOString()),
  })
  .passthrough();

export const NotificationsListSchema = z.array(NotificationItemSchema);

export const DashboardPayloadSchema = z
  .object({
    range: z
      .object({
        from: z.string(),
        to: z.string(),
        timezone: z.string(),
        compare: z.boolean(),
      })
      .passthrough(),
    totals: z
      .object({
        bookings: z.coerce.number(),
        revenue: z.coerce.number(),
        paidRevenue: z.coerce.number(),
        pendingRevenue: z.coerce.number(),
        completed: z.coerce.number(),
        assigned: z.coerce.number(),
        pending: z.coerce.number(),
        cancelled: z.coerce.number(),
        completionRate: z.coerce.number(),
        avgOrderValue: z.coerce.number(),
        newCustomers: z.coerce.number(),
        totalCustomers: z.coerce.number(),
        activeServices: z.coerce.number(),
        approvedTechnicians: z.coerce.number(),
        totalTechnicians: z.coerce.number(),
      })
      .passthrough(),
    timeSeries: z.array(z.record(z.string(), z.unknown())),
    statusBreakdown: z.record(z.string(), z.coerce.number()),
    funnel: z.record(z.string(), z.coerce.number()),
    topCategories: z.array(z.record(z.string(), z.unknown())),
    paymentSplit: z.array(z.record(z.string(), z.unknown())),
    needsAttention: z
      .object({
        pendingBookings: z.coerce.number(),
        pendingProviders: z.coerce.number(),
        activeTickets: z.coerce.number(),
        lowStockProducts: z.coerce.number(),
      })
      .passthrough(),
    unassignedToday: z.array(BookingItemSchema),
    technicianWorkload: z.array(z.record(z.string(), z.unknown())),
    demandHeatmap: z.array(z.record(z.string(), z.unknown())),
  })
  .passthrough();

export const BookingDetailSchema = z
  .object({
    booking: BookingItemSchema,
    audits: z.array(z.unknown()).default([]),
  })
  .passthrough();

export const User360Schema = z
  .object({
    user: AuthUserSchema,
    stats: z
      .object({
        totalOrders: z.coerce.number(),
        lifetimeSpend: z.coerce.number(),
        lastBookingDate: z.string().nullable(),
        totalTickets: z.coerce.number(),
      })
      .passthrough(),
    bookings: z.array(BookingItemSchema),
    tickets: z.array(z.record(z.string(), z.unknown())),
  })
  .passthrough();

export function validateApiResponse<T>(
  schema: z.ZodType<T>,
  raw: unknown,
  label: string,
  requestId?: string
): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    if (import.meta.env.DEV) {
      console.error(`[API schema mismatch: ${label}]`, parsed.error.issues, raw);
    }
    throw new SchemaMismatchError(
      label,
      `Received an unexpected server format while loading ${label}.`,
      requestId
    );
  }
  return parsed.data;
}
