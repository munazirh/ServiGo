import { useEffect, useMemo, useRef, useState } from "react";
import {
  assignTechnicianToBooking,
  createAdminProvider,
  createAdminService,
  createProduct,
  createSupportAccount,
  createSupportCallerBooking,
  deleteProduct,
  fetchAllTickets,
  fetchProviderDocumentUrl,
  fetchSupportCustomerProfile,
  resolveMediaUrl,
  searchSupportCustomers,
  toggleAdminService,
  updateAdminBookingStatus,
  updateAdminService,
  updateProduct,
  updateProviderApproval,
  updateTicketStatus,
  updateUserBlockStatus,
  uploadAdminPrivateDocument,
  uploadServiceImage,
} from "../services/api";
import type {
  AdminAnalytics,
  AuthUser,
  BookingItem,
  ProductItem,
  Role,
  ServiceItem,
  TicketItem,
  TicketStatus,
} from "../types";
import {
  CATEGORY_PRESETS,
  formatBookingStatus,
  getCategoryPreset,
  getInitials,
  statusToTone,
} from "../utils/catalog";
import { Icon, StatusPill } from "./Icons";
import { Badge, Button, ConfirmDialog, DataTable, EmptyState } from "./ui";

function Metric({
  value,
  label,
  change,
  icon,
}: {
  value: string;
  label: string;
  change: string;
  icon: "wallet" | "tools" | "check" | "star" | "calendar" | "ticket" | "clock";
}) {
  return (
    <div className="metric">
      <span>
        <Icon name={icon} />
      </span>
      <b>{value}</b>
      <small>{label}</small>
      <em>{change}</em>
    </div>
  );
}

export function AdminPortal({
  analytics,
  bookings,
  tickets,
  onNavigateModule,
}: {
  analytics: AdminAnalytics | null;
  bookings: BookingItem[];
  tickets: TicketItem[];
  onNavigateModule: (moduleKey: string) => void;
}) {
  const categoryStats = useMemo(() => {
    const map = new Map<string, number>();
    bookings.forEach((b) => {
      if (b.status === "cancelled") return;
      const key = (b.category || "other").toUpperCase();
      map.set(key, (map.get(key) || 0) + (b.price || 0));
    });
    const entries = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    const max = entries[0]?.[1] || 1;
    return entries.slice(0, 4).map(([name, rev]) => ({
      name,
      rev,
      pct: Math.max(12, Math.round((rev / max) * 100)),
    }));
  }, [bookings]);

  const openTicketsCount = tickets.filter(
    (t) => t.status === "open" || t.status === "in_progress"
  ).length;

  const weeklyBars = useMemo(() => {
    const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const counts = [0, 0, 0, 0, 0, 0, 0];
    bookings.forEach((b) => {
      if (b.status === "cancelled") return;
      const d = new Date(b.date || b.createdAt || "");
      if (!Number.isNaN(d.getTime())) {
        counts[d.getDay()] += 1;
      }
    });
    const ordered = [1, 2, 3, 4, 5, 6, 0].map((idx) => ({
      label: labels[idx],
      count: counts[idx],
    }));
    const max = Math.max(1, ...ordered.map((d) => d.count));
    return ordered.map((d) => ({
      ...d,
      pct: d.count === 0 ? 10 : Math.max(18, Math.round((d.count / max) * 100)),
    }));
  }, [bookings]);

  const totalCount = analytics?.totalBookings ?? bookings.length;
  const completedCount = analytics?.completedBookings ?? bookings.filter((b) => b.status === "completed").length;
  const completionPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <>
      <section className="admin-overview">
        <div className="admin-title">
          <span className="kicker">BUSINESS OVERVIEW</span>
          <h2>
            ₹{(analytics?.totalRevenue || 0).toLocaleString("en-IN")}{" "}
            <small>paid revenue</small>
          </h2>
          <p>
            <b>{completedCount} completed</b> ·{" "}
            {analytics?.pendingBookings || 0} pending ·{" "}
            {analytics?.assignedBookings || 0} assigned
          </p>
        </div>
        <div className="chart" aria-label="Weekly bookings distribution">
          {weeklyBars.map((bar, index) => (
            <div key={index} title={`${bar.label}: ${bar.count} bookings`}>
              <em className="admin-bar-count">{bar.count}</em>
              <span style={{ height: `${bar.pct}%` }} />
              <small>{bar.label}</small>
            </div>
          ))}
        </div>
      </section>

      <section className="metric-grid admin-metrics">
        <Metric
          value={String(totalCount)}
          label="Total bookings"
          change={`${analytics?.pendingBookings || 0} pending`}
          icon="calendar"
        />
        <Metric
          value={String(completedCount)}
          label="Completed"
          change={`${completionPct}% rate`}
          icon="check"
        />
        <Metric
          value={String(analytics?.totalTechnicians ?? 0)}
          label="Technicians"
          change={`${analytics?.pendingProviders || 0} pending`}
          icon="tools"
        />
        <Metric
          value={String(analytics?.totalCustomers ?? 0)}
          label="Customers"
          change={`${analytics?.blockedUsers || 0} suspended`}
          icon="star"
        />
      </section>

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">OPERATIONS</span>
            <h3>Needs your attention</h3>
          </div>
          <button type="button" onClick={() => onNavigateModule("Bookings")}>
            View all
          </button>
        </div>
        <div className="attention-list">
          <button type="button" onClick={() => onNavigateModule("Bookings")}>
            <span className="attention-icon red">
              <Icon name="clock" />
            </span>
            <div>
              <b>{analytics?.pendingBookings || 0} pending bookings</b>
              <small>Assign technicians from booking control</small>
            </div>
            <Icon name="chevron" />
          </button>
          <button type="button" onClick={() => onNavigateModule("Providers")}>
            <span className="attention-icon amber">
              <Icon name="user" />
            </span>
            <div>
              <b>{analytics?.pendingProviders || 0} pending providers</b>
              <small>Technicians waiting for approval</small>
            </div>
            <Icon name="chevron" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateModule("Support tickets")}
          >
            <span className="attention-icon blue">
              <Icon name="ticket" />
            </span>
            <div>
              <b>{openTicketsCount} active tickets</b>
              <small>Open & in-progress customer requests</small>
            </div>
            <Icon name="chevron" />
          </button>
        </div>
      </section>

      {categoryStats.length > 0 && (
        <section className="section">
          <div className="section-title">
            <div>
              <span className="kicker">TOP CATEGORIES</span>
              <h3>Booking volume</h3>
            </div>
          </div>
          {categoryStats.map((cat) => (
            <div className="performance-row" key={cat.name}>
              <div>
                <b>{cat.name}</b>
                <span>₹{cat.rev.toLocaleString("en-IN")}</span>
              </div>
              <div>
                <i style={{ width: `${cat.pct}%` }} />
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">MANAGE</span>
            <h3>Portal controls</h3>
          </div>
        </div>
        <div className="quick-actions admin-actions">
          <button type="button" onClick={() => onNavigateModule("Services")}>
            <Icon name="tools" />
            <span>
              <b>Services</b>
              <small>{analytics?.totalServices || 0} listed</small>
            </span>
          </button>
          <button type="button" onClick={() => onNavigateModule("Users")}>
            <Icon name="user" />
            <span>
              <b>Users</b>
              <small>Roles & access</small>
            </span>
          </button>
          <button type="button" onClick={() => onNavigateModule("Products")}>
            <Icon name="grid" />
            <span>
              <b>Products</b>
              <small>Parts inventory</small>
            </span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateModule("Support tickets")}
          >
            <Icon name="ticket" />
            <span>
              <b>Tickets</b>
              <small>{tickets.length} total</small>
            </span>
          </button>
        </div>
      </section>
    </>
  );
}

export function SupportPortal({
  bookings,
  providers,
  onNavigateModule,
  onAssignBooking,
  onNotify,
}: {
  bookings: BookingItem[];
  providers: AuthUser[];
  onNavigateModule: (moduleKey: string) => void;
  onAssignBooking: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [filter, setFilter] = useState("all");
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const approvedTechs = providers.filter((p) => p.isApproved && !p.isBlocked);

  const visibleBookings = useMemo(() => {
    if (filter === "all") return bookings;
    return bookings.filter((b) => b.status === filter);
  }, [bookings, filter]);

  const pendingCount = bookings.filter((b) => b.status === "pending").length;
  const assignedCount = bookings.filter((b) => b.status === "assigned").length;
  const completedCount = bookings.filter((b) => b.status === "completed").length;

  const handleQuickAssign = async (bookingId: string, techId: string) => {
    if (!techId) return;
    try {
      setAssigningId(bookingId);
      await assignTechnicianToBooking(bookingId, techId);
      await onAssignBooking();
      onNotify("Technician assigned successfully!");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not assign technician",
        true
      );
    } finally {
      setAssigningId(null);
    }
  };

  return (
    <>
      <section className="role-hero support-hero">
        <div>
          <span>SERVICE DESK</span>
          <h2>{pendingCount} pending bookings</h2>
          <p>{approvedTechs.length} approved technicians ready to assign.</p>
        </div>
        <div className="pulse-orb">
          <Icon name="headset" size={30} />
        </div>
      </section>

      <section className="metric-grid">
        <Metric
          value={String(bookings.length)}
          label="Total bookings"
          change="Live"
          icon="calendar"
        />
        <Metric
          value={String(pendingCount)}
          label="Pending"
          change="Needs dispatch"
          icon="clock"
        />
        <Metric
          value={String(assignedCount)}
          label="Assigned"
          change="In progress"
          icon="tools"
        />
        <Metric
          value={String(completedCount)}
          label="Completed"
          change="Done"
          icon="check"
        />
      </section>

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">LIVE QUEUE</span>
            <h3>Bookings & dispatch</h3>
          </div>
          <button type="button" onClick={() => onNavigateModule("Bookings")}>
            Manage
          </button>
        </div>
        <div className="filter-chips">
          {[
            ["all", "All"],
            ["pending", "Pending"],
            ["assigned", "Assigned"],
            ["completed", "Completed"],
          ].map(([val, label]) => (
            <button
              type="button"
              key={val}
              className={filter === val ? "active" : ""}
              onClick={() => setFilter(val)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="ticket-list">
          {visibleBookings.length === 0 ? (
            <div className="empty-mini">No matching bookings right now.</div>
          ) : (
            visibleBookings.slice(0, 12).map((bk) => {
              const custName =
                typeof bk.user === "object" ? bk.user?.name || "Customer" : "Customer";
              return (
                <div className="ticket-row" key={bk._id} style={{ flexDirection: "column" }}>
                  <div style={{ display: "flex", width: "100%", alignItems: "center", gap: 9 }}>
                    <div className="tech-avatar">{getInitials(custName)}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <b>
                        {custName} · {bk.serviceName}
                      </b>
                      <p>{bk.location}</p>
                      <small>
                        {bk.date} {bk.time || ""} · ₹{bk.price}
                      </small>
                    </div>
                    <StatusPill tone={statusToTone(bk.status)}>
                      {formatBookingStatus(bk.status)}
                    </StatusPill>
                  </div>
                  <div style={{ width: "100%", marginTop: 8, display: "flex", gap: 8 }}>
                    <select
                      className="ui-select"
                      aria-label={`Assign technician for ${bk.serviceName}`}
                      value={bk.technician?._id || ""}
                      disabled={assigningId === bk._id}
                      onChange={(e) => handleQuickAssign(bk._id, e.target.value)}
                    >
                      <option value="">
                        {bk.technician?.name
                          ? `Assigned: ${bk.technician.name}`
                          : "Assign technician..."}
                      </option>
                      {approvedTechs.map((t) => (
                        <option key={t._id} value={t._id}>
                          {t.name} ({t.technicianProfile?.city || "Local"})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">QUICK ACTIONS</span>
            <h3>Service desk tools</h3>
          </div>
        </div>
        <div className="quick-actions">
          <button
            type="button"
            onClick={() => onNavigateModule("Phone Booking")}
          >
            <Icon name="phone" />
            <span>
              <b>Phone Booking</b>
              <small>Book for a caller</small>
            </span>
          </button>
          <button type="button" onClick={() => onNavigateModule("Customer History")}>
            <Icon name="user" />
            <span>
              <b>Customer History</b>
              <small>Orders &amp; profile</small>
            </span>
          </button>
          <button type="button" onClick={() => onNavigateModule("Technicians")}>
            <Icon name="tools" />
            <span>
              <b>Technicians</b>
              <small>{providers.length} experts</small>
            </span>
          </button>
          <button type="button" onClick={() => onNavigateModule("Support tickets")}>
            <Icon name="ticket" />
            <span>
              <b>Support tickets</b>
              <small>Customer requests</small>
            </span>
          </button>
        </div>
      </section>
    </>
  );
}

export function WorkspaceModules({
  role,
  initialModule,
  onModuleChange,
  bookings,
  services,
  providers,
  users,
  products,
  tickets,
  onRefreshAll,
  onNotify,
}: {
  role: Role;
  initialModule?: string;
  onModuleChange?: (name: string) => void;
  bookings: BookingItem[];
  services: ServiceItem[];
  providers: AuthUser[];
  users: AuthUser[];
  products: ProductItem[];
  tickets: TicketItem[];
  onRefreshAll: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const modulesList = useMemo(() => {
    if (role === "support") {
      return [
        {
          name: "Bookings",
          detail: "Assign technicians & update status",
          icon: "calendar" as const,
          count: String(bookings.length),
        },
        {
          name: "Phone Booking",
          detail: "Book by customer mobile number",
          icon: "phone" as const,
        },
        {
          name: "Customer History",
          detail: "Lookup customer & past visits",
          icon: "user" as const,
        },
        {
          name: "Support tickets",
          detail: "Respond & resolve customer issues",
          icon: "headset" as const,
          count: String(tickets.length),
        },
        {
          name: "Technicians",
          detail: "View verified technicians",
          icon: "tools" as const,
          count: String(providers.length),
        },
        {
          name: "Services",
          detail: "Pricing & service availability",
          icon: "grid" as const,
          count: String(services.length),
        },
        {
          name: "Users",
          detail: "View registered accounts",
          icon: "shield" as const,
          count: String(users.length),
        },
      ];
    }
    return [
      {
        name: "Bookings",
        detail: "All orders & technician dispatch",
        icon: "calendar" as const,
        count: String(bookings.length),
      },
      {
        name: "Services",
        detail: "Pricing, categories & availability",
        icon: "grid" as const,
        count: String(services.length),
      },
      {
        name: "Technicians",
        detail: "Verify documents & create accounts",
        icon: "tools" as const,
        count: String(providers.length),
      },
      {
        name: "Users",
        detail: "Customers, staff & access control",
        icon: "user" as const,
        count: String(users.length),
      },
      {
        name: "Products",
        detail: "Parts & spare inventory",
        icon: "wallet" as const,
        count: String(products.length),
      },
      {
        name: "Support tickets",
        detail: "Queues, priority & resolution",
        icon: "headset" as const,
        count: String(tickets.length),
      },
      {
        name: "Phone Booking",
        detail: "Book for callers by phone",
        icon: "phone" as const,
      },
      {
        name: "Customer History",
        detail: "Search customer booking history",
        icon: "search" as const,
      },
    ];
  }, [role, bookings.length, providers.length, services.length, users.length, products.length, tickets.length]);

  const normalizeModuleAlias = (name?: string) => {
    if (!name) return undefined;
    if (name === "Caller booking") return "Phone Booking";
    if (name === "Customer 360") return "Customer History";
    if (name === "Providers") return "Technicians";
    return name;
  };

  const [moduleName, setModuleName] = useState(
    normalizeModuleAlias(initialModule) || modulesList[0].name
  );
  const [busy, setBusy] = useState(false);
  const activeModuleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialModule) setModuleName(normalizeModuleAlias(initialModule) || modulesList[0].name);
  }, [initialModule, modulesList]);

  // Services CRUD state
  const [srvForm, setSrvForm] = useState({
    id: "",
    name: "",
    category: "ac",
    price: "",
    etaMinutes: "60",
    description: "",
    image: "",
  });
  const [uploadingImg, setUploadingImg] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState<"" | "id" | "cert">("");
  const [showTechForm, setShowTechForm] = useState(false);

  // Technician verification & Admin creation state
  const [provForm, setProvForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    city: "Godda",
    experienceYears: "2",
    skills: "AC Repair, Fridge",
    aadhaarNumber: "",
    panNumber: "",
    idProofPublicId: "",
    skillCertificatePublicId: "",
    verificationNotes: "",
    documentsVerified: false,
  });
  const [supForm, setSupForm] = useState({
    name: "",
    phone: "",
    email: "",
    password: "",
  });

  // Product CRUD state
  const [prodForm, setProdForm] = useState({
    id: "",
    name: "",
    price: "",
    stock: "10",
    category: "spare",
    description: "",
    image: "",
    isFeatured: false,
  });

  // Caller booking & Customer 360 state
  const [callerSearch, setCallerSearch] = useState("");
  const [callerMatches, setCallerMatches] = useState<AuthUser[]>([]);
  const [callerBooking, setCallerBooking] = useState({
    customerPhone: "",
    customerName: "",
    customerEmail: "",
    serviceId: "",
    date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    time: "10:00",
    location: "",
    paymentMethod: "cash" as "cash" | "upi" | "card",
  });
  const [c360Query, setC360Query] = useState("");
  const [c360Result, setC360Result] = useState<{
    customer: AuthUser;
    bookings: BookingItem[];
  } | null>(null);

  // Filter & search states across Admin modules
  const [bookingFilter, setBookingFilter] = useState("all");
  const [bookingQuery, setBookingQuery] = useState("");
  const [serviceCatFilter, setServiceCatFilter] = useState("all");
  const [serviceQuery, setServiceQuery] = useState("");
  const [techFilter, setTechFilter] = useState("all");
  const [techQuery, setTechQuery] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("all");
  const [userQuery, setUserQuery] = useState("");
  const [ticketFilter, setTicketFilter] = useState("");
  const [adminTickets, setAdminTickets] = useState<TicketItem[]>(tickets);
  const [resolvingTicket, setResolvingTicket] = useState<string | null>(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const [showServiceForm, setShowServiceForm] = useState(false);
  const [showProductForm, setShowProductForm] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    run: () => Promise<void>;
  } | null>(null);

  useEffect(() => {
    setAdminTickets(tickets);
  }, [tickets]);

  const approvedTechs = providers.filter((p) => p.isApproved && !p.isBlocked);
  const filteredBookings = useMemo(() => {
    const q = bookingQuery.trim().toLowerCase();
    return bookings.filter((bk) => {
      if (bookingFilter !== "all" && bk.status !== bookingFilter) return false;
      if (!q) return true;
      const cust = typeof bk.user === "object" ? `${bk.user?.name || ""} ${bk.user?.phone || ""}` : "";
      return `${bk.serviceName} ${bk.location} ${cust}`.toLowerCase().includes(q);
    });
  }, [bookings, bookingFilter, bookingQuery]);

  const filteredServices = useMemo(() => {
    const q = serviceQuery.trim().toLowerCase();
    return services.filter((s) => {
      if (serviceCatFilter !== "all" && s.category.toLowerCase() !== serviceCatFilter) return false;
      if (!q) return true;
      return `${s.name} ${s.description} ${s.category}`.toLowerCase().includes(q);
    });
  }, [services, serviceCatFilter, serviceQuery]);

  const filteredProviders = useMemo(() => {
    const q = techQuery.trim().toLowerCase();
    return [...providers]
      .sort((a, b) => Number(a.isApproved) - Number(b.isApproved))
      .filter((p) => {
        if (techFilter === "approved" && !p.isApproved) return false;
        if (techFilter === "pending" && p.isApproved) return false;
        if (!q) return true;
        return `${p.name} ${p.phone || ""} ${p.technicianProfile?.city || ""} ${(p.technicianProfile?.skills || []).join(" ")}`.toLowerCase().includes(q);
      });
  }, [providers, techFilter, techQuery]);

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter === "customer" && u.role !== "customer" && u.role !== "user") return false;
      if (userRoleFilter !== "all" && userRoleFilter !== "customer" && u.role !== userRoleFilter) return false;
      if (!q) return true;
      return `${u.name} ${u.email} ${u.phone || ""}`.toLowerCase().includes(q);
    });
  }, [users, userRoleFilter, userQuery]);

  const visibleModules = modulesList;

  // Handlers
  const handleServiceImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingImg(true);
      const res = await uploadServiceImage(file);
      setSrvForm((prev) => ({ ...prev, image: res.imageUrl }));
      onNotify("Image uploaded!");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Image upload failed",
        true
      );
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setBusy(true);
      const payload = {
        name: srvForm.name.trim(),
        category: srvForm.category.trim().toLowerCase(),
        price: Number(srvForm.price),
        etaMinutes: Number(srvForm.etaMinutes) || 60,
        description: srvForm.description.trim(),
        image: srvForm.image.trim(),
      };
      if (srvForm.id) {
        await updateAdminService(srvForm.id, payload);
        onNotify("Service updated!");
      } else {
        await createAdminService(payload);
        onNotify("Service created!");
      }
      setShowServiceForm(false);
      setSrvForm({
        id: "",
        name: "",
        category: "ac",
        price: "",
        etaMinutes: "60",
        description: "",
        image: "",
      });
      await onRefreshAll();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not save service",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = provForm.phone.replace(/\D/g, "").slice(-10);
    if (digits.length !== 10) {
      onNotify("Phone must be 10 digits", true);
      return;
    }
    if (!provForm.aadhaarNumber.trim() && !provForm.idProofPublicId.trim()) {
      onNotify("Please enter Aadhaar / Government ID or upload an ID proof document.", true);
      return;
    }
    if (!provForm.documentsVerified) {
      onNotify("Please tick the document verification checkbox before creating the account.", true);
      return;
    }
    try {
      setBusy(true);
      await createAdminProvider({
        name: provForm.name.trim(),
        email: provForm.email.trim(),
        phone: `+91${digits}`,
        password: provForm.password,
        city: provForm.city.trim(),
        experienceYears: Number(provForm.experienceYears) || 0,
        skills: provForm.skills
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        aadhaarNumber: provForm.aadhaarNumber.trim(),
        panNumber: provForm.panNumber.trim(),
        idProofPublicId: provForm.idProofPublicId.trim(),
        skillCertificatePublicId: provForm.skillCertificatePublicId.trim(),
        verificationNotes: provForm.verificationNotes.trim(),
        documentsVerified: provForm.documentsVerified,
      });
      setProvForm({
        name: "",
        email: "",
        phone: "",
        password: "",
        city: "Godda",
        experienceYears: "2",
        skills: "AC Repair, Fridge",
        aadhaarNumber: "",
        panNumber: "",
        idProofPublicId: "",
        skillCertificatePublicId: "",
        verificationNotes: "",
        documentsVerified: false,
      });
      setShowTechForm(false);
      await onRefreshAll();
      onNotify("Technician verified and account created!");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to create technician",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = supForm.phone.replace(/\D/g, "").slice(-10);
    if (digits.length !== 10) {
      onNotify("Support phone must be 10 digits", true);
      return;
    }
    try {
      setBusy(true);
      await createSupportAccount({
        name: supForm.name.trim(),
        phone: `+91${digits}`,
        email: supForm.email.trim() || undefined,
        password: supForm.password,
      });
      setSupForm({ name: "", phone: "", email: "", password: "" });
      await onRefreshAll();
      onNotify("Support staff account created!");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to create support user",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setBusy(true);
      const payload = {
        name: prodForm.name.trim(),
        price: Number(prodForm.price),
        stock: Number(prodForm.stock) || 0,
        category: prodForm.category.trim(),
        description: prodForm.description.trim(),
        images: prodForm.image.trim() ? [prodForm.image.trim()] : [],
        isFeatured: prodForm.isFeatured,
      };
      if (prodForm.id) {
        await updateProduct(prodForm.id, payload);
        onNotify("Product updated!");
      } else {
        await createProduct(payload);
        onNotify("Product added!");
      }
      setShowProductForm(false);
      setProdForm({
        id: "",
        name: "",
        price: "",
        stock: "10",
        category: "spare",
        description: "",
        image: "",
        isFeatured: false,
      });
      await onRefreshAll();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to save product",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSearchCaller = async () => {
    if (!callerSearch.trim()) return;
    try {
      const res = await searchSupportCustomers(callerSearch.trim());
      setCallerMatches(res || []);
      if (!res?.length) onNotify("No matching customer found.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Search failed", true);
    }
  };

  const handleCreateCallerBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = callerBooking.customerPhone.replace(/\D/g, "").slice(-10);
    if (digits.length !== 10 || !callerBooking.serviceId || !callerBooking.location.trim()) {
      onNotify("10-digit phone, service, and location are required.", true);
      return;
    }
    try {
      setBusy(true);
      await createSupportCallerBooking({
        customerPhone: `+91${digits}`,
        customerName: callerBooking.customerName.trim(),
        customerEmail: callerBooking.customerEmail.trim(),
        serviceId: callerBooking.serviceId,
        date: callerBooking.date,
        time: callerBooking.time,
        location: callerBooking.location.trim(),
        paymentMethod: callerBooking.paymentMethod,
      });
      setCallerBooking((prev) => ({
        ...prev,
        customerPhone: "",
        customerName: "",
        customerEmail: "",
        location: "",
      }));
      await onRefreshAll();
      onNotify("Caller booking created!");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Caller booking failed",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLookup360 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!c360Query.trim()) return;
    try {
      setBusy(true);
      const data = await fetchSupportCustomerProfile(c360Query.trim());
      setC360Result(data);
    } catch (err) {
      setC360Result(null);
      onNotify(err instanceof Error ? err.message : "Customer not found", true);
    } finally {
      setBusy(false);
    }
  };

  const reloadAdminTickets = async (statusVal = ticketFilter) => {
    try {
      const res = await fetchAllTickets(statusVal ? { status: statusVal } : {});
      setAdminTickets(res.tickets || []);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to load tickets",
        true
      );
    }
  };

  return (
    <section className="page-section workspace-page">
      <div className="module-grid" role="tablist" aria-label="Workspace sections">
        {visibleModules.map((item) => (
          <button
            type="button"
            role="tab"
            aria-selected={moduleName === item.name}
            className={moduleName === item.name ? "active" : ""}
            onClick={() => {
              setModuleName(item.name);
              onModuleChange?.(item.name);
            }}
            key={item.name}
          >
            <span>
              <Icon name={item.icon} />
            </span>
            <b>{item.name}</b>
            {item.count !== undefined && <em>{item.count}</em>}
            <small>{item.detail}</small>
          </button>
        ))}
      </div>

      <div className="section-title workspace-title" id="workspace-active-module" ref={activeModuleRef}>
        <div>
          <span className="kicker">ACTIVE WORKSPACE</span>
          <h3>{moduleName}</h3>
        </div>
        <div className="action-row-inline" style={{ marginTop: 0 }}>
          {moduleName === "Services" && (
            <Button
              size="sm"
              variant={showServiceForm ? "secondary" : "primary"}
              onClick={() => setShowServiceForm((v) => !v)}
            >
              {showServiceForm ? "Close form" : "+ Add service"}
            </Button>
          )}
          {moduleName === "Technicians" && role === "admin" && (
            <Button
              size="sm"
              variant={showTechForm ? "secondary" : "primary"}
              onClick={() => setShowTechForm((v) => !v)}
            >
              {showTechForm ? "Close form" : "+ Verify & add technician"}
            </Button>
          )}
          {moduleName === "Products" && (
            <Button
              size="sm"
              variant={showProductForm ? "secondary" : "primary"}
              onClick={() => setShowProductForm((v) => !v)}
            >
              {showProductForm ? "Close form" : "+ Add product"}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => onRefreshAll()}>
            Refresh
          </Button>
        </div>
      </div>

      {/* ==================== BOOKINGS MODULE ==================== */}
      {moduleName === "Bookings" && (
        <div>
          <div className="admin-filter-bar">
            <div className="admin-filter-search">
              <Icon name="search" size={16} />
              <input
                aria-label="Search bookings"
                value={bookingQuery}
                onChange={(e) => setBookingQuery(e.target.value)}
                placeholder="Search customer, service, or address..."
              />
            </div>
            <div className="filter-chips">
              {[
                ["all", "All"],
                ["pending", "Pending"],
                ["assigned", "Assigned"],
                ["completed", "Completed"],
                ["cancelled", "Cancelled"],
              ].map(([val, label]) => (
                <button
                  type="button"
                  key={val}
                  className={bookingFilter === val ? "active" : ""}
                  onClick={() => setBookingFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredBookings.length === 0 ? (
            <EmptyState
              icon="calendar"
              title="No bookings match"
              description="Customer and phone bookings will appear here for dispatch."
            />
          ) : (
            <div className="admin-cards-grid">
              {filteredBookings.map((bk) => {
                const custName =
                  typeof bk.user === "object" ? bk.user?.name || "Customer" : "Customer";
                const custPhone =
                  typeof bk.user === "object" ? bk.user?.phone || "" : "";
                return (
                  <article key={bk._id} className="booking-card">
                    <div className="booking-top">
                      <div className="appliance-icon">
                        <Icon name="tools" />
                      </div>
                      <div>
                        <b>
                          {bk.serviceName} · ₹{bk.price}
                        </b>
                        <small>
                          {custName} {custPhone ? `(${custPhone})` : ""} · {bk.date}{" "}
                          {bk.time || ""}
                        </small>
                        <small>{bk.location}</small>
                      </div>
                      <StatusPill tone={statusToTone(bk.status)}>
                        {formatBookingStatus(bk.status)}
                      </StatusPill>
                    </div>

                    <div className="inline-form-grid" style={{ marginTop: 12 }}>
                      <div className="admin-field-group">
                        <label className="admin-field-label" htmlFor={`bk-status-${bk._id}`}>
                          Status
                        </label>
                        <select
                          id={`bk-status-${bk._id}`}
                          className="ui-select"
                          aria-label="Booking status"
                          value={bk.status}
                          onChange={async (e) => {
                            try {
                              await updateAdminBookingStatus(
                                bk._id,
                                e.target.value as BookingItem["status"]
                              );
                              await onRefreshAll();
                              onNotify("Booking status updated.");
                            } catch (err) {
                              onNotify(
                                err instanceof Error ? err.message : "Update failed",
                                true
                              );
                            }
                          }}
                        >
                          <option value="pending">Pending</option>
                          <option value="assigned">Assigned</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </div>

                      <div className="admin-field-group">
                        <label className="admin-field-label" htmlFor={`bk-tech-${bk._id}`}>
                          Assigned technician
                        </label>
                        <select
                          id={`bk-tech-${bk._id}`}
                          className="ui-select"
                          aria-label="Assign technician"
                          value={bk.technician?._id || ""}
                          onChange={async (e) => {
                            if (!e.target.value) return;
                            try {
                              await assignTechnicianToBooking(bk._id, e.target.value);
                              await onRefreshAll();
                              onNotify("Technician assigned.");
                            } catch (err) {
                              onNotify(
                                err instanceof Error ? err.message : "Assign failed",
                                true
                              );
                            }
                          }}
                        >
                          <option value="">
                            {bk.technician?.name
                              ? `Tech: ${bk.technician.name}`
                              : "Assign technician..."}
                          </option>
                          {approvedTechs.map((t) => (
                            <option key={t._id} value={t._id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== PHONE BOOKING MODULE ==================== */}
      {moduleName === "Phone Booking" && (
        <>
          <div className="inline-form-card">
            <h4>Find existing caller</h4>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                value={callerSearch}
                onChange={(e) => setCallerSearch(e.target.value)}
                placeholder="Mobile or email"
              />
              <button
                type="button"
                className="secondary-pill-btn"
                onClick={handleSearchCaller}
              >
                Search
              </button>
            </div>
            {callerMatches.map((m) => (
              <button
                type="button"
                key={m._id || m.email}
                className="secondary-pill-btn"
                style={{ justifyContent: "space-between" }}
                onClick={() =>
                  setCallerBooking((prev) => ({
                    ...prev,
                    customerPhone: String(m.phone || "").replace(/^\+91/, ""),
                    customerName: m.name || "",
                    customerEmail: m.email || "",
                  }))
                }
              >
                <span>
                  {m.name} · {m.phone}
                </span>
                <span>Use</span>
              </button>
            ))}
          </div>

          <form className="inline-form-card" onSubmit={handleCreateCallerBooking}>
            <h4>Create phone booking</h4>
            <div className="inline-form-grid">
              <label>
                Customer phone *
                <input
                  value={callerBooking.customerPhone}
                  onChange={(e) =>
                    setCallerBooking((p) => ({
                      ...p,
                      customerPhone: e.target.value.replace(/\D/g, "").slice(0, 10),
                    }))
                  }
                  placeholder="10-digit phone"
                  required
                />
              </label>
              <label>
                Customer name
                <input
                  value={callerBooking.customerName}
                  onChange={(e) =>
                    setCallerBooking((p) => ({ ...p, customerName: e.target.value }))
                  }
                  placeholder="Caller name"
                />
              </label>
            </div>
            <label>
              Service *
              <select
                value={callerBooking.serviceId}
                onChange={(e) =>
                  setCallerBooking((p) => ({ ...p, serviceId: e.target.value }))
                }
                required
              >
                <option value="">Select active service...</option>
                {services
                  .filter((s) => s.isActive)
                  .map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name} (₹{s.price})
                    </option>
                  ))}
              </select>
            </label>
            <div className="inline-form-grid">
              <label>
                Date *
                <input
                  type="date"
                  value={callerBooking.date}
                  onChange={(e) =>
                    setCallerBooking((p) => ({ ...p, date: e.target.value }))
                  }
                  required
                />
              </label>
              <label>
                Time *
                <input
                  type="time"
                  value={callerBooking.time}
                  onChange={(e) =>
                    setCallerBooking((p) => ({ ...p, time: e.target.value }))
                  }
                  required
                />
              </label>
            </div>
            <label>
              Full address / location *
              <input
                value={callerBooking.location}
                onChange={(e) =>
                  setCallerBooking((p) => ({ ...p, location: e.target.value }))
                }
                placeholder="Street, colony, city"
                required
              />
            </label>
            <label>
              Payment mode
              <select
                value={callerBooking.paymentMethod}
                onChange={(e) =>
                  setCallerBooking((p) => ({
                    ...p,
                    paymentMethod: e.target.value as "cash" | "upi" | "card",
                  }))
                }
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
              </select>
            </label>
            <button type="submit" className="primary-pill-btn" disabled={busy}>
              {busy ? "Creating..." : "Create caller booking"}
            </button>
          </form>
        </>
      )}

      {/* ==================== CUSTOMER HISTORY MODULE ==================== */}
      {moduleName === "Customer History" && (
        <>
          <form className="inline-form-card" onSubmit={handleLookup360}>
            <h4>Find customer booking history</h4>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                value={c360Query}
                onChange={(e) => setC360Query(e.target.value)}
                placeholder="Enter customer mobile or email"
                required
              />
              <button
                type="submit"
                className="primary-pill-btn"
                disabled={busy}
              >
                Lookup
              </button>
            </div>
          </form>

          {c360Result && (
            <div className="inline-form-card">
              <b>{c360Result.customer.name}</b>
              <small>
                {c360Result.customer.phone} · {c360Result.customer.email}
              </small>
              <small>
                Total bookings: {c360Result.bookings.length}
              </small>
              <div className="data-list" style={{ marginTop: 8 }}>
                {c360Result.bookings.map((b) => (
                  <div className="data-row" key={b._id}>
                    <div>
                      <small>
                        {b.date} {b.time || ""}
                      </small>
                      <b>{b.serviceName}</b>
                      <span>₹{b.price} · {b.location}</span>
                    </div>
                    <StatusPill tone={statusToTone(b.status)}>
                      {formatBookingStatus(b.status)}
                    </StatusPill>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* ==================== SERVICES MODULE ==================== */}
      {moduleName === "Services" && (
        <>
          {(showServiceForm || Boolean(srvForm.id)) && (
            <form className="inline-form-card" onSubmit={handleSaveService}>
              <h4>{srvForm.id ? "Edit service" : "Add new service"}</h4>
              <label>
                Service name *
                <input
                  value={srvForm.name}
                  onChange={(e) =>
                    setSrvForm((p) => ({ ...p, name: e.target.value }))
                  }
                  placeholder="AC Deep Cleaning"
                  required
                />
              </label>
              <div className="inline-form-grid">
                <label>
                  Category *
                  <select
                    value={srvForm.category}
                    onChange={(e) =>
                      setSrvForm((p) => ({ ...p, category: e.target.value }))
                    }
                    required
                  >
                    {CATEGORY_PRESETS.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Price (₹) *
                  <input
                    type="number"
                    min={0}
                    value={srvForm.price}
                    onChange={(e) =>
                      setSrvForm((p) => ({ ...p, price: e.target.value }))
                    }
                    placeholder="499"
                    required
                  />
                </label>
              </div>
              <div className="inline-form-grid">
                <label>
                  ETA (minutes)
                  <input
                    type="number"
                    min={15}
                    value={srvForm.etaMinutes}
                    onChange={(e) =>
                      setSrvForm((p) => ({ ...p, etaMinutes: e.target.value }))
                    }
                  />
                </label>
                <label>
                  Upload photo
                  <span className="ui-file-drop">
                    <span>
                      {uploadingImg
                        ? "Uploading..."
                        : srvForm.image
                        ? "Photo ready"
                        : "Choose image file"}
                    </span>
                    <Badge tone="neutral">{uploadingImg ? "Busy" : "Browse"}</Badge>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleServiceImageUpload}
                    />
                  </span>
                </label>
              </div>
              <label>
                Image URL
                <input
                  value={srvForm.image}
                  onChange={(e) =>
                    setSrvForm((p) => ({ ...p, image: e.target.value }))
                  }
                  placeholder="Optional image URL"
                />
              </label>
              <label>
                Description *
                <textarea
                  value={srvForm.description}
                  onChange={(e) =>
                    setSrvForm((p) => ({ ...p, description: e.target.value }))
                  }
                  placeholder="What is included in this service..."
                  required
                />
              </label>
              <div className="action-row-inline">
                <Button type="submit" loading={busy}>
                  {srvForm.id ? "Update service" : "Create service"}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setShowServiceForm(false);
                    setSrvForm({
                      id: "",
                      name: "",
                      category: "ac",
                      price: "",
                      etaMinutes: "60",
                      description: "",
                      image: "",
                    });
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          <div className="admin-filter-bar">
            <div className="admin-filter-search">
              <Icon name="search" size={16} />
              <input
                aria-label="Search services"
                value={serviceQuery}
                onChange={(e) => setServiceQuery(e.target.value)}
                placeholder="Search service name or description..."
              />
            </div>
            <div className="filter-chips">
              <button
                type="button"
                className={serviceCatFilter === "all" ? "active" : ""}
                onClick={() => setServiceCatFilter("all")}
              >
                All ({services.length})
              </button>
              {CATEGORY_PRESETS.filter((cat) =>
                services.some((s) => s.category.toLowerCase() === cat.id)
              ).map((cat) => (
                <button
                  type="button"
                  key={cat.id}
                  className={serviceCatFilter === cat.id ? "active" : ""}
                  onClick={() => setServiceCatFilter(cat.id)}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>

          <div className="services-catalog-grid">
            {filteredServices.map((srv) => {
              const preset = getCategoryPreset(srv.category);
              const img = resolveMediaUrl(srv.image) || preset.image;
              return (
                <article className="service-catalog-card" key={srv._id}>
                  <div className="service-card-main">
                    <div className="service-catalog-thumb">
                      <img src={img} alt={srv.name} />
                    </div>
                    <div className="service-catalog-info">
                      <div className="service-catalog-meta">
                        <span className="service-cat-tag">{preset.name}</span>
                        <StatusPill tone={srv.isActive ? "green" : "red"}>
                          {srv.isActive ? "Active" : "Hidden"}
                        </StatusPill>
                      </div>
                      <b>{srv.name}</b>
                      <p>{srv.description}</p>
                    </div>
                  </div>
                  <div className="service-card-foot">
                    <div className="service-price-group">
                      <strong>₹{srv.price}</strong>
                      <span>
                        <Icon name="clock" size={13} /> ETA {srv.etaMinutes || 60} min
                      </span>
                    </div>
                    <div className="action-row-inline" style={{ marginTop: 0 }}>
                      <button
                        type="button"
                        className="secondary-pill-btn"
                        onClick={() => {
                          setShowServiceForm(true);
                          setSrvForm({
                            id: srv._id,
                            name: srv.name,
                            category: srv.category,
                            price: String(srv.price),
                            etaMinutes: String(srv.etaMinutes || 60),
                            description: srv.description,
                            image: srv.image || "",
                          });
                          activeModuleRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="secondary-pill-btn"
                        onClick={async () => {
                          try {
                            await toggleAdminService(srv._id);
                            await onRefreshAll();
                            onNotify("Service status updated.");
                          } catch (err) {
                            onNotify(
                              err instanceof Error ? err.message : "Could not update service status.",
                              true
                            );
                          }
                        }}
                      >
                        {srv.isActive ? "Pause" : "Activate"}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {/* ==================== TECHNICIANS MODULE ==================== */}
      {moduleName === "Technicians" && (
        <>
          <div className="admin-filter-bar">
            <div className="admin-filter-search">
              <Icon name="search" size={16} />
              <input
                aria-label="Search technicians"
                value={techQuery}
                onChange={(e) => setTechQuery(e.target.value)}
                placeholder="Search name, phone, city, or specialty..."
              />
            </div>
            <div className="filter-chips">
              {[
                ["all", `All (${providers.length})`],
                ["approved", `Approved (${providers.filter((p) => p.isApproved).length})`],
                ["pending", `Pending (${providers.filter((p) => !p.isApproved).length})`],
              ].map(([val, label]) => (
                <button
                  type="button"
                  key={val}
                  className={techFilter === val ? "active" : ""}
                  onClick={() => setTechFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {role === "admin" && showTechForm && (
            <form
              className="inline-form-card"
              onSubmit={handleCreateProvider}
              style={{ marginBottom: 14 }}
            >
              <h4>Verify Documents &amp; Create Technician Account</h4>
              <p style={{ margin: "0 0 8px", color: "var(--muted)", fontSize: 13 }}>
                Check original ID and skill proof submitted by the technician before creating their login.
              </p>
              <div className="inline-form-grid">
                <label>
                  Full name *
                  <input
                    value={provForm.name}
                    onChange={(e) =>
                      setProvForm((p) => ({ ...p, name: e.target.value }))
                    }
                    placeholder="e.g. Rajesh Kumar"
                    required
                  />
                </label>
                <label>
                  10-digit mobile *
                  <input
                    value={provForm.phone}
                    onChange={(e) =>
                      setProvForm((p) => ({
                        ...p,
                        phone: e.target.value.replace(/\D/g, "").slice(0, 10),
                      }))
                    }
                    placeholder="9876543210"
                    required
                  />
                </label>
              </div>
              <div className="inline-form-grid">
                <label>
                  Email *
                  <input
                    type="email"
                    value={provForm.email}
                    onChange={(e) =>
                      setProvForm((p) => ({ ...p, email: e.target.value }))
                    }
                    placeholder="technician@example.com"
                    required
                  />
                </label>
                <label>
                  Login password *
                  <input
                    type="password"
                    value={provForm.password}
                    onChange={(e) =>
                      setProvForm((p) => ({ ...p, password: e.target.value }))
                    }
                    placeholder="Minimum 6 characters"
                    minLength={6}
                    required
                  />
                </label>
              </div>
              <div className="inline-form-grid">
                <label>
                  Service city *
                  <input
                    value={provForm.city}
                    onChange={(e) =>
                      setProvForm((p) => ({ ...p, city: e.target.value }))
                    }
                    required
                  />
                </label>
                <label>
                  Experience (years)
                  <input
                    inputMode="numeric"
                    value={provForm.experienceYears}
                    onChange={(e) =>
                      setProvForm((p) => ({
                        ...p,
                        experienceYears: e.target.value.replace(/\D/g, ""),
                      }))
                    }
                  />
                </label>
              </div>
              <label>
                Service specialties *
                <input
                  value={provForm.skills}
                  onChange={(e) =>
                    setProvForm((p) => ({ ...p, skills: e.target.value }))
                  }
                  placeholder="AC Repair, Fridge, Washing Machine"
                  required
                />
              </label>

              <div className="inline-form-grid" style={{ marginTop: 4 }}>
                <label>
                  Aadhaar / Government ID number *
                  <input
                    value={provForm.aadhaarNumber}
                    onChange={(e) =>
                      setProvForm((p) => ({ ...p, aadhaarNumber: e.target.value }))
                    }
                    placeholder="12-digit Aadhaar or ID number"
                    required
                  />
                </label>
                <label>
                  PAN / License number (optional)
                  <input
                    value={provForm.panNumber}
                    onChange={(e) =>
                      setProvForm((p) => ({
                        ...p,
                        panNumber: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="ABCDE1234F"
                  />
                </label>
              </div>

              <div className="inline-form-grid">
                <label className="ui-file-drop">
                  <span>
                    {uploadingDoc === "id"
                      ? "Uploading ID proof..."
                      : provForm.idProofPublicId
                      ? "ID proof attached ✓ (click to replace)"
                      : "Upload ID proof photo or PDF"}
                  </span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    style={{ display: "none" }}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        setUploadingDoc("id");
                        const uploaded = await uploadAdminPrivateDocument(f, "id_proof");
                        setProvForm((p) => ({ ...p, idProofPublicId: uploaded.publicId }));
                        onNotify("ID proof stored securely!");
                      } catch (err) {
                        onNotify(
                          err instanceof Error ? err.message : "Could not upload document",
                          true
                        );
                      } finally {
                        setUploadingDoc("");
                      }
                    }}
                  />
                </label>
                <label className="ui-file-drop">
                  <span>
                    {uploadingDoc === "cert"
                      ? "Uploading certificate..."
                      : provForm.skillCertificatePublicId
                      ? "Skill certificate attached ✓ (replace)"
                      : "Upload trade certificate (optional)"}
                  </span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    style={{ display: "none" }}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        setUploadingDoc("cert");
                        const uploaded = await uploadAdminPrivateDocument(f, "certificate");
                        setProvForm((p) => ({
                          ...p,
                          skillCertificatePublicId: uploaded.publicId,
                        }));
                        onNotify("Certificate stored securely!");
                      } catch (err) {
                        onNotify(
                          err instanceof Error ? err.message : "Could not upload certificate",
                          true
                        );
                      } finally {
                        setUploadingDoc("");
                      }
                    }}
                  />
                </label>
              </div>

              <label>
                Verification notes
                <input
                  value={provForm.verificationNotes}
                  onChange={(e) =>
                    setProvForm((p) => ({ ...p, verificationNotes: e.target.value }))
                  }
                  placeholder="e.g. Original Aadhaar and police clearance verified in person"
                />
              </label>

              <button
                type="button"
                role="checkbox"
                aria-checked={provForm.documentsVerified}
                className="remember-toggle-btn"
                onClick={() =>
                  setProvForm((p) => ({
                    ...p,
                    documentsVerified: !p.documentsVerified,
                  }))
                }
                style={{ justifyContent: "flex-start", padding: "6px 0" }}
              >
                <span
                  className={
                    provForm.documentsVerified ? "remember-box checked" : "remember-box"
                  }
                >
                  {provForm.documentsVerified ? "✓" : ""}
                </span>
                <span style={{ color: "var(--ink)", fontWeight: 600 }}>
                  I have verified all technician documents and ID proof
                </span>
              </button>

              <Button type="submit" disabled={busy || uploadingDoc !== ""}>
                {busy ? "Creating verified account..." : "Verify documents & create account"}
              </Button>
            </form>
          )}

          {filteredProviders.length === 0 ? (
            <EmptyState
              icon="tools"
              title="No technicians found"
              description={
                role === "admin"
                  ? "Verify a technician's documents above to create their account."
                  : "Verified technicians added by Admin will appear here."
              }
            />
          ) : (
            <div className="admin-cards-grid">
              {filteredProviders.map((prov) => (
                <article
                  className="booking-card"
                  key={prov._id || prov.email}
                >
                  <div className="booking-top">
                    <div className="tech-avatar">{getInitials(prov.name)}</div>
                    <div>
                      <b>{prov.name}</b>
                      <small>
                        {prov.phone} · {prov.technicianProfile?.city || "Godda"}
                      </small>
                      <small>
                        Specialties:{" "}
                        {(prov.technicianProfile?.skills || []).join(", ") || "General"}
                      </small>
                      {(prov.technicianProfile?.aadhaarNumber ||
                        prov.technicianProfile?.documentsVerified ||
                        prov.technicianProfile?.hasDocument ||
                        prov.technicianProfile?.hasIdProof) && (
                        <small style={{ color: "var(--brand)" }}>
                          Documents verified
                          {prov.technicianProfile?.aadhaarNumber
                            ? ` · ID ending ${prov.technicianProfile.aadhaarNumber.slice(-4)}`
                            : ""}
                          {role === "admin" && prov._id && prov.technicianProfile?.hasIdProof && (
                            <>
                              {" · "}
                              <button
                                type="button"
                                className="link-inline-btn"
                                onClick={async () => {
                                  if (!prov._id) return;
                                  try {
                                    const res = await fetchProviderDocumentUrl(prov._id, "idProof");
                                    if (res.url) window.open(res.url, "_blank", "noopener,noreferrer");
                                  } catch (err) {
                                    onNotify(err instanceof Error ? err.message : "Unable to load ID", true);
                                  }
                                }}
                              >
                                View ID
                              </button>
                            </>
                          )}
                          {role === "admin" && prov._id && prov.technicianProfile?.hasSkillCertificate && (
                            <>
                              {" · "}
                              <button
                                type="button"
                                className="link-inline-btn"
                                onClick={async () => {
                                  if (!prov._id) return;
                                  try {
                                    const res = await fetchProviderDocumentUrl(prov._id, "certificate");
                                    if (res.url) window.open(res.url, "_blank", "noopener,noreferrer");
                                  } catch (err) {
                                    onNotify(err instanceof Error ? err.message : "Unable to load certificate", true);
                                  }
                                }}
                              >
                                Certificate
                              </button>
                            </>
                          )}
                          {role !== "admin" &&
                            (prov.technicianProfile?.hasIdProof || prov.technicianProfile?.hasSkillCertificate) && (
                              <> · Private doc on file (Admin preview)</>
                            )}
                        </small>
                      )}
                    </div>
                    <StatusPill tone={prov.isApproved ? "green" : "amber"}>
                      {prov.isApproved ? "Approved" : "Pending"}
                    </StatusPill>
                  </div>
                  {role === "admin" && (
                    <div className="action-row-inline">
                      <button
                        type="button"
                        className="secondary-pill-btn"
                        onClick={async () => {
                          if (!prov._id) return;
                          try {
                            await updateProviderApproval(prov._id, !prov.isApproved);
                            await onRefreshAll();
                            onNotify(
                              prov.isApproved
                                ? "Technician approval paused."
                                : "Technician verified and approved!"
                            );
                          } catch (err) {
                            onNotify(
                              err instanceof Error ? err.message : "Could not update approval.",
                              true
                            );
                          }
                        }}
                      >
                        {prov.isApproved ? "Pause approval" : "Approve technician"}
                      </button>
                      {prov._id && (
                        <button
                          type="button"
                          className="danger-pill-btn"
                          onClick={async () => {
                            try {
                              await updateUserBlockStatus(prov._id!, !prov.isBlocked);
                              await onRefreshAll();
                              onNotify(
                                prov.isBlocked ? "Account reactivated." : "Account suspended."
                              );
                            } catch (err) {
                              onNotify(
                                err instanceof Error ? err.message : "Could not update status.",
                                true
                              );
                            }
                          }}
                        >
                          {prov.isBlocked ? "Reactivate" : "Suspend"}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {role === "admin" && (
            <details className="inline-form-details">
              <summary>+ Add support desk agent</summary>
              <form className="inline-form-card" onSubmit={handleCreateSupport} style={{ marginTop: 10 }}>
                <div className="inline-form-grid">
                  <label>
                    Name *
                    <input
                      value={supForm.name}
                      onChange={(e) =>
                        setSupForm((p) => ({ ...p, name: e.target.value }))
                      }
                      required
                    />
                  </label>
                  <label>
                    10-digit mobile *
                    <input
                      value={supForm.phone}
                      onChange={(e) =>
                        setSupForm((p) => ({
                          ...p,
                          phone: e.target.value.replace(/\D/g, "").slice(0, 10),
                        }))
                      }
                      required
                    />
                  </label>
                </div>
                <div className="inline-form-grid">
                  <label>
                    Email (optional)
                    <input
                      type="email"
                      value={supForm.email}
                      onChange={(e) =>
                        setSupForm((p) => ({ ...p, email: e.target.value }))
                      }
                    />
                  </label>
                  <label>
                    Password *
                    <input
                      type="password"
                      value={supForm.password}
                      onChange={(e) =>
                        setSupForm((p) => ({ ...p, password: e.target.value }))
                      }
                      required
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  className="primary-pill-btn"
                  disabled={busy}
                >
                  Add support agent
                </button>
              </form>
            </details>
          )}
        </>
      )}

      {/* ==================== USERS MODULE ==================== */}
      {moduleName === "Users" && (
        <>
          <div className="admin-filter-bar">
            <div className="admin-filter-search">
              <Icon name="search" size={16} />
              <input
                aria-label="Search users"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search name, mobile, or email..."
              />
            </div>
            <div className="filter-chips">
              {[
                ["all", "All"],
                ["customer", "Customers"],
                ["technician", "Technicians"],
                ["support", "Support"],
              ].map(([val, label]) => (
                <button
                  type="button"
                  key={val}
                  className={userRoleFilter === val ? "active" : ""}
                  onClick={() => setUserRoleFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <DataTable
            rows={filteredUsers}
            rowKey={(u) => u._id || u.email}
            empty={
              <EmptyState
                icon="user"
                title="No users match this filter"
                description="Try clearing search or switching role tabs."
              />
            }
            columns={[
              {
                key: "user",
                header: "User",
                render: (u) => (
                  <div className="ui-user-cell">
                    <b style={{ display: "block" }}>{u.name}</b>
                    <small style={{ color: "var(--muted)" }} title={u.email}>
                      {u.email}
                    </small>
                  </div>
                ),
              },
              {
                key: "phone",
                header: "Mobile",
                render: (u) => <span>{u.phone || "—"}</span>,
              },
              {
                key: "role",
                header: "Role",
                render: (u) => (
                  <Badge tone="accent">
                    {u.role === "user" ? "Customer" : u.role}
                  </Badge>
                ),
              },
              {
                key: "status",
                header: "Status",
                render: (u) => (
                  <StatusPill tone={u.isBlocked ? "red" : "green"}>
                    {u.isBlocked ? "Suspended" : "Active"}
                  </StatusPill>
                ),
              },
              {
                key: "action",
                header: "Action",
                render: (u) =>
                  role === "admin" && u._id ? (
                    <Button
                      size="sm"
                      variant={u.isBlocked ? "secondary" : "danger"}
                      onClick={() =>
                        setConfirmAction({
                          title: u.isBlocked ? "Reactivate account?" : "Suspend account?",
                          message: u.isBlocked
                            ? `Allow ${u.name} (${u.email}) to access ServiGo again?`
                            : `Suspend ${u.name} (${u.email}) from signing in or booking?`,
                          confirmLabel: u.isBlocked ? "Reactivate" : "Suspend",
                          danger: !u.isBlocked,
                          run: async () => {
                            await updateUserBlockStatus(u._id!, !u.isBlocked);
                            await onRefreshAll();
                            onNotify(
                              u.isBlocked ? "Account reactivated." : "Account suspended."
                            );
                          },
                        })
                      }
                    >
                      {u.isBlocked ? "Reactivate" : "Suspend"}
                    </Button>
                  ) : (
                    <span>—</span>
                  ),
              },
            ]}
            mobileCard={(u) => (
              <div className="data-row user-data-row">
                <div>
                  <small>{u.role === "user" ? "CUSTOMER" : u.role.toUpperCase()}</small>
                  <b>{u.name}</b>
                  <span>
                    {u.phone} · {u.email}
                  </span>
                </div>
                <div className="data-row-actions">
                  <StatusPill tone={u.isBlocked ? "red" : "green"}>
                    {u.isBlocked ? "Suspended" : "Active"}
                  </StatusPill>
                  {role === "admin" && u._id && (
                    <Button
                      size="sm"
                      variant={u.isBlocked ? "secondary" : "danger"}
                      onClick={() =>
                        setConfirmAction({
                          title: u.isBlocked ? "Reactivate account?" : "Suspend account?",
                          message: u.isBlocked
                            ? `Allow ${u.name} (${u.email}) to access ServiGo again?`
                            : `Suspend ${u.name} (${u.email}) from signing in or booking?`,
                          confirmLabel: u.isBlocked ? "Reactivate" : "Suspend",
                          danger: !u.isBlocked,
                          run: async () => {
                            await updateUserBlockStatus(u._id!, !u.isBlocked);
                            await onRefreshAll();
                            onNotify(
                              u.isBlocked ? "Account reactivated." : "Account suspended."
                            );
                          },
                        })
                      }
                    >
                      {u.isBlocked ? "Reactivate" : "Suspend"}
                    </Button>
                  )}
                </div>
              </div>
            )}
          />
        </>
      )}

      {/* ==================== PRODUCTS MODULE (ADMIN) ==================== */}
      {moduleName === "Products" && (
        <>
          {(showProductForm || Boolean(prodForm.id)) && (
            <form className="inline-form-card" onSubmit={handleSaveProduct}>
              <h4>{prodForm.id ? "Edit part / product" : "Add product"}</h4>
              <label>
                Name *
                <input
                  value={prodForm.name}
                  onChange={(e) =>
                    setProdForm((p) => ({ ...p, name: e.target.value }))
                  }
                  required
                />
              </label>
              <div className="inline-form-grid">
                <label>
                  Price (₹) *
                  <input
                    type="number"
                    value={prodForm.price}
                    onChange={(e) =>
                      setProdForm((p) => ({ ...p, price: e.target.value }))
                    }
                    required
                  />
                </label>
                <label>
                  Stock
                  <input
                    type="number"
                    value={prodForm.stock}
                    onChange={(e) =>
                      setProdForm((p) => ({ ...p, stock: e.target.value }))
                    }
                  />
                </label>
              </div>
              <div className="inline-form-grid">
                <label>
                  Category *
                  <input
                    value={prodForm.category}
                    onChange={(e) =>
                      setProdForm((p) => ({ ...p, category: e.target.value }))
                    }
                    required
                  />
                </label>
                <label>
                  Image URL
                  <input
                    value={prodForm.image}
                    onChange={(e) =>
                      setProdForm((p) => ({ ...p, image: e.target.value }))
                    }
                  />
                </label>
              </div>
              <label>
                Description
                <textarea
                  value={prodForm.description}
                  onChange={(e) =>
                    setProdForm((p) => ({ ...p, description: e.target.value }))
                  }
                />
              </label>
              <div className="action-row-inline">
                <Button type="submit" loading={busy}>
                  {prodForm.id ? "Update product" : "Add product"}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setShowProductForm(false);
                    setProdForm({
                      id: "",
                      name: "",
                      price: "",
                      stock: "10",
                      category: "spare",
                      description: "",
                      image: "",
                      isFeatured: false,
                    });
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {products.length === 0 ? (
            <EmptyState
              icon="grid"
              title="No products in inventory"
              description="Add spare parts or accessories for quick dispatch."
            />
          ) : (
            products.map((prod) => (
              <article
                key={prod._id}
                className="booking-card"
                style={{ padding: 13 }}
              >
                <div className="booking-top">
                  <div className="appliance-icon">
                    <Icon name="grid" />
                  </div>
                  <div>
                    <b>{prod.name}</b>
                    <small>
                      ₹{prod.price} · Stock: {prod.stock} · {prod.category}
                    </small>
                  </div>
                </div>
                <div className="action-row-inline">
                  <button
                    type="button"
                    className="secondary-pill-btn"
                    onClick={() => {
                      setShowProductForm(true);
                      setProdForm({
                        id: prod._id,
                        name: prod.name,
                        price: String(prod.price),
                        stock: String(prod.stock),
                        category: prod.category,
                        description: prod.description || "",
                        image: prod.images?.[0] || "",
                        isFeatured: prod.isFeatured,
                      });
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="danger-pill-btn"
                    onClick={() =>
                      setConfirmAction({
                        title: "Delete product?",
                        message: `Permanently remove "${prod.name}" from parts inventory?`,
                        confirmLabel: "Delete",
                        danger: true,
                        run: async () => {
                          await deleteProduct(prod._id);
                          await onRefreshAll();
                          onNotify("Product deleted.");
                        },
                      })
                    }
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))
          )}
        </>
      )}

      {/* ==================== SUPPORT TICKETS MODULE (ADMIN) ==================== */}
      {moduleName === "Support tickets" && (
        <>
          <div className="filter-chips">
            {[
              ["", "All"],
              ["open", "Open"],
              ["in_progress", "In progress"],
              ["resolved", "Resolved"],
              ["closed", "Closed"],
            ].map(([val, label]) => (
              <button
                type="button"
                key={label}
                className={ticketFilter === val ? "active" : ""}
                onClick={() => {
                  setTicketFilter(val);
                  reloadAdminTickets(val);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {adminTickets.length === 0 ? (
            <EmptyState
              icon="ticket"
              title="No support tickets"
              description="Customer tickets matching this status will appear here."
            />
          ) : (
            adminTickets.map((tk) => (
              <article
                className="support-ticket-card"
                style={{ marginBottom: 10 }}
                key={tk._id}
              >
                <div>
                  <span className="priority-dot" />
                  <small>
                    #{tk._id.slice(-6).toUpperCase()} ·{" "}
                    {tk.priority.toUpperCase()} ·{" "}
                    {typeof tk.createdBy === "object"
                      ? tk.createdBy?.name
                      : "User"}
                  </small>
                  <StatusPill tone={statusToTone(tk.status)}>
                    {formatBookingStatus(tk.status)}
                  </StatusPill>
                </div>
                <h3>{tk.title}</h3>
                <p>{tk.description}</p>
                {tk.resolution && (
                  <div className="message-preview">
                    <div className="tech-avatar">AD</div>
                    <p>
                      <b>Resolution</b>
                      <br />
                      {tk.resolution}
                    </p>
                  </div>
                )}

                {resolvingTicket === tk._id ? (
                  <div className="inline-form-card" style={{ marginTop: 10 }}>
                    <textarea
                      value={resolutionNote}
                      onChange={(e) => setResolutionNote(e.target.value)}
                      placeholder="Write resolution note..."
                    />
                    <div className="action-row-inline">
                      {(
                        [
                          "in_progress",
                          "resolved",
                          "closed",
                        ] as TicketStatus[]
                      ).map((st) => (
                        <button
                          type="button"
                          key={st}
                          className="primary-pill-btn"
                          onClick={async () => {
                            try {
                              await updateTicketStatus(tk._id, {
                                status: st,
                                resolution: resolutionNote.trim() || undefined,
                              });
                              setResolvingTicket(null);
                              setResolutionNote("");
                              await reloadAdminTickets();
                              await onRefreshAll();
                              onNotify("Ticket updated.");
                            } catch (err) {
                              onNotify(
                                err instanceof Error
                                  ? err.message
                                  : "Update failed",
                                true
                              );
                            }
                          }}
                        >
                          Mark {formatBookingStatus(st)}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="secondary-pill-btn"
                        onClick={() => setResolvingTicket(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="reply-button"
                    style={{ marginTop: 10 }}
                    onClick={() => {
                      setResolvingTicket(tk._id);
                      setResolutionNote(tk.resolution || "");
                    }}
                  >
                    Update status / resolve <Icon name="arrow" size={15} />
                  </button>
                )}
              </article>
            ))
          )}
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title || ""}
        message={confirmAction?.message || ""}
        confirmLabel={confirmAction?.confirmLabel || "Confirm"}
        danger={confirmAction?.danger ?? true}
        busy={busy}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          if (!confirmAction) return;
          try {
            setBusy(true);
            await confirmAction.run();
            setConfirmAction(null);
          } catch (err) {
            onNotify(
              err instanceof Error ? err.message : "Action failed.",
              true
            );
          } finally {
            setBusy(false);
          }
        }}
      />
    </section>
  );
}

export function ReportsPage({
  analytics,
  bookings,
  onNotify,
}: {
  analytics: AdminAnalytics | null;
  bookings: BookingItem[];
  onNotify: (msg: string) => void;
}) {
  const [metric, setMetric] = useState("Revenue");

  const avgOrder = useMemo(() => {
    if (!bookings.length) return 0;
    const sum = bookings.reduce((s, b) => s + (b.price || 0), 0);
    return Math.round(sum / bookings.length);
  }, [bookings]);

  const statusBreakdown = useMemo(() => {
    const total = Math.max(1, bookings.length);
    const completed = bookings.filter((b) => b.status === "completed").length;
    const assigned = bookings.filter((b) => b.status === "assigned").length;
    const pending = bookings.filter((b) => b.status === "pending").length;
    const cancelled = bookings.filter((b) => b.status === "cancelled").length;
    const paidTotal = bookings
      .filter((b) => b.paymentStatus === "paid")
      .reduce((s, b) => s + (b.price || 0), 0);
    const pendingCashTotal = bookings
      .filter((b) => b.paymentStatus !== "paid" && b.status !== "cancelled")
      .reduce((s, b) => s + (b.price || 0), 0);
    const totalCashFlow = Math.max(1, paidTotal + pendingCashTotal);

    return {
      completed,
      assigned,
      pending,
      cancelled,
      completedPct: Math.round((completed / total) * 100),
      assignedPct: Math.round((assigned / total) * 100),
      pendingPct: Math.round((pending / total) * 100),
      cancelledPct: Math.round((cancelled / total) * 100),
      paidTotal,
      pendingCashTotal,
      paidPct: Math.round((paidTotal / totalCashFlow) * 100),
      duePct: Math.round((pendingCashTotal / totalCashFlow) * 100),
    };
  }, [bookings]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { count: number; rev: number }>();
    bookings.forEach((b) => {
      if (b.status === "cancelled") return;
      const key = getCategoryPreset(b.category || "other").name;
      const curr = map.get(key) || { count: 0, rev: 0 };
      map.set(key, { count: curr.count + 1, rev: curr.rev + (b.price || 0) });
    });
    const list = Array.from(map.entries()).map(([name, info]) => ({ name, ...info }));
    list.sort((a, b) => b.rev - a.rev);
    const maxRev = Math.max(1, ...list.map((c) => c.rev));
    return list.map((c) => ({ ...c, pct: Math.max(10, Math.round((c.rev / maxRev) * 100)) }));
  }, [bookings]);

  const completionRate = `${bookings.length ? statusBreakdown.completedPct : 0}%`;

  const downloadCsv = () => {
    const header = "Booking Ref,Service,Category,Customer,Date,Time,Price,Payment,Status\n";
    const rows = bookings
      .map((b) => {
        const cust =
          typeof b.user === "object" ? b.user?.name || "" : "";
        return [
          b._id,
          `"${b.serviceName}"`,
          b.category,
          `"${cust}"`,
          b.date,
          b.time || "",
          b.price,
          b.paymentMethod,
          b.status,
        ].join(",");
      })
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `servigo-bookings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify("Bookings CSV downloaded!");
  };

  return (
    <section className="page-section reports-page">
      <div className="page-heading">
        <span className="kicker">INSIGHTS</span>
        <h2>Business reports.</h2>
        <p>Live performance across bookings, paid revenue, and category demand.</p>
      </div>

      <div className="report-tabs">
        {["Revenue", "Bookings", "Quality"].map((item) => (
          <button
            type="button"
            className={metric === item ? "active" : ""}
            onClick={() => setMetric(item)}
            key={item}
          >
            {item}
          </button>
        ))}
      </div>

      <article className="report-chart" style={{ minHeight: "auto", paddingBottom: 20 }}>
        <div>
          <span>LIVE {metric.toUpperCase()}</span>
          <h3>
            {metric === "Revenue"
              ? `₹${(analytics?.totalRevenue || 0).toLocaleString("en-IN")}`
              : metric === "Bookings"
              ? String(analytics?.totalBookings ?? bookings.length)
              : completionRate}
          </h3>
          <p>
            {metric === "Revenue" ? (
              <>
                <b>₹{statusBreakdown.paidTotal.toLocaleString("en-IN")} settled</b> · ₹
                {statusBreakdown.pendingCashTotal.toLocaleString("en-IN")} due on visit
              </>
            ) : metric === "Bookings" ? (
              <>
                <b>{statusBreakdown.completed} completed</b> · {statusBreakdown.assigned} in progress ·{" "}
                {statusBreakdown.pending} pending
              </>
            ) : (
              <>
                <b>{analytics?.totalTechnicians || 0} technicians</b> ·{" "}
                {analytics?.totalServices || 0} active services
              </>
            )}
          </p>
        </div>

        <div className="report-pipeline-bar" aria-label="Booking distribution">
          {metric === "Revenue" ? (
            <>
              <span style={{ width: `${statusBreakdown.paidPct}%`, background: "#d9f14d" }} />
              <span style={{ width: `${statusBreakdown.duePct}%`, background: "#7dc7ae" }} />
            </>
          ) : (
            <>
              <span style={{ width: `${statusBreakdown.completedPct}%`, background: "#d9f14d" }} />
              <span style={{ width: `${statusBreakdown.assignedPct}%`, background: "#68d3b3" }} />
              <span style={{ width: `${statusBreakdown.pendingPct}%`, background: "#f7c46c" }} />
              <span style={{ width: `${statusBreakdown.cancelledPct}%`, background: "#ef7a72" }} />
            </>
          )}
        </div>

        <div className="report-legend-grid">
          {metric === "Revenue" ? (
            <>
              <span className="report-legend-item">
                <i style={{ background: "#d9f14d" }} /> Settled ({statusBreakdown.paidPct}%)
              </span>
              <span className="report-legend-item">
                <i style={{ background: "#7dc7ae" }} /> Pending cash ({statusBreakdown.duePct}%)
              </span>
            </>
          ) : (
            <>
              <span className="report-legend-item">
                <i style={{ background: "#d9f14d" }} /> Completed ({statusBreakdown.completed})
              </span>
              <span className="report-legend-item">
                <i style={{ background: "#68d3b3" }} /> Assigned ({statusBreakdown.assigned})
              </span>
              <span className="report-legend-item">
                <i style={{ background: "#f7c46c" }} /> Pending ({statusBreakdown.pending})
              </span>
              <span className="report-legend-item">
                <i style={{ background: "#ef7a72" }} /> Cancelled ({statusBreakdown.cancelled})
              </span>
            </>
          )}
        </div>
      </article>

      {categoryBreakdown.length > 0 && (
        <div className="report-breakdown-card">
          <h4>Revenue &amp; orders by appliance category</h4>
          {categoryBreakdown.map((cat) => (
            <div className="performance-row" key={cat.name}>
              <div>
                <b>
                  {cat.name} ({cat.count} {cat.count === 1 ? "order" : "orders"})
                </b>
                <span>₹{cat.rev.toLocaleString("en-IN")}</span>
              </div>
              <div>
                <i style={{ width: `${cat.pct}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="insight-grid">
        <div>
          <span>Avg. order</span>
          <b>₹{avgOrder}</b>
          <small>Across {bookings.length} orders</small>
        </div>
        <div>
          <span>Completion</span>
          <b>{completionRate}</b>
          <small>{analytics?.completedBookings || 0} finished</small>
        </div>
        <div>
          <span>Customers</span>
          <b>{analytics?.totalCustomers || 0}</b>
          <small>Registered users</small>
        </div>
        <div>
          <span>Technicians</span>
          <b>{analytics?.totalTechnicians || 0}</b>
          <small>{analytics?.pendingProviders || 0} pending review</small>
        </div>
      </div>

      <div className="section-title workspace-title">
        <div>
          <span className="kicker">EXPORT</span>
          <h3>Download report</h3>
        </div>
      </div>
      <div className="report-downloads">
        <button type="button" onClick={downloadCsv}>
          <span>
            <Icon name="wallet" />
          </span>
          <div>
            <b>Bookings & revenue export</b>
            <small>Download Bookings Report (CSV)</small>
          </div>
          <Icon name="arrow" size={17} />
        </button>
      </div>
    </section>
  );
}
