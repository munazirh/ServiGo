import { useCallback, useEffect, useState } from "react";
import { Icon } from "../../components/Icons";
import { TableSkeleton } from "../../components/loading";
import { ConfirmDialog } from "../../components/ui";
import { getStaffCapabilities, type StaffCapabilities } from "../../shared/config/capabilities";
import type { CashLedgerTechnician, CashSettlementItem, PaymentLedgerItem } from "../../types";
import { AdminPageHeader } from "../components/AdminShell";
import { Drawer } from "../components/Drawer";
import { AdminEmptyCard } from "../components/ErrorBoundary";
import { SearchField, SelectInput, TextareaInput } from "../components/FormControls";
import { adminApi } from "../services/adminApiClient";
import type { AdminNavParams, AdminRoute, DateRangeState } from "../types";
import { formatAbsoluteTime, formatDisplayDate } from "../utils/format";

function inrFromPaise(paise: number) {
  const abs = Math.abs(Math.round(paise)) / 100;
  const formatted = abs.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return paise < 0 ? `-₹${formatted}` : `₹${formatted}`;
}

function statusPillTone(status: string) {
  if (status === "succeeded") return "tone-completed";
  if (status === "on_hold" || status === "refund_pending" || status === "verifying") return "tone-pending";
  if (status === "failed" || status === "cancelled" || status === "superseded") return "tone-cancelled";
  if (status === "refunded" || status === "partially_refunded") return "tone-assigned";
  return "tone-pending";
}

interface PaymentsScreenProps {
  dateRange: DateRangeState;
  params?: AdminNavParams;
  capabilities?: StaffCapabilities;
  onNavigate?: (route: AdminRoute, params?: AdminNavParams) => void;
  onRefreshAll?: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PaymentsScreen({
  dateRange,
  params,
  capabilities = getStaffCapabilities("admin"),
  onNavigate,
  onRefreshAll,
  onNotify,
}: PaymentsScreenProps) {
  const [subTab, setSubTab] = useState<"ledger" | "reconciliation" | "cash">(() =>
    params?.status === "on_hold" ? "reconciliation" : "ledger"
  );
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<PaymentLedgerItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState(params?.status || "all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [needsReviewFilter, setNeedsReviewFilter] = useState<"all" | "true" | "false">("all");
  const [search, setSearch] = useState(params?.search || "");

  const [reconData, setReconData] = useState<Awaited<
    ReturnType<typeof adminApi.getPaymentReconciliation>
  > | null>(null);
  const [cashLedger, setCashLedger] = useState<{
    items: CashLedgerTechnician[];
    totalCashInHandPaise: number;
    settlements: CashSettlementItem[];
  } | null>(null);

  const [selectedPayment, setSelectedPayment] = useState<PaymentLedgerItem | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Refund & override confirm modals
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundInr, setRefundInr] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [overrideConfirm, setOverrideConfirm] = useState<{
    decision: "mark_succeeded" | "mark_failed" | "resolve_hold";
    reason: string;
  } | null>(null);
  const [overrideReasonDraft, setOverrideReasonDraft] = useState("");

  // Technician cash settlement drawer
  const [settleTech, setSettleTech] = useState<CashLedgerTechnician | null>(null);
  const [settleInr, setSettleInr] = useState("");
  const [settleNote, setSettleNote] = useState("");

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const fromStr = dateRange.preset === "custom" ? dateRange.customFrom : undefined;
      const toStr = dateRange.preset === "custom" ? dateRange.customTo : undefined;
      const res = await adminApi.getPayments({
        page,
        limit: 20,
        status: statusFilter,
        method: methodFilter,
        needsReview: needsReviewFilter,
        search: search.trim() || undefined,
        from: fromStr,
        to: toStr,
      });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to load payments ledger.", true);
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, methodFilter, needsReviewFilter, search, dateRange, onNotify]);

  const loadReconciliation = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getPaymentReconciliation();
      setReconData(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to load reconciliation queue.", true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  const loadCashLedger = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getTechnicianCashLedger();
      setCashLedger(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to load technician cash ledger.", true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (subTab === "ledger") void loadLedger();
    else if (subTab === "reconciliation") void loadReconciliation();
    else void loadCashLedger();
  }, [subTab, loadLedger, loadReconciliation, loadCashLedger]);

  useEffect(() => {
    const onSync = () => {
      if (subTab === "ledger") void loadLedger();
      else if (subTab === "reconciliation") void loadReconciliation();
      else void loadCashLedger();
    };
    window.addEventListener("servigo:payment-sync", onSync);
    return () => window.removeEventListener("servigo:payment-sync", onSync);
  }, [subTab, loadLedger, loadReconciliation, loadCashLedger]);

  const handleRecheck = async (id: string) => {
    setBusyAction(true);
    try {
      const res = await adminApi.recheckPayment(id);
      onNotify(res.message);
      setSelectedPayment(res.payment);
      await Promise.all([loadLedger(), loadReconciliation(), Promise.resolve(onRefreshAll?.())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not check Razorpay status.", true);
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmRefund = async () => {
    if (!selectedPayment) return;
    const amtInr = Number(refundInr);
    if (!Number.isFinite(amtInr) || amtInr <= 0 || refundReason.trim().length < 3) {
      onNotify("Enter positive refund amount and reason (min 3 chars).", true);
      return;
    }
    setBusyAction(true);
    try {
      const res = await adminApi.refundPayment(selectedPayment.id, {
        amountPaise: Math.round(amtInr * 100),
        reason: refundReason.trim(),
      });
      onNotify(res.message);
      setSelectedPayment(res.payment);
      setRefundOpen(false);
      setRefundReason("");
      await Promise.all([loadLedger(), Promise.resolve(onRefreshAll?.())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Refund failed.", true);
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmOverride = async () => {
    if (!selectedPayment || !overrideConfirm) return;
    setBusyAction(true);
    try {
      const res = await adminApi.overridePayment(selectedPayment.id, overrideConfirm);
      onNotify(res.message);
      setSelectedPayment(res.payment);
      setOverrideConfirm(null);
      setOverrideReasonDraft("");
      await Promise.all([loadLedger(), loadReconciliation(), Promise.resolve(onRefreshAll?.())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Override failed.", true);
    } finally {
      setBusyAction(false);
    }
  };

  const handleRecordSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleTech) return;
    const amt = Number(settleInr);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify("Enter positive settlement amount.", true);
      return;
    }
    setBusyAction(true);
    try {
      const res = await adminApi.createCashSettlement(settleTech.technicianId, {
        amountPaise: Math.round(amt * 100),
        note: settleNote.trim() || "Cash deposited by technician",
      });
      onNotify(res.message);
      setSettleTech(null);
      setSettleNote("");
      await Promise.all([loadCashLedger(), Promise.resolve(onRefreshAll?.())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not record cash settlement.", true);
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Payments & Ledger"
        description="Inspect online Razorpay orders, reconciliation holds, refunds, and technician cash-in-hand settlements."
        actions={
          capabilities.canManagePayments ? (
            <button
              type="button"
              className="adm-btn adm-btn-secondary"
              onClick={() =>
                void adminApi
                  .downloadExportCsv(
                    `/admin/payments/export?status=${encodeURIComponent(statusFilter)}&method=${encodeURIComponent(methodFilter)}`,
                    `servigo-payments-${new Date().toISOString().slice(0, 10)}.csv`
                  )
                  .catch((err) =>
                    onNotify(err instanceof Error ? err.message : "Export failed.", true)
                  )
              }
            >
              <Icon name="arrow" size={16} /> Export CSV
            </button>
          ) : undefined
        }
      />

      <div className="adm-tab-bar" role="tablist" aria-label="Payments workspace views">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "ledger"}
          className={`adm-tab-btn ${subTab === "ledger" ? "is-active" : ""}`}
          onClick={() => setSubTab("ledger")}
        >
          Payments ledger ({total})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "reconciliation"}
          className={`adm-tab-btn ${subTab === "reconciliation" ? "is-active" : ""}`}
          onClick={() => setSubTab("reconciliation")}
        >
          Needs review &amp; webhooks
          {reconData && reconData.flagged.length > 0 && (
            <span className="adm-nav-badge">{reconData.flagged.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "cash"}
          className={`adm-tab-btn ${subTab === "cash" ? "is-active" : ""}`}
          onClick={() => setSubTab("cash")}
        >
          Technician cash &amp; settlements
        </button>
      </div>

      {subTab === "ledger" && (
        <>
          <div className="adm-filter-bar">
            <SearchField
              value={search}
              onChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
              placeholder="Search order ID, payment ID, or note..."
            />
            <SelectInput
              aria-label="Filter payment status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All statuses</option>
              <option value="succeeded">Succeeded</option>
              <option value="verifying">Verifying</option>
              <option value="pending">Pending</option>
              <option value="on_hold">On hold</option>
              <option value="refund_pending">Refund pending</option>
              <option value="refunded">Refunded</option>
              <option value="failed">Failed</option>
            </SelectInput>
            <SelectInput
              aria-label="Filter payment method"
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All methods</option>
              <option value="online_upi">Online / UPI</option>
              <option value="online_other">Online Card/Net</option>
              <option value="cash">Cash</option>
              <option value="manual">Manual verified</option>
            </SelectInput>
            <SelectInput
              aria-label="Filter review queue"
              value={needsReviewFilter}
              onChange={(e) => {
                setNeedsReviewFilter(e.target.value as "all" | "true" | "false");
                setPage(1);
              }}
            >
              <option value="all">Review: All</option>
              <option value="true">Needs review only</option>
              <option value="false">Clear only</option>
            </SelectInput>
          </div>

          {loading ? (
            <TableSkeleton rows={6} />
          ) : items.length === 0 ? (
            <AdminEmptyCard
              title="No payment transactions match"
              description="Try clearing your search or status filter."
            />
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Booking &amp; Customer</th>
                    <th>Method / Purpose</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Gateway Ref</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((p) => (
                    <tr
                      key={p.id}
                      className="adm-row-clickable"
                      onClick={() => {
                        setSelectedPayment(p);
                        setRefundInr(String(Number((p.amountPaise / 100).toFixed(2))));
                      }}
                    >
                      <td>
                        <div className="adm-cell-stack">
                          <strong>{p.bookingInfo?.serviceName || "Service"}</strong>
                          <span className="adm-muted-sub">
                            {p.customerInfo?.name || "Customer"} · #{String(p.booking).slice(-6).toUpperCase()}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="adm-cell-stack">
                          <span>{p.method}</span>
                          <span className="adm-muted-sub">{p.purpose}</span>
                        </div>
                      </td>
                      <td className="num">{inrFromPaise(p.amountPaise)}</td>
                      <td>
                        <span className={`adm-status-pill ${statusPillTone(p.status)}`}>
                          {p.status}
                          {p.needsReview ? " · REVIEW" : ""}
                        </span>
                      </td>
                      <td className="num">
                        {p.razorpay?.paymentId || p.razorpay?.orderId || "—"}
                      </td>
                      <td className="num">{formatAbsoluteTime(p.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {totalPages > 1 && (
                <div className="adm-pagination">
                  <button
                    type="button"
                    className="adm-btn adm-btn-secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <span className="num">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    className="adm-btn adm-btn-secondary"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {subTab === "reconciliation" && (
        <div className="adm-stack">
          {loading || !reconData ? (
            <TableSkeleton rows={5} />
          ) : (
            <>
              <div className="adm-kpi-strip">
                <div className="adm-kpi-mini">
                  <span>Razorpay gateway</span>
                  <strong>{reconData.gateway.configured ? "Active" : "Disabled (No keys)"}</strong>
                </div>
                <div className="adm-kpi-mini">
                  <span>Signed webhook</span>
                  <strong>{reconData.gateway.webhookConfigured ? "Configured" : "Not set"}</strong>
                </div>
                <div className="adm-kpi-mini">
                  <span>UPI Merchant QR</span>
                  <strong>{reconData.gateway.qrEnabled ? "Enabled" : "Pay-link QR fallback"}</strong>
                </div>
                <div className="adm-kpi-mini">
                  <span>Needs review / hold</span>
                  <strong className="num">{reconData.flagged.length}</strong>
                </div>
              </div>

              <div className="adm-panel">
                <h3>Flagged / On-hold queue ({reconData.flagged.length})</h3>
                {reconData.flagged.length === 0 ? (
                  <p className="adm-muted-sub">All clear — no mismatched or disputed payments right now.</p>
                ) : (
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th>Booking</th>
                          <th>Customer</th>
                          <th>Method &amp; Amount</th>
                          <th>Reason / Flag</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reconData.flagged.map((p) => (
                          <tr key={p.id}>
                            <td>
                              {p.bookingInfo?.serviceName || "Booking"} (#
                              {String(p.booking).slice(-6).toUpperCase()})
                            </td>
                            <td>{p.customerInfo?.name || "Customer"}</td>
                            <td className="num">
                              {p.method} · {inrFromPaise(p.amountPaise)}
                            </td>
                            <td>{p.failureReason || p.note || "Requires staff review"}</td>
                            <td>
                              <button
                                type="button"
                                className="adm-btn adm-btn-secondary"
                                onClick={() => setSelectedPayment(p)}
                              >
                                Inspect
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="adm-panel">
                <h3>Recent Webhook Events ({reconData.recentWebhooks.length})</h3>
                {reconData.recentWebhooks.length === 0 ? (
                  <p className="adm-muted-sub">No webhook events recorded yet.</p>
                ) : (
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th>Event ID</th>
                          <th>Type</th>
                          <th>Status</th>
                          <th>Received</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reconData.recentWebhooks.map((w) => (
                          <tr key={w.id}>
                            <td className="num">{w.eventId}</td>
                            <td>{w.type}</td>
                            <td>
                              <span className={`adm-status-pill ${statusPillTone(w.status === "processed" ? "succeeded" : "on_hold")}`}>
                                {w.status}
                              </span>
                            </td>
                            <td className="num">{formatAbsoluteTime(w.receivedAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {subTab === "cash" && (
        <div className="adm-stack">
          {loading || !cashLedger ? (
            <TableSkeleton rows={5} />
          ) : (
            <>
              <div className="adm-kpi-strip">
                <div className="adm-kpi-mini">
                  <span>Total cash with technicians</span>
                  <strong className="num">{inrFromPaise(cashLedger.totalCashInHandPaise)}</strong>
                </div>
                <div className="adm-kpi-mini">
                  <span>Recorded settlements</span>
                  <strong className="num">{cashLedger.settlements.length}</strong>
                </div>
              </div>

              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Technician</th>
                      <th>Collected Cash</th>
                      <th>Settled</th>
                      <th>Cash in Hand</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cashLedger.items.map((row) => (
                      <tr key={row.technicianId}>
                        <td>
                          <div className="adm-cell-stack">
                            <strong>{row.name}</strong>
                            <span className="adm-muted-sub">
                              {row.city || "Local"} · {row.phone}
                            </span>
                          </div>
                        </td>
                        <td className="num">{inrFromPaise(row.collectedPaise)}</td>
                        <td className="num">{inrFromPaise(row.settledPaise)}</td>
                        <td className="num">
                          <strong>{inrFromPaise(row.cashInHandPaise)}</strong>
                        </td>
                        <td>
                          {capabilities.canSettleCash && row.cashInHandPaise > 0 && (
                            <button
                              type="button"
                              className="adm-btn adm-btn-secondary"
                              onClick={() => {
                                setSettleTech(row);
                                setSettleInr(String(Number((row.cashInHandPaise / 100).toFixed(2))));
                                setSettleNote("");
                              }}
                            >
                              Record settlement
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {cashLedger.settlements.length > 0 && (
                <div className="adm-panel">
                  <h3>Recent cash settlements</h3>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th>Technician</th>
                          <th>Amount</th>
                          <th>Recorded by</th>
                          <th>Note</th>
                          <th>Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cashLedger.settlements.map((s) => (
                          <tr key={s.id}>
                            <td>{s.technicianName || "Technician"}</td>
                            <td className="num">{inrFromPaise(s.amountPaise)}</td>
                            <td>{s.recordedByName}</td>
                            <td>{s.note}</td>
                            <td className="num">{formatDisplayDate(s.date.slice(0, 10))}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Payment detail Drawer */}
      <Drawer
        open={Boolean(selectedPayment)}
        onClose={() => {
          setSelectedPayment(null);
          setRefundOpen(false);
        }}
        title={selectedPayment ? `Payment · ${inrFromPaise(selectedPayment.amountPaise)}` : "Payment"}
        subtitle={
          selectedPayment
            ? `${selectedPayment.method} · Booking #${String(selectedPayment.booking).slice(-6).toUpperCase()}`
            : undefined
        }
      >
        {selectedPayment && (
          <div className="adm-stack">
            <div className="adm-drawer-section">
              <div className="adm-detail-row">
                <span>Status</span>
                <span className={`adm-status-pill ${statusPillTone(selectedPayment.status)}`}>
                  {selectedPayment.status}
                  {selectedPayment.needsReview ? " · NEEDS REVIEW" : ""}
                </span>
              </div>
              <div className="adm-detail-row">
                <span>Customer</span>
                <strong>{selectedPayment.customerInfo?.name || selectedPayment.customer}</strong>
              </div>
              {selectedPayment.razorpay?.orderId && (
                <div className="adm-detail-row">
                  <span>Razorpay Order</span>
                  <strong className="num">{selectedPayment.razorpay.orderId}</strong>
                </div>
              )}
              {selectedPayment.razorpay?.paymentId && (
                <div className="adm-detail-row">
                  <span>Razorpay Payment</span>
                  <strong className="num">{selectedPayment.razorpay.paymentId}</strong>
                </div>
              )}
              {selectedPayment.razorpay?.vpaMasked && (
                <div className="adm-detail-row">
                  <span>Payer VPA</span>
                  <strong className="num">{selectedPayment.razorpay.vpaMasked}</strong>
                </div>
              )}
              {selectedPayment.failureReason && (
                <div className="adm-detail-row">
                  <span>Reason / Notes</span>
                  <span>{selectedPayment.failureReason}</span>
                </div>
              )}
            </div>

            <div className="adm-action-row">
              {selectedPayment.method !== "cash" && selectedPayment.method !== "manual" && (
                <button
                  type="button"
                  className="adm-btn adm-btn-secondary"
                  disabled={busyAction}
                  onClick={() => void handleRecheck(selectedPayment.id)}
                >
                  Re-check Razorpay
                </button>
              )}
              {onNavigate && (
                <button
                  type="button"
                  className="adm-btn adm-btn-ghost"
                  onClick={() => {
                    const bId = String(selectedPayment.booking);
                    setSelectedPayment(null);
                    onNavigate("bookings", { id: bId });
                  }}
                >
                  Open booking drawer
                </button>
              )}
              {capabilities.canManagePayments &&
                ["succeeded", "partially_refunded", "refund_pending"].includes(selectedPayment.status) && (
                  <button
                    type="button"
                    className="adm-btn adm-btn-danger"
                    onClick={() => setRefundOpen((v) => !v)}
                  >
                    Issue refund
                  </button>
                )}
            </div>

            {refundOpen && capabilities.canManagePayments && (
              <div className="adm-panel">
                <h4>Refund payment</h4>
                <div className="adm-field">
                  <label htmlFor="ref-inr">Refund amount (₹)</label>
                  <input
                    id="ref-inr"
                    type="number"
                    min="1"
                    step="0.01"
                    className="adm-input num"
                    value={refundInr}
                    onChange={(e) => setRefundInr(e.target.value)}
                  />
                </div>
                <div className="adm-field">
                  <label htmlFor="ref-reason">Reason</label>
                  <TextareaInput
                    id="ref-reason"
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="Reason for full or partial refund"
                  />
                </div>
                <button
                  type="button"
                  className="adm-btn adm-btn-danger"
                  disabled={busyAction}
                  onClick={() => void handleConfirmRefund()}
                >
                  {busyAction ? "Processing refund..." : "Confirm refund"}
                </button>
              </div>
            )}

            {capabilities.canManagePayments && selectedPayment.status !== "refunded" && (
              <div className="adm-panel">
                <h4>Admin manual status override</h4>
                <div className="adm-field">
                  <label htmlFor="ov-reason">Audit reason (min 5 chars)</label>
                  <input
                    id="ov-reason"
                    className="adm-input"
                    value={overrideReasonDraft}
                    onChange={(e) => setOverrideReasonDraft(e.target.value)}
                    placeholder="e.g. Verified bank statement credit / settled cash"
                  />
                </div>
                <div className="adm-action-row">
                  <button
                    type="button"
                    className="adm-btn adm-btn-primary"
                    disabled={overrideReasonDraft.trim().length < 5}
                    onClick={() =>
                      setOverrideConfirm({
                        decision: "mark_succeeded",
                        reason: overrideReasonDraft.trim(),
                      })
                    }
                  >
                    Override → Succeeded
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn-danger"
                    disabled={overrideReasonDraft.trim().length < 5}
                    onClick={() =>
                      setOverrideConfirm({
                        decision: "mark_failed",
                        reason: overrideReasonDraft.trim(),
                      })
                    }
                  >
                    Override → Failed
                  </button>
                </div>
              </div>
            )}

            {selectedPayment.history && selectedPayment.history.length > 0 && (
              <div className="adm-panel">
                <h4>Status history</h4>
                <ul className="adm-timeline">
                  {selectedPayment.history.map((h, i) => (
                    <li key={`${h.at}-${i}`}>
                      <strong>
                        {h.from || "init"} &rarr; {h.to}
                      </strong>
                      <small className="num">
                        {" "}
                        · {h.actorRole} · {formatAbsoluteTime(h.at)}
                      </small>
                      {h.note && <p>{h.note}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Technician Cash Settlement Drawer */}
      <Drawer
        open={Boolean(settleTech)}
        onClose={() => setSettleTech(null)}
        title="Record cash settlement"
        subtitle={settleTech ? `${settleTech.name} · In hand ${inrFromPaise(settleTech.cashInHandPaise)}` : undefined}
      >
        {settleTech && (
          <form className="adm-stack" onSubmit={handleRecordSettlement}>
            <div className="adm-field">
              <label htmlFor="settle-amt">Amount received from technician (₹)</label>
              <input
                id="settle-amt"
                type="number"
                min="1"
                step="0.01"
                className="adm-input num"
                value={settleInr}
                onChange={(e) => setSettleInr(e.target.value)}
              />
            </div>
            <div className="adm-field">
              <label htmlFor="settle-note">Settlement reference / note</label>
              <TextareaInput
                id="settle-note"
                value={settleNote}
                onChange={(e) => setSettleNote(e.target.value)}
                placeholder="e.g. Cash handed over at office desk / bank deposit UTR"
              />
            </div>
            <button type="submit" className="adm-btn adm-btn-primary" disabled={busyAction}>
              {busyAction ? "Saving settlement..." : "Confirm cash settlement"}
            </button>
          </form>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(overrideConfirm)}
        title="Confirm payment override"
        message={
          overrideConfirm
            ? `Apply "${overrideConfirm.decision}" on payment ${selectedPayment?.id}? Audit log records this permanently.`
            : ""
        }
        confirmLabel="Confirm override"
        danger={overrideConfirm?.decision === "mark_failed"}
        onConfirm={() => void handleConfirmOverride()}
        onCancel={() => setOverrideConfirm(null)}
      />
    </div>
  );
}
