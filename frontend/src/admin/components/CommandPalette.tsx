import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "../../components/Icons";
import type {
  AuthUser,
  BookingItem,
  ProductItem,
  ServiceItem,
  TicketItem,
} from "../../types";
import { adminApi } from "../services/adminApiClient";
import type { AdminNavParams, AdminRoute } from "../types";
import { formatDisplayDate, formatINRFull } from "../utils/format";
import { getStaffCapabilities, type StaffCapabilities } from "../../shared/config/capabilities";

interface PaletteItem {
  id: string;
  group: "Quick Actions" | "Navigate" | "Bookings" | "Customers" | "Technicians" | "Services" | "Products" | "Tickets";
  label: string;
  sublabel: string;
  icon: IconName;
  route: AdminRoute;
  params?: AdminNavParams;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (route: AdminRoute, params?: AdminNavParams) => void;
  capabilities?: StaffCapabilities;
  bookings: BookingItem[];
  users: AuthUser[];
  providers: AuthUser[];
  services: ServiceItem[];
  products: ProductItem[];
  tickets: TicketItem[];
}

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  capabilities = getStaffCapabilities("admin"),
  bookings,
  users,
  providers,
  services,
  products,
  tickets,
}: CommandPaletteProps) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [remoteItems, setRemoteItems] = useState<PaletteItem[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) onClose();
      }
    };
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIdx(0);
      setRemoteItems([]);
      return;
    }
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  // Debounced server-side global search via /api/admin/search?q= (admin only)
  useEffect(() => {
    const trimmed = query.trim();
    if (!open || !capabilities.canGlobalSearchCatalog || trimmed.length < 2) {
      setRemoteItems([]);
      setSearchingRemote(false);
      return;
    }

    const ac = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchingRemote(true);
      try {
        const res = await adminApi.searchAll(trimmed, ac.signal);
        const mapped: PaletteItem[] = [
          ...res.bookings.map((b) => ({
            id: `bk-${b._id}`,
            group: "Bookings" as const,
            label: `${b.serviceName} · ${typeof b.user === "object" ? b.user?.name || "Customer" : "Customer"}`,
            sublabel: `#${b._id.slice(-6).toUpperCase()} · ${formatDisplayDate(b.date)} · ${formatINRFull(b.price)} · ${b.status}`,
            icon: "calendar" as const,
            route: "bookings" as const,
            params: { id: b._id, search: trimmed },
          })),
          ...res.customers.map((c) => ({
            id: `cust-${c._id || c.email}`,
            group: "Customers" as const,
            label: c.name,
            sublabel: `${c.phone || ""} · ${c.email}`,
            icon: "user" as const,
            route: "customers" as const,
            params: { id: c._id, search: c.phone || c.email },
          })),
          ...res.technicians.map((t) => ({
            id: `tech-${t._id || t.email}`,
            group: "Technicians" as const,
            label: t.name,
            sublabel: `${t.technicianProfile?.city || "Local"} · ${(t.technicianProfile?.skills || []).slice(0, 3).join(", ")}`,
            icon: "tools" as const,
            route: "technicians" as const,
            params: { id: t._id, search: t.name },
          })),
          ...res.services.map((s) => ({
            id: `srv-${s._id}`,
            group: "Services" as const,
            label: s.name,
            sublabel: `${s.category.toUpperCase()} · ${formatINRFull(s.price)}`,
            icon: "grid" as const,
            route: "services" as const,
            params: { search: s.name },
          })),
          ...res.tickets.map((tk) => ({
            id: `tk-${tk._id}`,
            group: "Tickets" as const,
            label: tk.title,
            sublabel: `#${tk._id.slice(-6).toUpperCase()} · ${tk.priority.toUpperCase()} · ${tk.status}`,
            icon: "ticket" as const,
            route: "tickets" as const,
            params: { id: tk._id },
          })),
        ];
        if (!ac.signal.aborted) {
          setRemoteItems(mapped);
        }
      } catch {
        // Fallback silently to local matches when offline or aborted
      } finally {
        if (!ac.signal.aborted) {
          setSearchingRemote(false);
        }
      }
    }, 240);

    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
  }, [open, query, capabilities.canGlobalSearchCatalog]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const quickActions: PaletteItem[] = [
      {
        id: "qa-phone-booking",
        group: "Quick Actions",
        label: "New phone booking",
        sublabel: "Book a repair for a customer on call",
        icon: "phone",
        route: "phone-booking",
      },
      ...(capabilities.canManageServices
        ? [
            {
              id: "qa-add-service",
              group: "Quick Actions" as const,
              label: "Add service",
              sublabel: "Create a new appliance service listing",
              icon: "plus" as const,
              route: "services" as const,
              params: { action: "new" },
            },
          ]
        : []),
      ...(capabilities.canManageProducts
        ? [
            {
              id: "qa-add-product",
              group: "Quick Actions" as const,
              label: "Add product",
              sublabel: "Add spare parts to inventory",
              icon: "plus" as const,
              route: "products" as const,
              params: { action: "new" },
            },
          ]
        : []),
      ...(capabilities.canManageTechnicians
        ? [
            {
              id: "qa-verify-tech",
              group: "Quick Actions" as const,
              label: "Verify & add technician",
              sublabel: "Verify ID documents and onboard a technician",
              icon: "shield" as const,
              route: "technicians" as const,
              params: { action: "new" },
            },
          ]
        : []),
    ];

    const navRoutes: PaletteItem[] = [
      ...(capabilities.canViewDashboard
        ? [
            {
              id: "nav-dash",
              group: "Navigate" as const,
              label: "Dashboard overview",
              sublabel: "Revenue, KPIs & today's dispatch",
              icon: "home" as const,
              route: "dashboard" as const,
            },
          ]
        : []),
      { id: "nav-book", group: "Navigate", label: "Bookings", sublabel: "Table, Kanban board & calendar", icon: "calendar", route: "bookings" },
      ...(capabilities.canViewCatalog
        ? [
            { id: "nav-srv", group: "Navigate" as const, label: "Services catalog", sublabel: `${services.length} services configured`, icon: "grid" as const, route: "services" as const },
            { id: "nav-prd", group: "Navigate" as const, label: "Products & spares", sublabel: `${products.length} inventory items`, icon: "wallet" as const, route: "products" as const },
          ]
        : []),
      { id: "nav-tech", group: "Navigate", label: "Technicians", sublabel: `${providers.length} technicians`, icon: "tools", route: "technicians" },
      { id: "nav-cust", group: "Navigate", label: "Customers & history", sublabel: "Customer profiles & order history", icon: "user", route: "customers" },
      ...(capabilities.canManageStaff
        ? [{ id: "nav-staff", group: "Navigate" as const, label: "Support staff", sublabel: "Manage support desk agents", icon: "headset" as const, route: "staff" as const }]
        : []),
      { id: "nav-tkt", group: "Navigate", label: "Support tickets", sublabel: `${tickets.length} tickets`, icon: "ticket", route: "tickets" },
      ...(capabilities.canViewReports
        ? [{ id: "nav-rep", group: "Navigate" as const, label: "Reports & exports", sublabel: "Deep-dive analytics & CSV exports", icon: "arrow" as const, route: "reports" as const }]
        : []),
    ];

    const bookingItems: PaletteItem[] = bookings.slice(0, 40).map((b) => {
      const custName = typeof b.user === "object" ? b.user?.name || "Customer" : "Customer";
      return {
        id: `bk-${b._id}`,
        group: "Bookings",
        label: `${b.serviceName} · ${custName}`,
        sublabel: `#${b._id.slice(-6).toUpperCase()} · ${formatDisplayDate(b.date)} · ${formatINRFull(b.price)} · ${b.status}`,
        icon: "calendar",
        route: "bookings",
        params: { id: b._id, search: b._id.slice(-6) },
      };
    });

    const customerItems: PaletteItem[] = users
      .filter((u) => u.role === "customer" || u.role === "user")
      .slice(0, 40)
      .map((u) => ({
        id: `cust-${u._id || u.email}`,
        group: "Customers",
        label: u.name,
        sublabel: `${u.phone || ""} · ${u.email}`,
        icon: "user",
        route: "customers",
        params: { id: u._id, search: u.phone || u.email },
      }));

    const techItems: PaletteItem[] = providers.slice(0, 30).map((t) => ({
      id: `tech-${t._id || t.email}`,
      group: "Technicians",
      label: t.name,
      sublabel: `${t.technicianProfile?.city || "Local"} · ${(t.technicianProfile?.skills || []).slice(0, 3).join(", ")}`,
      icon: "tools",
      route: "technicians",
      params: { id: t._id, search: t.name },
    }));

    const serviceItems: PaletteItem[] = capabilities.canViewCatalog
      ? services.slice(0, 40).map((s) => ({
          id: `srv-${s._id}`,
          group: "Services" as const,
          label: s.name,
          sublabel: `${s.category.toUpperCase()} · ${formatINRFull(s.price)}`,
          icon: "grid" as const,
          route: "services" as const,
          params: { search: s.name },
        }))
      : [];

    const ticketItems: PaletteItem[] = tickets.slice(0, 30).map((tk) => ({
      id: `tk-${tk._id}`,
      group: "Tickets",
      label: tk.title,
      sublabel: `#${tk._id.slice(-6).toUpperCase()} · ${tk.priority.toUpperCase()} · ${tk.status}`,
      icon: "ticket",
      route: "tickets",
      params: { id: tk._id },
    }));

    return [
      ...quickActions,
      ...navRoutes,
      ...bookingItems,
      ...customerItems,
      ...techItems,
      ...serviceItems,
      ...ticketItems,
    ];
  }, [bookings, users, providers, services, products.length, tickets, capabilities]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return allItems.filter(
        (i) => i.group === "Quick Actions" || i.group === "Navigate"
      );
    }
    const localMatches = allItems.filter((i) =>
      `${i.label} ${i.sublabel} ${i.group}`.toLowerCase().includes(q)
    );
    const seen = new Set<string>();
    const merged: PaletteItem[] = [];
    for (const item of [...remoteItems, ...localMatches]) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged.slice(0, 26);
  }, [allItems, remoteItems, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const selectItem = (item: PaletteItem) => {
    onNavigate(item.route, item.params);
    onClose();
  };

  return (
    <div
      className="adm-palette-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="adm-palette-box"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIdx((i) => Math.min(Math.max(0, results.length - 1), i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIdx((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter" && results[activeIdx]) {
            e.preventDefault();
            selectItem(results[activeIdx]);
          }
        }}
      >
        <div className="adm-palette-input-row">
          <Icon name="search" size={18} />
          <input
            ref={inputRef}
            id={titleId}
            className="adm-inner-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bookings, customers, technicians, services, or run action..."
            aria-label="Global admin search"
          />
          <button
            type="button"
            className="adm-kbd-esc"
            onClick={onClose}
            aria-label="Close command palette"
          >
            Esc
          </button>
        </div>

        <div className="adm-palette-list" role="listbox">
          {searchingRemote && (
            <div className="adm-palette-group">Syncing search results...</div>
          )}
          {results.length === 0 ? (
            <div className="adm-palette-empty">
              No matching records or commands for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            results.map((item, idx) => {
              const prevGroup = idx > 0 ? results[idx - 1].group : "";
              const showGroup = item.group !== prevGroup;
              return (
                <div key={item.id}>
                  {showGroup && (
                    <div className="adm-palette-group">{item.group}</div>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={idx === activeIdx}
                    className={`adm-palette-item ${idx === activeIdx ? "is-active" : ""}`}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => selectItem(item)}
                  >
                    <span className="adm-palette-icon">
                      <Icon name={item.icon} size={16} />
                    </span>
                    <span className="adm-palette-copy">
                      <b>{item.label}</b>
                      <small>{item.sublabel}</small>
                    </span>
                    <span className="adm-palette-jump">Jump</span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
