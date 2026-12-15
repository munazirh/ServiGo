import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { ConfirmDialog } from "../../components/ui";
import { createSupportAccount, updateUserBlockStatus } from "../../shared/services/api";
import type { AuthUser, BookingItem, TicketItem } from "../../types";
import { AdminPageHeader } from "../components/AdminShell";
import { Drawer } from "../components/Drawer";
import { PhoneInput } from "../../components/PhoneInput";
import { COPY } from "../../copy";
import { validateStrongPasswordClient } from "../../utils/passwordPolicy";
import { AdminEmptyCard } from "../components/ErrorBoundary";
import { SearchField, TextInput } from "../components/FormControls";
import type { AdminNavParams, AdminRoute } from "../types";
import { copyTextToClipboard, formatDisplayDate, formatINRFull } from "../utils/format";

function getUid(u: AuthUser): string {
  return u._id || u.id || u.email;
}

// ==================== CUSTOMERS 360 SCREEN ====================
interface CustomersScreenProps {
  users: AuthUser[];
  bookings: BookingItem[];
  tickets: TicketItem[];
  params: AdminNavParams;
  canBlockUsers?: boolean;
  onNavigate: (route: AdminRoute, params?: AdminNavParams) => void;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function CustomersScreen({
  users,
  bookings,
  tickets,
  params,
  canBlockUsers = true,
  onNavigate,
  onRefresh,
  onNotify,
}: CustomersScreenProps) {
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "blocked">(
    "all"
  );
  const [search, setSearch] = useState(params.search || "");
  const [selectedId, setSelectedId] = useState<string | null>(params.id || null);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState<AuthUser | null>(null);

  useEffect(() => {
    if (params.search !== undefined) setSearch(params.search);
  }, [params.search]);

  useEffect(() => {
    if (params.id) setSelectedId(params.id);
  }, [params.id]);

  // Customer order metrics map
  const metricsMap = useMemo(() => {
    const map = new Map<
      string,
      { orders: BookingItem[]; spend: number; lastDate: string; lastService: string }
    >();
    bookings.forEach((b) => {
      const uid =
        typeof b.user === "string"
          ? b.user
          : b.user?._id || b.user?.email || b.address?.phone || "";
      if (!uid) return;
      const entry = map.get(uid) || {
        orders: [],
        spend: 0,
        lastDate: "",
        lastService: "",
      };
      entry.orders.push(b);
      if (b.status !== "cancelled") entry.spend += Number(b.price || 0);
      if (!entry.lastDate || String(b.date) > entry.lastDate) {
        entry.lastDate = String(b.date);
        entry.lastService = b.serviceName || "";
      }
      map.set(uid, entry);
    });
    return map;
  }, [bookings]);

  const customerAccounts = useMemo(
    () =>
      users.filter((u) => {
        const r = String(u.role || "").toLowerCase();
        return r === "customer" || r === "user";
      }),
    [users]
  );

  const statusCounts = useMemo(
    () => ({
      all: customerAccounts.length,
      active: customerAccounts.filter((u) => !u.isBlocked).length,
      blocked: customerAccounts.filter((u) => Boolean(u.isBlocked)).length,
    }),
    [customerAccounts]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customerAccounts.filter((u) => {
      if (statusFilter === "active" && u.isBlocked) return false;
      if (statusFilter === "blocked" && !u.isBlocked) return false;
      if (!q) return true;
      return [u.name, u.email, u.phone || ""].join(" ").toLowerCase().includes(q);
    });
  }, [customerAccounts, statusFilter, search]);

  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pagedRows = useMemo(
    () => filtered.slice(page * pageSize, (page + 1) * pageSize),
    [filtered, page]
  );

  useEffect(() => {
    if (page >= pageCount) setPage(0);
  }, [page, pageCount]);

  const selectedCustomer = useMemo(
    () => users.find((u) => getUid(u) === selectedId) || null,
    [users, selectedId]
  );

  const selectedData = useMemo(() => {
    if (!selectedCustomer) return { orders: [], spend: 0, tickets: [] as TicketItem[] };
    const uid = getUid(selectedCustomer);
    const byId = metricsMap.get(uid);
    const matchedOrders =
      byId?.orders ||
      bookings.filter((b) => {
        const u = typeof b.user === "object" && b.user ? b.user : null;
        return (
          u?._id === uid ||
          (selectedCustomer.phone &&
            (u?.phone === selectedCustomer.phone ||
              b.address?.phone === selectedCustomer.phone)) ||
          (selectedCustomer.email && u?.email === selectedCustomer.email)
        );
      });
    const spend = matchedOrders
      .filter((b) => b.status !== "cancelled")
      .reduce((s, b) => s + Number(b.price || 0), 0);
    const custTickets = tickets.filter((tk) => {
      if (typeof tk.createdBy === "string") return tk.createdBy === uid;
      return (
        tk.createdBy?._id === uid ||
        (selectedCustomer.email && tk.createdBy?.email === selectedCustomer.email)
      );
    });
    return { orders: matchedOrders, spend, tickets: custTickets };
  }, [selectedCustomer, metricsMap, bookings, tickets]);

  const handleToggleBlock = async (u: AuthUser) => {
    setBusy(true);
    try {
      const next = !u.isBlocked;
      await updateUserBlockStatus(getUid(u), next);
      onNotify(`${u.name} ${next ? "blocked" : "unblocked"}.`);
      setConfirmBlock(null);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to update account access",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Customers & User Access"
        description="Unified directory combining user access control with complete booking & ticket 360 history."
        actions={
          <button
            type="button"
            className="adm-primary-btn"
            onClick={() => onNavigate("phone-booking")}
          >
            <Icon name="phone" size={15} />
            <span>New phone booking</span>
          </button>
        }
      />

      <section className="adm-toolbar-card">
        <div className="adm-toolbar-filters">
          <SearchField
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(0);
            }}
            placeholder="Search name, phone, email..."
            ariaLabel="Search customers"
          />
        </div>

        <div className="adm-status-chips">
          {(
            [
              ["all", "All customers"],
              ["active", "Active"],
              ["blocked", "Blocked"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`adm-filter-chip ${statusFilter === key ? "is-active" : ""}`}
              onClick={() => {
                setStatusFilter(key);
                setPage(0);
              }}
            >
              <span>{label}</span>
              <strong className="tnum">{statusCounts[key]}</strong>
            </button>
          ))}
        </div>
      </section>

      {pagedRows.length === 0 ? (
        <AdminEmptyCard
          title="No matching customers"
          description="Try adjusting your customer filter or search query."
          ctaLabel="Show all customers"
          onCta={() => {
            setStatusFilter("all");
            setSearch("");
          }}
        />
      ) : (
        <section className="adm-table-card has-mobile-cards">
          <div className="adm-table-scroll">
            <table className="adm-data-table adm-customers-table tnum">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Contact</th>
                  <th>Last booking</th>
                  <th className="adm-col-num">Orders</th>
                  <th className="adm-col-num">Lifetime spend</th>
                  <th className="adm-col-end">Access</th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((u) => {
                  const uid = getUid(u);
                  const m = metricsMap.get(uid) || {
                    orders: [],
                    spend: 0,
                    lastDate: "",
                    lastService: "",
                  };
                  return (
                    <tr
                      key={uid}
                      className={selectedId === uid ? "is-selected" : ""}
                      onClick={() => setSelectedId(uid)}
                    >
                      <td>
                        <b>{u.name}</b>
                      </td>
                      <td>
                        <div className="adm-cell-main">
                          <span className="tnum">{u.phone || "—"}</span>
                          <small>{u.email}</small>
                        </div>
                      </td>
                      <td>
                        {m.lastDate ? (
                          <div className="adm-cell-main">
                            <span className="tnum">{formatDisplayDate(m.lastDate)}</span>
                            {m.lastService && <small>{m.lastService}</small>}
                          </div>
                        ) : (
                          <span className="adm-muted-sm">No bookings</span>
                        )}
                      </td>
                      <td className="adm-col-num">{m.orders.length}</td>
                      <td className="adm-col-num">{formatINRFull(m.spend)}</td>
                      <td className="adm-col-end">
                        <span
                          className={`adm-status-pill ${
                            u.isBlocked ? "st-cancelled" : "st-completed"
                          }`}
                        >
                          {u.isBlocked ? "Blocked" : "Active"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="adm-mobile-cards">
            {pagedRows.map((u) => {
              const uid = getUid(u);
              const m = metricsMap.get(uid) || {
                orders: [],
                spend: 0,
                lastDate: "",
              };
              return (
                <article
                  key={uid}
                  className={`adm-mobile-card ${selectedId === uid ? "is-selected" : ""}`}
                  onClick={() => setSelectedId(uid)}
                >
                  <div className="adm-mc-top">
                    <b>{u.name}</b>
                    <span
                      className={`adm-status-pill ${
                        u.isBlocked ? "st-cancelled" : "st-completed"
                      }`}
                    >
                      {u.isBlocked ? "Blocked" : "Active"}
                    </span>
                  </div>
                  <div className="adm-mc-meta tnum">
                    <span>{u.phone || "—"}</span>
                    <span>{u.email}</span>
                  </div>
                  <div className="adm-mc-foot tnum">
                    <span>
                      {m.orders.length} orders · {formatINRFull(m.spend)}
                    </span>
                    <button
                      type="button"
                      className="adm-mini-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(uid);
                      }}
                    >
                      View 360
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="adm-pagination">
            <span className="adm-muted-sm tnum">
              Page {page + 1} of {pageCount} · {filtered.length} customers
            </span>
            <div className="adm-page-btns">
              <button
                type="button"
                className="adm-secondary-btn"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="adm-secondary-btn"
                disabled={page + 1 >= pageCount}
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              >
                Next
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Customer 360 Drawer */}
      <Drawer
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedId(null)}
        title={selectedCustomer?.name || "Customer 360"}
        subtitle={
          selectedCustomer
            ? selectedCustomer.email || selectedCustomer.phone || "Customer profile"
            : undefined
        }
        size="lg"
        footer={
          selectedCustomer && (
            <>
              <button
                type="button"
                className="adm-primary-btn"
                onClick={() => {
                  const query =
                    selectedCustomer.phone || selectedCustomer.email || "";
                  setSelectedId(null);
                  onNavigate("phone-booking", { search: query });
                }}
              >
                <Icon name="phone" size={15} />
                <span>Create phone booking</span>
              </button>
              {canBlockUsers && (
                <button
                  type="button"
                  className={
                    selectedCustomer.isBlocked
                      ? "adm-secondary-btn"
                      : "adm-danger-btn"
                  }
                  onClick={() => setConfirmBlock(selectedCustomer)}
                >
                  {selectedCustomer.isBlocked ? "Unblock user" : "Block user"}
                </button>
              )}
            </>
          )
        }
      >
        {selectedCustomer && (
          <div className="adm-drawer-stack">
            <div className="adm-kpi-strip-3 tnum">
              <div className="adm-mini-stat">
                <small>Total orders</small>
                <b>{selectedData.orders.length}</b>
              </div>
              <div className="adm-mini-stat">
                <small>Lifetime spend</small>
                <b>{formatINRFull(selectedData.spend)}</b>
              </div>
              <div className="adm-mini-stat">
                <small>Support tickets</small>
                <b>{selectedData.tickets.length}</b>
              </div>
            </div>

            <div className="adm-detail-block">
              <h4>Account details</h4>
              <div className="adm-kv-list">
                <div className="adm-kv-row">
                  <span>Phone</span>
                  <div className="adm-copy-row">
                    <span className="tnum">
                      {selectedCustomer.phone || "—"}
                    </span>
                    {selectedCustomer.phone && (
                      <button
                        type="button"
                        className="adm-mini-btn"
                        onClick={async () => {
                          await copyTextToClipboard(
                            selectedCustomer.phone || ""
                          );
                          onNotify("Phone copied.");
                        }}
                      >
                        Copy
                      </button>
                    )}
                  </div>
                </div>
                <div className="adm-kv-row">
                  <span>Email</span>
                  <span>{selectedCustomer.email}</span>
                </div>
              </div>
            </div>

            <div className="adm-detail-block">
              <h4>Booking history ({selectedData.orders.length})</h4>
              {selectedData.orders.length === 0 ? (
                <p className="adm-muted-sm">No bookings recorded yet.</p>
              ) : (
                <ul className="adm-history-mini">
                  {selectedData.orders.map((b) => (
                    <li key={b._id}>
                      <button
                        type="button"
                        className="adm-queue-title"
                        onClick={() => onNavigate("bookings", { id: b._id })}
                      >
                        {b.serviceName}
                      </button>
                      <small className="tnum">
                        {formatDisplayDate(b.date)} · {formatINRFull(b.price)} · {b.status}
                      </small>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="adm-detail-block">
              <h4>Tickets ({selectedData.tickets.length})</h4>
              {selectedData.tickets.length === 0 ? (
                <p className="adm-muted-sm">No support tickets linked.</p>
              ) : (
                <ul className="adm-history-mini">
                  {selectedData.tickets.map((t) => (
                    <li key={t._id}>
                      <button
                        type="button"
                        className="adm-queue-title"
                        onClick={() => onNavigate("tickets", { id: t._id })}
                      >
                        {t.title}
                      </button>
                      <small>
                        {t.priority} · {t.status.replace("_", " ")}
                      </small>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {confirmBlock && (
        <ConfirmDialog
          open={true}
          title={
            confirmBlock.isBlocked
              ? `Unblock ${confirmBlock.name}?`
              : `Block ${confirmBlock.name}?`
          }
          message={
            confirmBlock.isBlocked
              ? "Restores login and booking privileges."
              : "Prevents this account from logging in or creating new orders."
          }
          confirmLabel={confirmBlock.isBlocked ? "Unblock" : "Block user"}
          danger={!confirmBlock.isBlocked}
          busy={busy}
          onCancel={() => setConfirmBlock(null)}
          onConfirm={() => handleToggleBlock(confirmBlock)}
        />
      )}
    </div>
  );
}

// ==================== STAFF (SUPPORT AGENTS) SCREEN ====================
interface StaffScreenProps {
  users: AuthUser[];
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function StaffScreen({ users, onRefresh, onNotify }: StaffScreenProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState<AuthUser | null>(null);

  const staffList = useMemo(
    () =>
      users.filter((u) => {
        const r = String(u.role || "").toLowerCase();
        return r === "support" || r === "admin";
      }),
    [users]
  );

  const handleCreateSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) {
      onNotify("Agent name and 10-digit phone number are required.", true);
      return;
    }
    const pwError = validateStrongPasswordClient(password, {
      email: email.trim(),
      phone: phone.trim(),
    });
    if (pwError) {
      onNotify(pwError, true);
      return;
    }
    setBusy(true);
    try {
      await createSupportAccount({
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        password,
      });
      onNotify("Support staff agent created.");
      setDrawerOpen(false);
      setName("");
      setPhone("");
      setEmail("");
      setPassword("");
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to create agent",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBlock = async (u: AuthUser) => {
    setBusy(true);
    try {
      await updateUserBlockStatus(getUid(u), !u.isBlocked);
      onNotify(`Updated access for ${u.name}.`);
      setConfirmToggle(null);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to update staff status",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Operations Staff & Support"
        description="Manage dispatch support agents and internal operations credentials."
        actions={
          <button
            type="button"
            className="adm-primary-btn"
            onClick={() => setDrawerOpen(true)}
          >
            <Icon name="plus" size={15} />
            <span>Add support agent</span>
          </button>
        }
      />

      {staffList.length === 0 ? (
        <section className="adm-panel-card">
          <div className="adm-panel-empty">
            No support or admin staff accounts found.
          </div>
        </section>
      ) : (
        <section className="adm-table-card has-mobile-cards">
          <div className="adm-table-scroll">
            <table className="adm-data-table tnum">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {staffList.map((st) => (
                  <tr key={getUid(st)}>
                    <td>
                      <b>{st.name}</b>
                    </td>
                    <td className="tnum">{st.phone || "—"}</td>
                    <td>{st.email}</td>
                    <td>
                      <span className="adm-chip-subtle">
                        {String(st.role).toUpperCase()}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`adm-status-pill ${
                          st.isBlocked ? "st-cancelled" : "st-completed"
                        }`}
                      >
                        {st.isBlocked ? "Blocked" : "Active"}
                      </span>
                    </td>
                    <td>
                      {String(st.role).toLowerCase() !== "admin" && (
                        <button
                          type="button"
                          className="adm-secondary-btn"
                          onClick={() => setConfirmToggle(st)}
                        >
                          {st.isBlocked ? "Restore" : "Block"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="adm-mobile-cards">
            {staffList.map((st) => (
              <article key={getUid(st)} className="adm-mobile-card">
                <div className="adm-mc-top">
                  <b>{st.name}</b>
                  <span
                    className={`adm-status-pill ${
                      st.isBlocked ? "st-cancelled" : "st-completed"
                    }`}
                  >
                    {st.isBlocked ? "Blocked" : "Active"}
                  </span>
                </div>
                <div className="adm-mc-meta tnum">
                  <span>{st.phone || "—"}</span>
                  <span>{String(st.role).toUpperCase()}</span>
                </div>
                <div className="adm-mc-foot">
                  <span className="adm-muted-sm">{st.email}</span>
                  {String(st.role).toLowerCase() !== "admin" && (
                    <button
                      type="button"
                      className="adm-secondary-btn"
                      onClick={() => setConfirmToggle(st)}
                    >
                      {st.isBlocked ? "Restore" : "Block"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <Drawer
        open={drawerOpen}
        dirty={Boolean(name || phone || email || password)}
        onClose={() => setDrawerOpen(false)}
        title="Add support agent"
        subtitle="Creates a staff account with access to dispatch and customer inbox"
        footer={
          <>
            <button
              type="button"
              className="adm-secondary-btn"
              onClick={() => setDrawerOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="adm-staff-form"
              className="adm-primary-btn"
              disabled={busy}
            >
              {busy ? (
                <>
                  <GearLoader size="sm" />
                  <span>Creating...</span>
                </>
              ) : (
                "Create support agent"
              )}
            </button>
          </>
        }
      >
        <form id="adm-staff-form" className="adm-form-stack" noValidate onSubmit={handleCreateSupport}>
          <TextInput
            label="Agent name"
            required
            autoComplete="name"
            placeholder="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <PhoneInput
            label="Phone number"
            required
            value={phone}
            onChange={setPhone}
          />
          <TextInput
            label="Work email (optional)"
            type="email"
            autoComplete="email"
            placeholder={COPY.placeholders.agentEmailSample}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <TextInput
            label="Initial password"
            required
            type="password"
            minLength={8}
            autoComplete="new-password"
            placeholder={COPY.placeholders.passwordMin8}
            helperText={COPY.helpers.passwordPolicy}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </form>
      </Drawer>

      {confirmToggle && (
        <ConfirmDialog
          open={true}
          title={`${confirmToggle.isBlocked ? "Restore" : "Block"} ${confirmToggle.name}?`}
          message="Changes portal login eligibility for this support agent."
          confirmLabel={confirmToggle.isBlocked ? "Restore" : "Block"}
          danger={!confirmToggle.isBlocked}
          busy={busy}
          onCancel={() => setConfirmToggle(null)}
          onConfirm={() => handleToggleBlock(confirmToggle)}
        />
      )}
    </div>
  );
}
