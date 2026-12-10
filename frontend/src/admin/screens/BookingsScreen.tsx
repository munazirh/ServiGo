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
import { ConfirmDialog } from "../../components/ui";
import {
  assignTechnicianToBooking,
  updateAdminBookingStatus,
} from "../../services/api";
import type { AuthUser, BookingItem } from "../../types";
import { formatBookingStatus } from "../../utils/catalog";
import { AdminPageHeader } from "../components/AdminShell";
import { Drawer } from "../components/Drawer";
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
  formatINRFull,
  formatRelativeTime,
  isWithinWindow,
  parseItemDate,
  resolveDateWindow,
} from "../utils/format";

interface BookingsScreenProps {
  bookings: BookingItem[];
  providers: AuthUser[];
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

const columnHelper = createColumnHelper<BookingItem>();

export function BookingsScreen({
  bookings,
  providers,
  dateRange,
  params,
  onNavigate,
  onRefresh,
  onNotify,
}: BookingsScreenProps) {
  const [viewMode, setViewMode] = useState<BookingViewMode>("table");
  const [statusFilter, setStatusFilter] = useState<string>(params.status || "all");
  const [search, setSearch] = useState<string>(params.search || "");
  const [techFilter, setTechFilter] = useState<string>("all");
  const [respectWindow, setRespectWindow] = useState<boolean>(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [drawerBookingId, setDrawerBookingId] = useState<string | null>(params.id || null);
  const [bulkTechId, setBulkTechId] = useState<string>("");
  const [sessionNotes, setSessionNotes] = useState<Record<string, string>>({});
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
    () => providers.filter((p) => p.isApproved !== false),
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
      for (const id of ids) {
        await updateAdminBookingStatus(id, nextStatus);
      }
      onNotify(
        ids.length > 1
          ? `Updated ${ids.length} bookings to ${formatBookingStatus(nextStatus)}.`
          : `Booking marked ${formatBookingStatus(nextStatus)}.`
      );
      setSelectedIds({});
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to update booking status",
        true
      );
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
      for (const b of selectedList) {
        await assignTechnicianToBooking(b._id, bulkTechId);
      }
      onNotify(`Assigned technician to ${selectedList.length} bookings.`);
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
          b.date,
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
              <small className="adm-mono tnum">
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
              <small className="adm-mono tnum">{cust.phone || info.row.original.location}</small>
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
              <span>{b.date}</span>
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
              <small>{b.paymentMethod.toUpperCase()}</small>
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
              onClick={() =>
                handleExportBookings(filteredBookings, "servigo-bookings.csv")
              }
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
          <div className="adm-search-box">
            <Icon name="search" size={15} />
            <input
              type="search"
              aria-label="Search bookings"
              placeholder="Search ID, service, customer, phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            aria-label="Filter by technician"
            className="adm-filter-select"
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
          </select>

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
            <select
              aria-label="Bulk assign technician"
              className="adm-inline-select"
              value={bulkTechId}
              onChange={(e) => setBulkTechId(e.target.value)}
            >
              <option value="">Assign technician...</option>
              {approvedTechs.map((t) => (
                <option key={t._id || t.id} value={t._id || t.id}>
                  {t.name}
                </option>
              ))}
            </select>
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
        <section className="adm-panel-card">
          <div className="adm-panel-empty">
            No bookings match your current filters.
            <button
              type="button"
              className="adm-secondary-btn"
              onClick={() => {
                setStatusFilter("all");
                setSearch("");
                setTechFilter("all");
                setRespectWindow(false);
              }}
            >
              Reset filters
            </button>
          </div>
        </section>
      ) : viewMode === "table" ? (
        <section className="adm-table-card">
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
                    <span>{b.date} · {formatINRFull(b.price)}</span>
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
                      Inspect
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
                              {b.date} · {formatINRFull(b.price)}
                            </span>
                          </div>
                          <div className="adm-kanban-foot">
                            <span className="adm-muted-sm">
                              {b.technician?.name || "Unassigned"}
                            </span>
                            <select
                              aria-label={`Change status for ${b.serviceName}`}
                              className="adm-inline-select"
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
                            </select>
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
                  <h3 className="tnum">{dateKey}</h3>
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
                      <span className="adm-mono tnum adm-cal-time">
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
            {/* Timeline */}
            <div className="adm-detail-block">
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
                <select
                  aria-label="Update booking status"
                  className="adm-inline-select"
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
                </select>
              </div>
            </div>

            {/* Customer Card */}
            {(() => {
              const cust = getCustomerInfo(drawerBooking);
              const addr = getFullAddress(drawerBooking);
              return (
                <div className="adm-detail-block">
                  <h4>Customer &amp; service address</h4>
                  <div className="adm-kv-list">
                    <div className="adm-kv-row">
                      <span>Customer</span>
                      <b>{cust.name}</b>
                    </div>
                    {cust.phone && (
                      <div className="adm-kv-row">
                        <span>Phone</span>
                        <div className="adm-copy-row">
                          <span className="adm-mono tnum">{cust.phone}</span>
                          <button
                            type="button"
                            className="adm-mini-btn"
                            onClick={async () => {
                              await copyTextToClipboard(cust.phone);
                              onNotify("Phone number copied.");
                            }}
                          >
                            Copy
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="adm-kv-row">
                      <span>Address</span>
                      <div className="adm-copy-row">
                        <span>{addr}</span>
                        <button
                          type="button"
                          className="adm-mini-btn"
                          onClick={async () => {
                            await copyTextToClipboard(addr);
                            onNotify("Address copied.");
                          }}
                        >
                          Copy
                        </button>
                      </div>
                    </div>
                    <div className="adm-kv-row">
                      <span>Schedule</span>
                      <span className="tnum">
                        {drawerBooking.date} · {drawerBooking.time || "Flexible"}
                      </span>
                    </div>
                    <div className="adm-kv-row">
                      <span>Amount &amp; mode</span>
                      <span className="tnum">
                        {formatINRFull(drawerBooking.price)} ·{" "}
                        {drawerBooking.paymentMethod.toUpperCase()} (
                        {drawerBooking.paymentStatus})
                      </span>
                    </div>
                    {drawerBooking.createdAt && (
                      <div className="adm-kv-row">
                        <span>Created</span>
                        <time title={formatAbsoluteTime(drawerBooking.createdAt)}>
                          {formatRelativeTime(drawerBooking.createdAt)}
                        </time>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Assign Technician */}
            <div className="adm-detail-block">
              <h4>Technician assignment</h4>
              <p className="adm-muted-sm">
                Current:{" "}
                <b>{drawerBooking.technician?.name || "Unassigned"}</b>
              </p>
              <select
                aria-label="Assign technician in drawer"
                className="adm-filter-select"
                value={drawerBooking.technician?._id || ""}
                disabled={busyAction}
                onChange={(e) =>
                  handleAssignTech(drawerBooking._id, e.target.value)
                }
              >
                <option value="">Select verified technician...</option>
                {approvedTechs.map((t) => {
                  const tid = t._id || t.id || "";
                  const availVals = Object.values(
                    t.technicianProfile?.availability || {}
                  );
                  const online =
                    availVals.length === 0 || availVals.some(Boolean);
                  const skills = (t.technicianProfile?.skills || [])
                    .slice(0, 2)
                    .join(", ");
                  return (
                    <option key={tid} value={tid}>
                      {t.name} · {t.technicianProfile?.city || "Local"}
                      {skills ? ` · ${skills}` : ""} ({online ? "Avail" : "Busy"})
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Session Internal Notes */}
            <div className="adm-detail-block">
              <h4>Internal dispatcher note (session only)</h4>
              <textarea
                rows={3}
                className="adm-textarea"
                placeholder="Add temporary shift handoff notes for this booking..."
                value={sessionNotes[drawerBooking._id] || ""}
                onChange={(e) =>
                  setSessionNotes((prev) => ({
                    ...prev,
                    [drawerBooking._id]: e.target.value,
                  }))
                }
              />
              <small className="adm-muted-sm">
                Kept in your current session. Persistent server notes tracked in backend-needs.md.
              </small>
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
    </div>
  );
}
