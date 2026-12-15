import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { updateTicketStatus } from "../../shared/services/api";
import type { BookingItem, TicketItem, TicketStatus } from "../../types";
import { AdminPageHeader } from "../components/AdminShell";
import { AdminEmptyCard } from "../components/ErrorBoundary";
import { SearchField, SelectInput, TextareaInput } from "../components/FormControls";
import type { AdminNavParams, AdminRoute } from "../types";
import {
  copyTextToClipboard,
  formatAbsoluteTime,
  formatDisplayDate,
  formatINRFull,
  formatRelativeTime,
} from "../utils/format";

interface TicketsScreenProps {
  tickets: TicketItem[];
  bookings: BookingItem[];
  params: AdminNavParams;
  onNavigate: (route: AdminRoute, params?: AdminNavParams) => void;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const QUICK_REPLIES = [
  "Spoke with customer on phone and rescheduled technician slot.",
  "Verified billing charge and processed adjustment with customer.",
  "Dispatched senior technician for warranty re-inspection visit.",
  "Issue confirmed resolved by customer over callback.",
];

const STATUS_ORDER: TicketStatus[] = ["open", "in_progress", "resolved", "closed"];

function getTicketCreator(tk: TicketItem): { id: string; name: string; email: string; phone: string } {
  if (!tk.createdBy || typeof tk.createdBy === "string") {
    return { id: String(tk.createdBy || ""), name: "Customer", email: "", phone: "" };
  }
  return {
    id: tk.createdBy._id || "",
    name: tk.createdBy.name || "Customer",
    email: tk.createdBy.email || "",
    phone: tk.createdBy.phone || "",
  };
}

function getSlaBadge(tk: TicketItem): { label: string; isLate: boolean } {
  const hrs = Math.max(
    0,
    Math.floor((Date.now() - new Date(tk.createdAt).getTime()) / 3_600_000)
  );
  const unresolved = tk.status === "open" || tk.status === "in_progress";
  const isLate = unresolved && hrs >= 48;
  return {
    label: isLate ? `SLA >48h (${formatRelativeTime(tk.createdAt)})` : formatRelativeTime(tk.createdAt),
    isLate,
  };
}

export function TicketsScreen({
  tickets,
  bookings,
  params,
  onNavigate,
  onRefresh,
  onNotify,
}: TicketsScreenProps) {
  const [search, setSearch] = useState(params.search || "");
  const [statusFilter, setStatusFilter] = useState<string>(params.status || "all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(
    params.id || tickets[0]?._id || null
  );
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(
    Boolean(params.id)
  );
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (params.status) setStatusFilter(params.status);
  }, [params.status]);

  useEffect(() => {
    if (params.id) {
      setSelectedId(params.id);
      setMobileDetailOpen(true);
    }
  }, [params.id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (!q) return true;
      const creator = getTicketCreator(t);
      return [t.title, t.description, t.category, creator.name, creator.email]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [tickets, search, statusFilter, priorityFilter]);

  const activeTicket = useMemo(() => {
    return (
      filtered.find((t) => t._id === selectedId) ||
      tickets.find((t) => t._id === selectedId) ||
      filtered[0] ||
      null
    );
  }, [filtered, tickets, selectedId]);

  useEffect(() => {
    if (activeTicket) {
      setNote(activeTicket.resolution || "");
    }
  }, [activeTicket?._id]);

  const linkedBooking = useMemo(() => {
    if (!activeTicket) return null;
    const creator = getTicketCreator(activeTicket);
    return (
      bookings.find((b) => {
        const u = typeof b.user === "object" && b.user ? b.user : null;
        return (
          (creator.id && (b.user === creator.id || u?._id === creator.id)) ||
          (creator.email && u?.email === creator.email) ||
          (creator.phone && (u?.phone === creator.phone || b.address?.phone === creator.phone))
        );
      }) || null
    );
  }, [activeTicket, bookings]);

  const handleStatusUpdate = async (
    nextStatus: TicketStatus,
    resolutionOverride?: string
  ) => {
    if (!activeTicket) return;
    setBusy(true);
    try {
      await updateTicketStatus(activeTicket._id, {
        status: nextStatus,
        resolution: (resolutionOverride ?? note).trim() || undefined,
      });
      onNotify(`Ticket updated to ${nextStatus.replace("_", " ")}.`);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to update ticket",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Support Tickets Inbox"
        description={`${tickets.filter((t) => t.status === "open" || t.status === "in_progress").length} open & active requests across billing, service quality, and feedback.`}
      />

      <div className={`adm-inbox-shell ${mobileDetailOpen ? "has-detail" : ""}`}>
        {/* Left List Pane */}
        <section className="adm-inbox-list-pane" aria-label="Ticket queue">
          <div className="adm-inbox-filters">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search subject, customer..."
              ariaLabel="Search tickets"
            />
            <div className="adm-inbox-selects">
              <SelectInput
                aria-label="Filter by ticket status"
                controlSize="compact"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All statuses ({tickets.length})</option>
                <option value="open">Open</option>
                <option value="in_progress">In progress</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </SelectInput>
              <SelectInput
                aria-label="Filter by ticket priority"
                controlSize="compact"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
              >
                <option value="all">All priorities</option>
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </SelectInput>
            </div>
          </div>

          <div className="adm-inbox-items">
            {filtered.length === 0 ? (
              <AdminEmptyCard
                title="No matching tickets"
                description="Try clearing the search query or switching status filter."
                ctaLabel="Show all"
                onCta={() => {
                  setSearch("");
                  setStatusFilter("all");
                  setPriorityFilter("all");
                }}
              />
            ) : (
              filtered.map((tk) => {
                const isSelected = activeTicket?._id === tk._id;
                const creator = getTicketCreator(tk);
                const sla = getSlaBadge(tk);
                return (
                  <button
                    type="button"
                    key={tk._id}
                    className={`adm-inbox-row ${isSelected ? "is-active" : ""}`}
                    onClick={() => {
                      setSelectedId(tk._id);
                      setMobileDetailOpen(true);
                    }}
                  >
                    <div className="adm-inbox-row-top">
                      <span className="adm-inbox-dot-wrap">
                        {tk.status === "open" && (
                          <span className="adm-unread-dot" aria-label="Open" />
                        )}
                        <span className={`adm-prio-badge prio-${tk.priority}`}>
                          {tk.priority}
                        </span>
                      </span>
                      <time
                        className={`adm-sla-chip tnum ${sla.isLate ? "is-late" : ""}`}
                        title={formatAbsoluteTime(tk.createdAt)}
                      >
                        {sla.label}
                      </time>
                    </div>
                    <b className="adm-inbox-title">{tk.title}</b>
                    <small className="adm-inbox-sub">
                      {creator.name} · {tk.category} · {tk.status.replace("_", " ")}
                    </small>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Detail Pane */}
        <section className="adm-inbox-detail-pane" aria-label="Selected ticket detail">
          {!activeTicket ? (
            <div className="adm-panel-empty">Select a ticket to inspect details and respond.</div>
          ) : (
            (() => {
              const creator = getTicketCreator(activeTicket);
              return (
                <div className="adm-detail-inner">
                  <button
                    type="button"
                    className="adm-secondary-btn adm-mobile-only"
                    onClick={() => setMobileDetailOpen(false)}
                  >
                    <Icon name="back" size={15} />
                    <span>Back to tickets</span>
                  </button>

                  <header className="adm-td-head">
                    <div>
                      <span className="tnum adm-muted-sm">
                        #{activeTicket._id.slice(-8).toUpperCase()} ·{" "}
                        {activeTicket.category}
                      </span>
                      <h3>{activeTicket.title}</h3>
                    </div>
                    <span className={`adm-prio-badge prio-${activeTicket.priority}`}>
                      {activeTicket.priority}
                    </span>
                  </header>

                  {/* Status Stepper */}
                  <div className="adm-stepper" role="group" aria-label="Ticket workflow status">
                    {STATUS_ORDER.map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={busy}
                        className={`adm-step-btn ${
                          activeTicket.status === st ? "is-active" : ""
                        }`}
                        onClick={() => handleStatusUpdate(st)}
                      >
                        {st.replace("_", " ")}
                      </button>
                    ))}
                  </div>

                  {/* Description */}
                  <div className="adm-detail-block">
                    <h4>Customer message</h4>
                    <p className="adm-ticket-desc">{activeTicket.description}</p>
                    <small className="adm-muted-sm">
                      Submitted {formatAbsoluteTime(activeTicket.createdAt)}
                    </small>
                  </div>

                  {/* Customer & Linked Booking */}
                  <div className="adm-grid-2">
                    <div className="adm-detail-block">
                      <h4>Customer</h4>
                      <div className="adm-kv-list">
                        <div className="adm-kv-row">
                          <span>Name</span>
                          <b>{creator.name}</b>
                        </div>
                        {creator.phone && (
                          <div className="adm-kv-row">
                            <span>Phone</span>
                            <button
                              type="button"
                              className="adm-mini-btn tnum"
                              onClick={async () => {
                                await copyTextToClipboard(creator.phone);
                                onNotify("Phone copied.");
                              }}
                            >
                              {creator.phone} (Copy)
                            </button>
                          </div>
                        )}
                        {creator.id && (
                          <button
                            type="button"
                            className="adm-link-btn"
                            onClick={() =>
                              onNavigate("customers", { id: creator.id })
                            }
                          >
                            Open Customer 360 →
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="adm-detail-block">
                      <h4>Latest booking context</h4>
                      {linkedBooking ? (
                        <div className="adm-kv-list">
                          <div className="adm-kv-row">
                            <span>Service</span>
                            <b>{linkedBooking.serviceName}</b>
                          </div>
                          <div className="adm-kv-row">
                            <span>Schedule</span>
                            <span className="tnum">
                              {formatDisplayDate(linkedBooking.date)} ·{" "}
                              {formatINRFull(linkedBooking.price)}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="adm-link-btn"
                            onClick={() =>
                              onNavigate("bookings", { id: linkedBooking._id })
                            }
                          >
                            Inspect booking →
                          </button>
                        </div>
                      ) : (
                        <p className="adm-muted-sm">No linked booking detected.</p>
                      )}
                    </div>
                  </div>

                  {/* Resolution Composer + Quick Replies */}
                  <div className="adm-detail-block">
                    <h4>Resolution note &amp; quick templates</h4>
                    <div className="adm-quick-replies">
                      {QUICK_REPLIES.map((tpl) => (
                        <button
                          key={tpl}
                          type="button"
                          className="adm-tpl-chip"
                          onClick={() => setNote(tpl)}
                        >
                          {tpl.slice(0, 42)}...
                        </button>
                      ))}
                    </div>
                    <TextareaInput
                      rows={4}
                      aria-label="Resolution note"
                      placeholder="Write internal or customer-facing resolution summary..."
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                    <div className="adm-form-actions">
                      <button
                        type="button"
                        className="adm-secondary-btn"
                        disabled={busy}
                        onClick={() =>
                          handleStatusUpdate(
                            activeTicket.status === "open"
                              ? "in_progress"
                              : activeTicket.status
                          )
                        }
                      >
                        Save note
                      </button>
                      <button
                        type="button"
                        className="adm-primary-btn"
                        disabled={busy}
                        onClick={() => handleStatusUpdate("resolved")}
                      >
                        {busy ? (
                          <>
                            <GearLoader size="sm" />
                            <span>Saving...</span>
                          </>
                        ) : (
                          "Mark resolved"
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()
          )}
        </section>
      </div>
    </div>
  );
}
