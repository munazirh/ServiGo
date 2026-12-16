import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from "@tanstack/react-table";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { ConfirmDialog } from "../../components/ui";
import {
  assignTechnicianToBooking,
  updateAdminBookingStatus,
  verifyAdminBookingPayment,
} from "../../shared/services/api";
import type { AuthUser, BookingItem, ProductItem, ServiceItem } from "../../types";
import { formatBookingStatus, getInitials } from "../../utils/catalog";
import { AdminPageHeader } from "../components/AdminShell";
import { BookingDrawerPaymentsPanel } from "../components/BookingDrawerPaymentsPanel";
import { Drawer } from "../components/Drawer";
import { AdminEmptyCard } from "../components/ErrorBoundary";
import {
  Combobox,
  type ComboboxOption,
  SearchField,
  SelectInput,
  TextareaInput,
} from "../components/FormControls";
import { adminApi } from "../services/adminApiClient";
import type {
  AdminNavParams,
  AdminRoute,
  BookingViewMode,
  DateRangeState,
} from "../types";
import {
  copyTextToClipboard,
  exportRowsToCsv,
  formatAbsoluteTime,
  formatDisplayDate,
  formatINRFull,
  formatRelativeTime,
  isWithinWindow,
  parseItemDate,
  resolveDateWindow,
} from "../utils/format";

interface BookingsScreenProps {
  bookings: BookingItem[];
  providers: AuthUser[];
  services?: ServiceItem[];
  products?: ProductItem[];
  dateRange: DateRangeState;
  params: AdminNavParams;
  onNavigate: (route: AdminRoute, params?: AdminNavParams) => void;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type BookingStatus = BookingItem["status"];
const STATUS_LIST: BookingStatus[] = [
  "pending",
  "assigned",
  "completed",
  "cancelled",
];

function getCustomerInfo(b: BookingItem): { name: string; phone: string; email: string } {
  const userObj = typeof b.user === "object" && b.user ? b.user : null;
  return {
    name: b.address?.fullName || userObj?.name || "Walk-in / Caller",
    phone: b.address?.phone || userObj?.phone || "",
    email: userObj?.email || "",
  };
}

function getFullAddress(b: BookingItem): string {
  const addr = b.address;
  if (!addr) return b.location || "No address";
  const parts = [
    addr.addressLine1,
    addr.addressLine2,
    addr.landmark ? `Near ${addr.landmark}` : "",
    addr.city,
    addr.state,
    addr.pincode,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : b.location || "No address";
}

function getBookingMapsUrl(b: BookingItem): string {
  if (typeof b.address?.latitude === "number" && typeof b.address?.longitude === "number") {
    return `https://www.google.com/maps?q=${b.address.latitude},${b.address.longitude}`;
  }
  if (b.address?.googleMapsLink) return b.address.googleMapsLink;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(getFullAddress(b))}`;
}

const columnHelper = createColumnHelper<BookingItem>();

export function BookingsScreen({
  bookings,
  providers,
  services = [],
  products = [],
  dateRange,
  params,
  onNavigate,
  onRefresh,
  onNotify,
}: BookingsScreenProps) {
  const [completeOverrideTarget, setCompleteOverrideTarget] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [overrideReasonDraft, setOverrideReasonDraft] = useState("");
  const [viewMode, setViewMode] = useState<BookingViewMode>("table");
  const [statusFilter, setStatusFilter] = useState<string>(params.status || "all");
  const [search, setSearch] = useState<string>(params.search || "");
  const [techFilter, setTechFilter] = useState<string>("all");
  const [respectWindow, setRespectWindow] = useState<boolean>(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [drawerBookingId, setDrawerBookingId] = useState<string | null>(params.id || null);
  const [bulkTechId, setBulkTechId] = useState<string>("");
  const [persistedNotes, setPersistedNotes] = useState<Record<string, string>>({});
  const [sessionNotes, setSessionNotes] = useState<Record<string, string>>({});
  const [savingNote, setSavingNote] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<boolean>(false);
  const [dragBookingId, setDragBookingId] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<{
    ids: string[];
    title: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (params.status) setStatusFilter(params.status);
  }, [params.status]);

  useEffect(() => {
    if (params.search !== undefined) setSearch(params.search);
  }, [params.search]);

  useEffect(() => {
    if (params.id) setDrawerBookingId(params.id);
  }, [params.id]);

  const windowInfo = useMemo(() => resolveDateWindow(dateRange), [dateRange]);
  const approvedTechs = useMemo(
    () =>
      providers.filter(
        (p) => p.isApproved !== false && p.isBlocked !== true && Boolean(p._id || p.id)
      ),
    [providers]
  );

  // Scoped base list before status filter (for accurate chip counts)
  const scopedBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (respectWindow) {
        const d = parseItemDate(b.date, b.createdAt);
        if (!isWithinWindow(d, windowInfo.currentStart, windowInfo.currentEnd)) {
          return false;
        }
      }
      if (techFilter !== "all") {
        if (techFilter === "unassigned" && b.technician?._id) return false;
        if (techFilter !== "unassigned" && b.technician?._id !== techFilter) {
          return false;
        }
      }
      if (!q) return true;
      const cust = getCustomerInfo(b);
      const hay = [
        b._id,
        b.serviceName,
        b.category,
        b.location,
        cust.name,
        cust.phone,
        b.technician?.name || "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [bookings, respectWindow, windowInfo, techFilter, search]);

  const statusCounts = useMemo(() => {
    return {
      all: scopedBookings.length,
      pending: scopedBookings.filter((b) => b.status === "pending").length,
      assigned: scopedBookings.filter((b) => b.status === "assigned").length,
      completed: scopedBookings.filter((b) => b.status === "completed").length,
      cancelled: scopedBookings.filter((b) => b.status === "cancelled").length,
    };
  }, [scopedBookings]);

  const filteredBookings = useMemo(() => {
    if (statusFilter === "all") return scopedBookings;
    return scopedBookings.filter((b) => b.status === statusFilter);
  }, [scopedBookings, statusFilter]);

  const drawerBooking = useMemo(
    () => bookings.find((b) => b._id === drawerBookingId) || null,
    [bookings, drawerBookingId]
  );

  // Hydrate persisted internal notes from backend /api/admin/bookings/:id when opening drawer
  useEffect(() => {
    if (!drawerBookingId) return;
    const ac = new AbortController();
    adminApi
      .getBookingDetail(drawerBookingId, ac.signal)
      .then((res) => {
        const noteVal = res.booking?.internalNotes || "";
        if (!ac.signal.aborted) {
          setPersistedNotes((prev) => ({ ...prev, [drawerBookingId]: noteVal }));
          setSessionNotes((prev) =>
            prev[drawerBookingId] === undefined
              ? { ...prev, [drawerBookingId]: noteVal }
              : prev
          );
        }
      })
      .catch(() => {
        // Offline or mock route graceful fallback
      });
    return () => ac.abort();
  }, [drawerBookingId]);

  const techComboOptions = useMemo<ComboboxOption[]>(
    () =>
      approvedTechs.map((t) => {
        const tid = t._id || t.id || "";
        const availVals = Object.values(t.technicianProfile?.availability || {});
        const online = availVals.length === 0 || availVals.some(Boolean);
        const skills = (t.technicianProfile?.skills || []).slice(0, 3).join(", ");
        return {
          value: tid,
          label: `${t.name} (${online ? "Available" : "Busy"})`,
          sublabel: `${t.technicianProfile?.city || "Local"}${skills ? ` · ${skills}` : ""}`,
          keywords: `${t.name} ${t.phone || ""} ${skills} ${t.technicianProfile?.city || ""}`,
        };
      }),
    [approvedTechs]
  );

  const selectedList = useMemo(
    () => filteredBookings.filter((b) => selectedIds[b._id]),
    [filteredBookings, selectedIds]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleSelectAllVisible = (rows: BookingItem[]) => {
    const allChecked = rows.length > 0 && rows.every((r) => selectedIds[r._id]);
    if (allChecked) {
      const next = { ...selectedIds };
      rows.forEach((r) => delete next[r._id]);
      setSelectedIds(next);
    } else {
      const next = { ...selectedIds };
      rows.forEach((r) => {
        next[r._id] = true;
      });
      setSelectedIds(next);
    }
  };

  const handleAssignTech = async (bookingId: string, technicianId: string) => {
    if (!technicianId) return;
    setBusyAction(true);
    try {
      await assignTechnicianToBooking(bookingId, technicianId);
      onNotify("Technician assigned successfully.");
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Unable to assign technician",
        true
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleStatusChange = async (ids: string[], nextStatus: BookingStatus) => {
    setBusyAction(true);
    try {
      if (ids.length > 1) {
        const res = await adminApi.bulkUpdateBookings({
          ids,
          action: "status",
          status: nextStatus,
        });
        onNotify(
          `Updated ${res.succeeded} of ${res.processed} bookings to ${formatBookingStatus(nextStatus)}.`
        );
      } else {
        await updateAdminBookingStatus(ids[0], nextStatus);
        onNotify(`Booking marked ${formatBookingStatus(nextStatus)}.`);
      }
      setSelectedIds({});
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update booking status";
      if (ids.length === 1 && nextStatus === "completed" && msg.toLowerCase().includes("overridereason")) {
        setCompleteOverrideTarget({ id: ids[0], message: msg });
        setOverrideReasonDraft("");
      } else {
        onNotify(msg, true);
      }
    } finally {
      setBusyAction(false);
      setConfirmCancel(null);
    }
  };

  const requestStatusChange = (ids: string[], nextStatus: BookingStatus) => {
    if (ids.length === 0) return;
    if (nextStatus === "cancelled") {
      setConfirmCancel({
        ids,
        title:
          ids.length > 1
            ? `Cancel ${ids.length} selected bookings?`
            : "Cancel this booking?",
        message:
          "Cancelled bookings move out of the active fulfillment queue. You can still inspect their record later.",
      });
      return;
    }
    void handleStatusChange(ids, nextStatus);
  };

  const handleBulkAssign = async () => {
    if (!bulkTechId || selectedList.length === 0) return;
    setBusyAction(true);
    try {
      const ids = selectedList.map((b) => b._id);
      const res = await adminApi.bulkUpdateBookings({
        ids,
        action: "assign",
        technicianId: bulkTechId,
      });
      onNotify(`Assigned technician to ${res.succeeded} of ${res.processed} bookings.`);
      setSelectedIds({});
      setBulkTechId("");
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Bulk assign failed",
        true
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveBookingNote = async (bookingId: string) => {
    const nextNote = sessionNotes[bookingId] ?? "";
    setSavingNote(true);
    try {
      await adminApi.saveBookingNotes(bookingId, nextNote);
      setPersistedNotes((prev) => ({ ...prev, [bookingId]: nextNote }));
      onNotify("Dispatcher note saved.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to save dispatcher note",
        true
      );
    } finally {
      setSavingNote(false);
    }
  };

  const handleExportBookings = (rows: BookingItem[], filename: string) => {
    exportRowsToCsv(
      filename,
      [
        "Booking ID",
        "Service",
        "Category",
        "Customer",
        "Phone",
        "Location",
        "Date",
        "Time",
        "Technician",
        "Payment",
        "Price (INR)",
        "Status",
      ],
      rows.map((b) => {
        const cust = getCustomerInfo(b);
        return [
          b._id,
          b.serviceName,
          b.category,
          cust.name,
          cust.phone,
          b.location || "",
          formatDisplayDate(b.date),
          b.time || "",
          b.technician?.name || "Unassigned",
          `${b.paymentMethod.toUpperCase()} (${b.paymentStatus})`,
          b.price,
          b.status,
        ];
      })
    );
    onNotify(`Exported ${rows.length} booking rows to CSV.`);
  };

  const columns = useMemo(
    () => [
      columnHelper.display({
        id: "select",
        header: ({ table }) => {
          const visible = table.getRowModel().rows.map((r) => r.original);
          const allChecked =
            visible.length > 0 && visible.every((r) => selectedIds[r._id]);
          return (
            <input
              type="checkbox"
              className="adm-checkbox"
              aria-label="Select all visible bookings"
              checked={allChecked}
              onChange={() => toggleSelectAllVisible(visible)}
            />
          );
        },
        cell: ({ row }) => (
          <input
            type="checkbox"
            className="adm-checkbox"
            aria-label={`Select booking ${row.original.serviceName}`}
            checked={Boolean(selectedIds[row.original._id])}
            onClick={(e) => e.stopPropagation()}
            onChange={() => toggleSelect(row.original._id)}
          />
        ),
      }),
      columnHelper.accessor("serviceName", {
        header: "Booking",
        cell: (info) => {
          const b = info.row.original;
          return (
            <div className="adm-cell-main">
              <b>{b.serviceName}</b>
              <small className="tnum">
                #{b._id.slice(-6).toUpperCase()} · {b.category}
              </small>
            </div>
          );
        },
      }),
      columnHelper.accessor((row) => getCustomerInfo(row).name, {
        id: "customer",
        header: "Customer",
        cell: (info) => {
          const cust = getCustomerInfo(info.row.original);
          return (
            <div className="adm-cell-main">
              <span>{cust.name}</span>
              <small className="tnum">{cust.phone || info.row.original.location}</small>
            </div>
          );
        },
      }),
      columnHelper.accessor("date", {
        header: "Schedule",
        cell: (info) => {
          const b = info.row.original;
          return (
            <div className="adm-cell-main tnum">
              <span>{formatDisplayDate(b.date)}</span>
              <small>{b.time || "Slot flexible"}</small>
            </div>
          );
        },
      }),
      columnHelper.accessor((row) => row.technician?.name || "", {
        id: "technician",
        header: "Technician",
        cell: (info) => {
          const tech = info.row.original.technician;
          return tech?.name ? (
            <span className="adm-chip-subtle">{tech.name}</span>
          ) : (
            <span className="adm-chip-warn">Unassigned</span>
          );
        },
      }),
      columnHelper.accessor("price", {
        header: "Amount",
        cell: (info) => {
          const b = info.row.original;
          return (
            <div className="adm-cell-main tnum">
              <b>{formatINRFull(b.price || 0)}</b>
              <small>{b.razorpayOrderId ? `Razorpay · ${(b.razorpayMethod || b.paymentMethod).toUpperCase()}` : b.paymentMethod.toUpperCase()}</small>
            </div>
          );
        },
      }),
      columnHelper.accessor("status", {
        header: "Status",
        cell: (info) => (
          <span className={`adm-status-pill st-${info.getValue()}`}>
            {formatBookingStatus(info.getValue())}
          </span>
        ),
      }),
    ],
    [selectedIds]
  );

  const table = useReactTable({
    data: filteredBookings,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 20 } },
  });

  // Group bookings by date for Calendar view
  const calendarGroups = useMemo(() => {
    const map = new Map<string, BookingItem[]>();
    for (const b of filteredBookings) {
      const key = String(b.date || "Unscheduled").slice(0, 10);
      const list = map.get(key) || [];
      list.push(b);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [filteredBookings]);

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Bookings & Dispatch"
        description={`${filteredBookings.length} matching orders across table, Kanban dispatch board, and calendar views.`}
        actions={
          <>
            <button
              type="button"
              className="adm-secondary-btn"
              onClick={async () => {
                try {
                  const qs = new URLSearchParams();
                  if (statusFilter !== "all") qs.set("status", statusFilter);
                  if (techFilter !== "all") qs.set("technicianId", techFilter);
                  if (search.trim()) qs.set("search", search.trim());
                  await adminApi.downloadExportCsv(
                    `/admin/bookings/export?${qs.toString()}`,
                    "servigo-bookings.csv"
                  );
                  onNotify("Bookings CSV downloaded.");
                } catch {
                  handleExportBookings(filteredBookings, "servigo-bookings.csv");
                }
              }}
            >
              Export CSV
            </button>
            <button
              type="button"
              className="adm-primary-btn"
              onClick={() => onNavigate("phone-booking")}
            >
              <Icon name="plus" size={15} />
              <span>New phone booking</span>
            </button>
          </>
        }
      />

      {/* Toolbar: Views + Search + Technician Filter + Window Toggle */}
      <section className="adm-toolbar-card">
        <div className="adm-view-tabs" role="tablist" aria-label="Booking display mode">
          {(["table", "board", "calendar"] as BookingViewMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={viewMode === mode}
              className={viewMode === mode ? "is-active" : ""}
              onClick={() => setViewMode(mode)}
            >
              {mode === "table" ? "Table" : mode === "board" ? "Board" : "Calendar"}
            </button>
          ))}
        </div>

        <div className="adm-toolbar-filters">
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Search ID, service, customer, phone..."
            ariaLabel="Search bookings"
          />

          <SelectInput
            aria-label="Filter by technician"
            value={techFilter}
            onChange={(e) => setTechFilter(e.target.value)}
          >
            <option value="all">All technicians</option>
            <option value="unassigned">Unassigned only</option>
            {approvedTechs.map((t) => {
              const tid = t._id || t.id || "";
              return (
                <option key={tid} value={tid}>
                  {t.name}
                </option>
              );
            })}
          </SelectInput>

          <button
            type="button"
            className={`adm-toggle-pill ${respectWindow ? "is-active" : ""}`}
            aria-pressed={respectWindow}
            onClick={() => setRespectWindow((v) => !v)}
          >
            {respectWindow ? `In range (${windowInfo.label})` : "All dates"}
          </button>
        </div>

        <div className="adm-status-chips" role="group" aria-label="Status filter">
          {(["all", ...STATUS_LIST] as const).map((st) => {
            const count = statusCounts[st];
            return (
              <button
                key={st}
                type="button"
                className={`adm-filter-chip ${statusFilter === st ? "is-active" : ""}`}
                onClick={() => setStatusFilter(st)}
              >
                <span>{st === "all" ? "All" : formatBookingStatus(st)}</span>
                <strong className="tnum">{count}</strong>
              </button>
            );
          })}
        </div>
      </section>

      {/* Bulk Action Bar */}
      {selectedList.length > 0 && (
        <div className="adm-bulk-bar" role="region" aria-label="Bulk actions">
          <strong className="tnum">{selectedList.length} selected</strong>
          <div className="adm-bulk-controls">
            <SelectInput
              aria-label="Bulk assign technician"
              controlSize="compact"
              value={bulkTechId}
              onChange={(e) => setBulkTechId(e.target.value)}
            >
              <option value="">Assign technician...</option>
              {approvedTechs.map((t) => (
                <option key={t._id || t.id} value={t._id || t.id}>
                  {t.name}
                </option>
              ))}
            </SelectInput>
            <button
              type="button"
              className="adm-secondary-btn"
              disabled={!bulkTechId || busyAction}
              onClick={handleBulkAssign}
            >
              Apply assign
            </button>
            <button
              type="button"
              className="adm-secondary-btn"
              disabled={busyAction}
              onClick={() =>
                requestStatusChange(
                  selectedList.map((b) => b._id),
                  "completed"
                )
              }
            >
              Mark completed
            </button>
            <button
              type="button"
              className="adm-danger-btn"
              disabled={busyAction}
              onClick={() =>
                requestStatusChange(
                  selectedList.map((b) => b._id),
                  "cancelled"
                )
              }
            >
              Cancel selected
            </button>
            <button
              type="button"
              className="adm-secondary-btn"
              onClick={() =>
                handleExportBookings(selectedList, "servigo-selected-bookings.csv")
              }
            >
              Export CSV
            </button>
          </div>
        </div>
      )}

      {/* Main Content by View Mode */}
      {filteredBookings.length === 0 ? (
        <AdminEmptyCard
          title="No matching bookings"
          description="No bookings match your active status, search, or date filters."
          ctaLabel="Reset filters"
          onCta={() => {
            setStatusFilter("all");
            setSearch("");
            setTechFilter("all");
            setRespectWindow(false);
          }}
        />
      ) : viewMode === "table" ? (
        <section className="adm-table-card has-mobile-cards">
          {/* Desktop / Tablet Sticky-Col Table */}
          <div className="adm-table-scroll">
            <table className="adm-data-table tnum">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      const sorted = header.column.getIsSorted();
                      return (
                        <th key={header.id}>
                          {header.isPlaceholder ? null : canSort ? (
                            <button
                              type="button"
                              className="adm-sort-btn"
                              onClick={header.column.getToggleSortingHandler()}
                            >
                              {flexRender(
                                header.column.columnDef.header,
                                header.getContext()
                              )}
                              <span className="adm-sort-ind">
                                {sorted === "asc" ? "▲" : sorted === "desc" ? "▼" : "↕"}
                              </span>
                            </button>
                          ) : (
                            flexRender(
                              header.column.columnDef.header,
                              header.getContext()
                            )
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.original._id}
                    className={
                      drawerBookingId === row.original._id ? "is-selected" : ""
                    }
                    onClick={() => setDrawerBookingId(row.original._id)}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Expandable Card Stack (< 640px) */}
          <div className="adm-mobile-cards">
            {table.getRowModel().rows.map((row) => {
              const b = row.original;
              const cust = getCustomerInfo(b);
              return (
                <article className="adm-mobile-card" key={b._id}>
                  <div className="adm-mc-top">
                    <label className="adm-mc-check">
                      <input
                        type="checkbox"
                        className="adm-checkbox"
                        checked={Boolean(selectedIds[b._id])}
                        onChange={() => toggleSelect(b._id)}
                      />
                      <b>{b.serviceName}</b>
                    </label>
                    <span className={`adm-status-pill st-${b.status}`}>
                      {formatBookingStatus(b.status)}
                    </span>
                  </div>
                  <div className="adm-mc-meta tnum">
                    <span>{cust.name}</span>
                    <span>{formatDisplayDate(b.date)} · {formatINRFull(b.price)}</span>
                  </div>
                  <div className="adm-card-quick-row">
                    {cust.phone && (
                      <>
                        <a
                          href={`tel:${cust.phone.replace(/\s+/g, "")}`}
                          className="adm-quick-link-btn"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Icon name="phone" size={14} />
                          <span>Call</span>
                        </a>
                        <a
                          href={`https://wa.me/${cust.phone.replace(/\D/g, "")}`}
                          target="_blank"
                          rel="noreferrer"
                          className="adm-quick-link-btn"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span>WhatsApp</span>
                        </a>
                      </>
                    )}
                    <a
                      href={getBookingMapsUrl(b)}
                      target="_blank"
                      rel="noreferrer"
                      className="adm-quick-link-btn"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Icon name="location" size={14} />
                      <span>Maps</span>
                    </a>
                  </div>
                  <div className="adm-mc-foot">
                    <span className="adm-muted-sm">
                      {b.technician?.name || "Unassigned"}
                    </span>
                    <button
                      type="button"
                      className="adm-secondary-btn"
                      onClick={() => setDrawerBookingId(b._id)}
                    >
                      Inspect &amp; assign
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Pagination Footer */}
          <div className="adm-pagination">
            <span className="adm-muted-sm tnum">
              Page {table.getState().pagination.pageIndex + 1} of{" "}
              {Math.max(1, table.getPageCount())} · {filteredBookings.length} rows
            </span>
            <div className="adm-page-btns">
              <button
                type="button"
                className="adm-secondary-btn"
                disabled={!table.getCanPreviousPage()}
                onClick={() => table.previousPage()}
              >
                Previous
              </button>
              <button
                type="button"
                className="adm-secondary-btn"
                disabled={!table.getCanNextPage()}
                onClick={() => table.nextPage()}
              >
                Next
              </button>
            </div>
          </div>
        </section>
      ) : viewMode === "board" ? (
        <section className="adm-kanban-board" aria-label="Booking Kanban board">
          {STATUS_LIST.map((colStatus) => {
            const colItems = filteredBookings.filter((b) => b.status === colStatus);
            return (
              <div
                key={colStatus}
                className={`adm-kanban-col col-${colStatus}`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragBookingId) {
                    const target = bookings.find((x) => x._id === dragBookingId);
                    if (target && target.status !== colStatus) {
                      requestStatusChange([dragBookingId], colStatus);
                    }
                    setDragBookingId(null);
                  }
                }}
              >
                <header className="adm-kanban-head">
                  <span className={`adm-status-pill st-${colStatus}`}>
                    {formatBookingStatus(colStatus)}
                  </span>
                  <strong className="tnum">{colItems.length}</strong>
                </header>
                <div className="adm-kanban-cards">
                  {colItems.length === 0 ? (
                    <div className="adm-kanban-empty">Drop or move cards here</div>
                  ) : (
                    colItems.map((b) => {
                      const cust = getCustomerInfo(b);
                      return (
                        <article
                          key={b._id}
                          draggable
                          onDragStart={() => setDragBookingId(b._id)}
                          className="adm-kanban-card"
                        >
                          <button
                            type="button"
                            className="adm-kanban-title"
                            onClick={() => setDrawerBookingId(b._id)}
                          >
                            {b.serviceName}
                          </button>
                          <div className="adm-kanban-meta">
                            <span>{cust.name}</span>
                            <span className="tnum">
                              {formatDisplayDate(b.date)} · {formatINRFull(b.price)}
                            </span>
                          </div>
                          <div className="adm-kanban-foot">
                            <div className="adm-kanban-tech-row">
                              <span
                                className={`adm-kanban-tech-name ${
                                  b.technician?.name ? "adm-chip-subtle" : "adm-chip-warn"
                                }`}
                                title={b.technician?.name || "Unassigned"}
                              >
                                {b.technician?.name || "Unassigned"}
                              </span>
                            </div>
                            <SelectInput
                              aria-label={`Change status for ${b.serviceName}`}
                              controlSize="compact"
                              value={b.status}
                              onChange={(e) =>
                                requestStatusChange(
                                  [b._id],
                                  e.target.value as BookingStatus
                                )
                              }
                            >
                              {STATUS_LIST.map((st) => (
                                <option key={st} value={st}>
                                  {formatBookingStatus(st)}
                                </option>
                              ))}
                            </SelectInput>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </section>
      ) : (
        <section className="adm-calendar-list" aria-label="Booking calendar schedule">
          {calendarGroups.map(([dateKey, items]) => (
            <div className="adm-panel-card" key={dateKey}>
              <div className="adm-panel-head">
                <div>
                  <h3 className="tnum">
                    {dateKey === "Unscheduled" ? "Unscheduled" : formatDisplayDate(dateKey)}
                  </h3>
                  <p>
                    {items.length} {items.length === 1 ? "booking" : "bookings"} scheduled
                  </p>
                </div>
              </div>
              <div className="adm-cal-items">
                {items.map((b) => {
                  const cust = getCustomerInfo(b);
                  return (
                    <button
                      type="button"
                      key={b._id}
                      className="adm-cal-row"
                      onClick={() => setDrawerBookingId(b._id)}
                    >
                      <span className="tnum adm-cal-time">
                        {b.time || "Any"}
                      </span>
                      <span className="adm-cal-main">
                        <b>{b.serviceName}</b>
                        <small>
                          {cust.name} · {b.technician?.name || "Unassigned"}
                        </small>
                      </span>
                      <span className="tnum">{formatINRFull(b.price)}</span>
                      <span className={`adm-status-pill st-${b.status}`}>
                        {formatBookingStatus(b.status)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Booking Detail Drawer */}
      <Drawer
        open={Boolean(drawerBooking)}
        dirty={Boolean(
          drawerBooking &&
            (sessionNotes[drawerBooking._id] ?? "") !==
              (persistedNotes[drawerBooking._id] ?? "")
        )}
        onClose={() => setDrawerBookingId(null)}
        title={drawerBooking?.serviceName || "Booking Details"}
        subtitle={
          drawerBooking
            ? `#${drawerBooking._id.slice(-8).toUpperCase()} · ${drawerBooking.category}`
            : undefined
        }
        footer={
          drawerBooking && (
            <>
              <button
                type="button"
                className="adm-secondary-btn"
                onClick={() =>
                  handleExportBookings(
                    [drawerBooking],
                    `booking-${drawerBooking._id.slice(-6)}.csv`
                  )
                }
              >
                Export CSV
              </button>
              <button
                type="button"
                className="adm-secondary-btn"
                onClick={() => setDrawerBookingId(null)}
              >
                Close
              </button>
            </>
          )
        }
      >
        {drawerBooking && (
          <div className="adm-drawer-stack">
            {/* Forest-Green Hero Summary */}
            <div className="adm-drawer-hero">
              <div className="adm-drawer-hero-top">
                <div>
                  <span className="adm-drawer-hero-kicker">
                    #{drawerBooking._id.slice(-8).toUpperCase()} · {drawerBooking.category}
                  </span>
                  <h3 className="adm-drawer-hero-title">{drawerBooking.serviceName}</h3>
                </div>
                <div className="adm-drawer-hero-price tnum">
                  <strong>{formatINRFull(drawerBooking.price)}</strong>
                  <span>
                    {drawerBooking.paymentMethod.toUpperCase()} ·{" "}
                    {drawerBooking.paymentStatus === "paid"
                      ? drawerBooking.paymentVerifiedAt
                        ? "Paid ✓"
                        : "Unverified"
                      : drawerBooking.paymentStatus === "failed"
                        ? "Failed"
                        : "Pending"}
                  </span>
                </div>
              </div>
              <div className="adm-drawer-hero-meta tnum">
                <span>
                  <Icon name="calendar" size={14} /> {formatDisplayDate(drawerBooking.date)} ·{" "}
                  {drawerBooking.time || "Flexible"}
                </span>
                {drawerBooking.createdAt && (
                  <time title={formatAbsoluteTime(drawerBooking.createdAt)}>
                    Placed {formatRelativeTime(drawerBooking.createdAt)}
                  </time>
                )}
              </div>
            </div>

            {/* Workflow Status */}
            <div className="adm-detail-block has-picker">
              <h4>Workflow status</h4>
              <div className="adm-timeline">
                {(["pending", "assigned", "completed"] as const).map((step, i) => {
                  const rank = { pending: 0, assigned: 1, completed: 2, cancelled: -1 };
                  const curRank = rank[drawerBooking.status];
                  const active = curRank >= i;
                  return (
                    <div
                      key={step}
                      className={`adm-tl-step ${active ? "is-done" : ""}`}
                    >
                      <span className="adm-tl-dot" />
                      <span>{formatBookingStatus(step)}</span>
                    </div>
                  );
                })}
              </div>
              <div className="adm-status-action-row">
                <span className={`adm-status-pill st-${drawerBooking.status}`}>
                  Current: {formatBookingStatus(drawerBooking.status)}
                </span>
                <SelectInput
                  aria-label="Update booking status"
                  controlSize="compact"
                  value={drawerBooking.status}
                  disabled={busyAction}
                  onChange={(e) =>
                    requestStatusChange(
                      [drawerBooking._id],
                      e.target.value as BookingStatus
                    )
                  }
                >
                  {STATUS_LIST.map((st) => (
                    <option key={st} value={st}>
                      Set {formatBookingStatus(st)}
                    </option>
                  ))}
                </SelectInput>
              </div>
            </div>

            {/* Prominent Technician Dispatch */}
            <div className="adm-detail-block adm-dispatch-card has-picker">
              <div className="adm-dispatch-head">
                <h4>Technician dispatch</h4>
                {drawerBooking.technician ? (
                  <span className="adm-status-pill st-assigned">Assigned</span>
                ) : (
                  <span className="adm-status-pill st-pending">Needs dispatch</span>
                )}
              </div>

              <div className="adm-tech-current-row">
                <span className="adm-tech-avatar">
                  {drawerBooking.technician
                    ? getInitials(drawerBooking.technician.name)
                    : "?"}
                </span>
                <div className="adm-tech-current-copy">
                  <b>{drawerBooking.technician?.name || "No technician assigned yet"}</b>
                  <small>
                    {drawerBooking.technician?.technicianProfile?.city ||
                      (drawerBooking.technician
                        ? "Assigned expert"
                        : "Select a verified technician when ready to dispatch")}
                  </small>
                </div>
              </div>

              <Combobox
                key={drawerBooking._id}
                label="Assign or change technician"
                disabled={
                  busyAction ||
                  drawerBooking.status === "completed" ||
                  drawerBooking.status === "cancelled"
                }
                value={drawerBooking.technician?._id || ""}
                options={techComboOptions}
                placeholder="Select verified technician..."
                searchPlaceholder="Search by name, city, or skill..."
                emptyText="No available technicians match."
                onChange={(techId) => handleAssignTech(drawerBooking._id, techId)}
              />
            </div>

            {/* Customer & Doorstep Location */}
            {(() => {
              const cust = getCustomerInfo(drawerBooking);
              const addr = getFullAddress(drawerBooking);
              const hasCoords =
                typeof drawerBooking.address?.latitude === "number" &&
                typeof drawerBooking.address?.longitude === "number";
              return (
                <div className="adm-detail-block">
                  <h4>Customer &amp; service location</h4>

                  <div className="adm-cust-banner">
                    <span className="adm-cust-avatar">{getInitials(cust.name)}</span>
                    <div className="adm-cust-copy">
                      <b>{cust.name}</b>
                      <small className="tnum">
                        {cust.phone || cust.email || "No phone attached"}
                      </small>
                    </div>
                  </div>

                  {cust.phone && (
                    <div className="adm-action-bar">
                      <a
                        href={`tel:${cust.phone.replace(/\s+/g, "")}`}
                        className="adm-mini-btn"
                      >
                        <Icon name="phone" size={14} />
                        <span>Call</span>
                      </a>
                      <a
                        href={`https://wa.me/${cust.phone.replace(/\D/g, "")}`}
                        target="_blank"
                        rel="noreferrer"
                        className="adm-mini-btn"
                      >
                        <span>WhatsApp</span>
                      </a>
                      <button
                        type="button"
                        className="adm-mini-btn"
                        onClick={async () => {
                          await copyTextToClipboard(cust.phone);
                          onNotify("Phone number copied.");
                        }}
                      >
                        <span>Copy phone</span>
                      </button>
                    </div>
                  )}

                  <div className="adm-address-well">
                    <small>Doorstep address</small>
                    <p>{addr}</p>
                    <div className="adm-action-bar">
                      <button
                        type="button"
                        className="adm-mini-btn"
                        onClick={async () => {
                          await copyTextToClipboard(addr);
                          onNotify("Address copied.");
                        }}
                      >
                        <span>Copy address</span>
                      </button>
                      <a
                        href={getBookingMapsUrl(drawerBooking)}
                        target="_blank"
                        rel="noreferrer"
                        className="adm-mini-btn adm-mini-btn-accent"
                      >
                        <Icon name="location" size={14} />
                        <span>Open Maps</span>
                      </a>
                      {(hasCoords || drawerBooking.address?.googleMapsLink) && (
                        <button
                          type="button"
                          className="adm-mini-btn"
                          onClick={async () => {
                            const coords = hasCoords
                              ? `${drawerBooking.address?.latitude},${drawerBooking.address?.longitude}`
                              : drawerBooking.address?.googleMapsLink || addr;
                            await copyTextToClipboard(coords);
                            onNotify("Coordinates copied.");
                          }}
                        >
                          <span>Copy GPS</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Payment & Gateway */}
            <div className="adm-detail-block">
              <h4>Payment &amp; verification</h4>
              <div className="adm-kv-list">
                <div className="adm-kv-row">
                  <span>Amount &amp; mode</span>
                  <span className="tnum">
                    {formatINRFull(drawerBooking.price)} ·{" "}
                    {drawerBooking.paymentMethod.toUpperCase()} (
                    {drawerBooking.paymentStatus === "paid"
                      ? drawerBooking.paymentVerifiedAt
                        ? "verified"
                        : "marked paid - unverified"
                      : drawerBooking.paymentStatus}
                    )
                  </span>
                </div>
                {drawerBooking.paymentReference && (
                  <div className="adm-kv-row">
                    <span>
                      {drawerBooking.paymentVerificationMethod === "razorpay"
                        ? "Razorpay payment ID"
                        : "UPI Ref / UTR"}
                    </span>
                    <div className="adm-copy-row">
                      <span className="tnum">{drawerBooking.paymentReference}</span>
                      <button
                        type="button"
                        className="adm-mini-btn"
                        onClick={async () => {
                          await copyTextToClipboard(drawerBooking.paymentReference || "");
                          onNotify("Payment reference copied.");
                        }}
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                )}
                {drawerBooking.razorpayOrderId && (
                  <div className="adm-kv-row">
                    <span>Gateway</span>
                    <span>
                      Razorpay{" "}
                      {drawerBooking.razorpayMethod
                        ? `· ${drawerBooking.razorpayMethod.toUpperCase()}`
                        : "· awaiting capture"}
                    </span>
                  </div>
                )}
                {drawerBooking.declineReason && (
                  <div className="adm-kv-row">
                    <span>Last decline reason</span>
                    <span>{drawerBooking.declineReason}</span>
                  </div>
                )}
                <div className="adm-kv-row">
                  <span>Verification</span>
                  <div className="adm-copy-row">
                    <button
                      type="button"
                      className="adm-mini-btn"
                      disabled={
                        busyAction ||
                        (drawerBooking.paymentStatus === "paid" &&
                          Boolean(drawerBooking.paymentVerifiedAt))
                      }
                      onClick={async () => {
                        setBusyAction(true);
                        try {
                          await verifyAdminBookingPayment(drawerBooking._id, {
                            paymentStatus: "paid",
                          });
                          onNotify("Payment verified.");
                          await onRefresh();
                        } catch (err) {
                          onNotify(
                            err instanceof Error ? err.message : "Failed to verify payment",
                            true
                          );
                        } finally {
                          setBusyAction(false);
                        }
                      }}
                    >
                      {drawerBooking.paymentStatus === "paid" &&
                      drawerBooking.paymentVerifiedAt
                        ? "Verified ✓"
                        : "Verify paid"}
                    </button>
                    {drawerBooking.paymentStatus === "paid" && (
                      <button
                        type="button"
                        className="adm-mini-btn"
                        disabled={busyAction}
                        onClick={async () => {
                          setBusyAction(true);
                          try {
                            await verifyAdminBookingPayment(drawerBooking._id, {
                              paymentStatus: "pending",
                            });
                            onNotify("Payment marked pending.");
                            await onRefresh();
                          } catch (err) {
                            onNotify(
                              err instanceof Error ? err.message : "Failed to update payment",
                              true
                            );
                          } finally {
                            setBusyAction(false);
                          }
                        }}
                      >
                        Reset pending
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <BookingDrawerPaymentsPanel
              booking={drawerBooking}
              services={services}
              products={products}
              onRefresh={onRefresh}
              onNotify={onNotify}
            />

            {/* Persistent Dispatcher Notes */}
            <div className="adm-detail-block">
              <h4>Internal dispatcher note</h4>
              <TextareaInput
                rows={3}
                aria-label="Internal dispatcher note"
                placeholder="Add shift handoff or diagnosis notes saved with this booking..."
                value={sessionNotes[drawerBooking._id] || ""}
                onChange={(e) =>
                  setSessionNotes((prev) => ({
                    ...prev,
                    [drawerBooking._id]: e.target.value,
                  }))
                }
              />
              <div className="adm-form-actions">
                <button
                  type="button"
                  className="adm-secondary-btn"
                  disabled={
                    savingNote ||
                    (sessionNotes[drawerBooking._id] ?? "") ===
                      (persistedNotes[drawerBooking._id] ?? "")
                  }
                  onClick={() => handleSaveBookingNote(drawerBooking._id)}
                >
                  {savingNote ? (
                    <>
                      <GearLoader size="sm" />
                      <span>Saving note...</span>
                    </>
                  ) : (
                    "Save note"
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {confirmCancel && (
        <ConfirmDialog
          open={true}
          title={confirmCancel.title}
          message={confirmCancel.message}
          confirmLabel="Confirm cancel"
          danger
          busy={busyAction}
          onCancel={() => setConfirmCancel(null)}
          onConfirm={() => handleStatusChange(confirmCancel.ids, "cancelled")}
        />
      )}

      {completeOverrideTarget && (
        <ConfirmDialog
          open={true}
          title="Override payment completion gate"
          message={completeOverrideTarget.message}
          confirmLabel="Force mark completed"
          danger
          busy={busyAction}
          onCancel={() => setCompleteOverrideTarget(null)}
          onConfirm={async () => {
            if (overrideReasonDraft.trim().length < 5) {
              onNotify("Enter an override audit reason (min 5 characters).", true);
              return;
            }
            setBusyAction(true);
            try {
              await adminApi.updateBookingStatusWithOverride(completeOverrideTarget.id, {
                status: "completed",
                overrideReason: overrideReasonDraft.trim(),
              });
              setCompleteOverrideTarget(null);
              setOverrideReasonDraft("");
              onNotify("Booking marked completed with admin audit override.");
              await onRefresh();
            } catch (err) {
              onNotify(err instanceof Error ? err.message : "Override failed.", true);
            } finally {
              setBusyAction(false);
            }
          }}
        >
          <input
            type="text"
            className="adm-input"
            placeholder="Audit reason (min 5 chars)"
            value={overrideReasonDraft}
            onChange={(e) => setOverrideReasonDraft(e.target.value)}
          />
        </ConfirmDialog>
      )}
    </div>
  );
}
