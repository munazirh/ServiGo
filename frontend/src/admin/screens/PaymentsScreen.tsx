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

function humanMethod(method: string) {
  switch (method) {
    case "online_upi":
      return "UPI / Online";
    case "online_other":
      return "Card / Net";
    case "cash":
      return "Cash";
    case "manual":
      return "Manual verified";
    default:
      return method;
  }
}

function statusPillMeta(status: string): { label: string; cls: string } {
  switch (status) {
    case "succeeded":
      return { label: "Succeeded", cls: "st-completed" };
    case "verifying":
      return { label: "Verifying", cls: "st-pending" };
    case "pending":
      return { label: "Pending", cls: "st-pending" };
    case "on_hold":
      return { label: "On hold", cls: "st-cancelled" };
    case "refund_pending":
      return { label: "Refund due", cls: "st-pending" };
    case "refunded":
    case "partially_refunded":
      return { label: "Refunded", cls: "st-assigned" };
    case "failed":
      return { label: "Failed", cls: "st-cancelled" };
    case "cancelled":
    case "superseded":
      return { label: "Closed", cls: "st-cancelled" };
    default:
      return { label: status, cls: "st-pending" };
  }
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

  const [refundOpen, setRefundOpen] = useState(false);
  const [refundInr, setRefundInr] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [overrideConfirm, setOverrideConfirm] = useState<{
    decision: "mark_succeeded" | "mark_failed" | "resolve_hold";
    reason: string;
  } | null>(null);
  const [overrideReasonDraft, setOverrideReasonDraft] = useState("");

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
    <div className="adm-stack">
      <AdminPageHeader
        title="Payments & Ledger"
        description="Track Razorpay orders, reconciliation holds, refunds, and technician cash-in-hand settlements."
        actions={
          capabilities.canManagePayments ? (
            <button
              type="button"
              className="adm-secondary-btn"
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

      <div className="adm-view-tabs" role="tablist" aria-label="Payments workspace views">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "ledger"}
          className={subTab === "ledger" ? "is-active" : ""}
          onClick={() => setSubTab("ledger")}
        >
          Payments ledger ({total})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "reconciliation"}
          className={subTab === "reconciliation" ? "is-active" : ""}
          onClick={() => setSubTab("reconciliation")}
        >
          Needs review ({reconData?.flagged.length ?? 0})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "cash"}
          className={subTab === "cash" ? "is-active" : ""}
          onClick={() => setSubTab("cash")}
        >
          Technician cash &amp; settlements
        </button>
      </div>

      {subTab === "ledger" && (
        <>
          <div className="adm-filter-card">
            <div className="adm-payments-filters">
              <SearchField
                value={search}
                onChange={(val) => {
                  setSearch(val);
                  setPage(1);
                }}
                placeholder="Search order ID, payment ID, or note..."
              />
              <SelectInput
                aria-label="Filter payment method"
                value={methodFilter}
                onChange={(e) => {
                  setMethodFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All methods</option>
                <option value="online_upi">UPI / Online</option>
                <option value="online_other">Card / Net</option>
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
            <div className="adm-status-chips">
              {[
                ["all", "All"],
                ["succeeded", "Succeeded"],
                ["verifying", "Verifying"],
                ["on_hold", "On hold"],
                ["refund_pending", "Refund due"],
                ["refunded", "Refunded"],
                ["failed", "Failed"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`adm-filter-chip ${statusFilter === key ? "is-active" : ""}`}
                  onClick={() => {
                    setStatusFilter(key);
                    setPage(1);
                  }}
                >
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={6} />
          ) : items.length === 0 ? (
            <AdminEmptyCard
              title="No payment transactions match"
              description="Try clearing your search or status filter."
            />
          ) : (
            <section className="adm-table-card has-mobile-cards">
              <div className="adm-table-scroll">
                <table className="adm-data-table tnum">
                  <thead>
                    <tr>
                      <th>Booking &amp; Customer</th>
                      <th>Method</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Gateway Ref</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((p) => {
                      const sMeta = statusPillMeta(p.status);
                      return (
                        <tr
                          key={p.id}
                          className="adm-row-clickable"
                          onClick={() => {
                            setSelectedPayment(p);
                            setRefundInr(String(Number((p.amountPaise / 100).toFixed(2))));
                          }}
                        >
                          <td data-label="Booking">
                            <div className="adm-cell-stack">
                              <strong>{p.bookingInfo?.serviceName || "Service"}</strong>
                              <span className="adm-muted-sub">
                                {p.customerInfo?.name || "Customer"} · #{String(p.booking).slice(-6).toUpperCase()}
                              </span>
                            </div>
                          </td>
                          <td data-label="Method">{humanMethod(p.method)}</td>
                          <td data-label="Amount">
                            <strong>{inrFromPaise(p.amountPaise)}</strong>
                          </td>
                          <td data-label="Status">
                            <span className={`adm-status-pill ${sMeta.cls}`}>
                              {sMeta.label}
                              {p.needsReview ? " · Review" : ""}
                            </span>
                          </td>
                          <td data-label="Ref">
                            {p.razorpay?.paymentId || p.razorpay?.orderId || "—"}
                          </td>
                          <td data-label="Date">{formatAbsoluteTime(p.createdAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 && (
                <div className="adm-pagination">
                  <button
                    type="button"
                    className="adm-secondary-btn"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <span className="tnum">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    className="adm-secondary-btn"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </button>
                </div>
              )}
            </section>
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
                  <strong>{reconData.gateway.configured ? "Active" : "Disabled (Cash only)"}</strong>
                </div>
                <div className="adm-kpi-mini">
                  <span>Signed webhook</span>
                  <strong>{reconData.gateway.webhookConfigured ? "Active" : "Not configured"}</strong>
                </div>
                <div className="adm-kpi-mini">
                  <span>QR mode</span>
                  <strong>{reconData.gateway.qrEnabled ? "UPI Merchant QR" : "Pay-link QR"}</strong>
                </div>
                <div className="adm-kpi-mini">
                  <span>Flagged / On hold</span>
                  <strong className="tnum">{reconData.flagged.length}</strong>
                </div>
              </div>

              <div className="adm-panel">
                <h3>Flagged &amp; disputed queue ({reconData.flagged.length})</h3>
                {reconData.flagged.length === 0 ? (
                  <p className="adm-muted-sub">All clear — no mismatched or disputed payments right now.</p>
                ) : (
                  <section className="adm-table-card has-mobile-cards">
                    <div className="adm-table-scroll">
                      <table className="adm-data-table tnum">
                        <thead>
                          <tr>
                            <th>Booking</th>
                            <th>Customer</th>
                            <th>Amount</th>
                            <th>Reason</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {reconData.flagged.map((p) => (
                            <tr key={p.id}>
                              <td data-label="Booking">
                                {p.bookingInfo?.serviceName || "Booking"} (#
                                {String(p.booking).slice(-6).toUpperCase()})
                              </td>
                              <td data-label="Customer">{p.customerInfo?.name || "Customer"}</td>
                              <td data-label="Amount">
                                {humanMethod(p.method)} · {inrFromPaise(p.amountPaise)}
                              </td>
                              <td data-label="Reason">{p.failureReason || p.note || "Needs review"}</td>
                              <td data-label="Action">
                                <button
                                  type="button"
                                  className="adm-mini-btn"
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
                  </section>
                )}
              </div>

              <div className="adm-panel">
                <h3>Recent Webhook Events ({reconData.recentWebhooks.length})</h3>
                {reconData.recentWebhooks.length === 0 ? (
                  <p className="adm-muted-sub">No webhook events recorded yet.</p>
                ) : (
                  <section className="adm-table-card has-mobile-cards">
                    <div className="adm-table-scroll">
                      <table className="adm-data-table tnum">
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
                              <td data-label="Event ID">{w.eventId}</td>
                              <td data-label="Type">{w.type}</td>
                              <td data-label="Status">
                                <span
                                  className={`adm-status-pill ${w.status === "processed" ? "st-completed" : "st-pending"}`}
                                >
                                  {w.status}
                                </span>
                              </td>
                              <td data-label="Received">{formatAbsoluteTime(w.receivedAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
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
                  <strong className="tnum">{inrFromPaise(cashLedger.totalCashInHandPaise)}</strong>
                </div>
                <div className="adm-kpi-mini">
                  <span>Recorded settlements</span>
                  <strong className="tnum">{cashLedger.settlements.length}</strong>
                </div>
              </div>

              <section className="adm-table-card has-mobile-cards">
                <div className="adm-table-scroll">
                  <table className="adm-data-table tnum">
                    <thead>
                      <tr>
                        <th>Technician</th>
                        <th>Collected</th>
                        <th>Settled</th>
                        <th>Cash in hand</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cashLedger.items.map((row) => (
                        <tr key={row.technicianId}>
                          <td data-label="Technician">
                            <div className="adm-cell-stack">
                              <strong>{row.name}</strong>
                              <span className="adm-muted-sub">
                                {row.city || "Local"} · {row.phone}
                              </span>
                            </div>
                          </td>
                          <td data-label="Collected">{inrFromPaise(row.collectedPaise)}</td>
                          <td data-label="Settled">{inrFromPaise(row.settledPaise)}</td>
                          <td data-label="Cash in hand">
                            <strong>{inrFromPaise(row.cashInHandPaise)}</strong>
                          </td>
                          <td data-label="Action">
                            {capabilities.canSettleCash && row.cashInHandPaise > 0 ? (
                              <button
                                type="button"
                                className="adm-mini-btn adm-mini-btn-accent"
                                onClick={() => {
                                  setSettleTech(row);
                                  setSettleInr(String(Number((row.cashInHandPaise / 100).toFixed(2))));
                                  setSettleNote("");
                                }}
                              >
                                Record settlement
                              </button>
                            ) : (
                              <span className="adm-muted-sub">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {cashLedger.settlements.length > 0 && (
                <div className="adm-panel">
                  <h3>Recent settlements</h3>
                  <section className="adm-table-card has-mobile-cards">
                    <div className="adm-table-scroll">
                      <table className="adm-data-table tnum">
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
                              <td data-label="Technician">{s.technicianName || "Technician"}</td>
                              <td data-label="Amount">{inrFromPaise(s.amountPaise)}</td>
                              <td data-label="Recorded by">{s.recordedByName}</td>
                              <td data-label="Note">{s.note}</td>
                              <td data-label="Date">{formatDisplayDate(s.date.slice(0, 10))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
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
            ? `${humanMethod(selectedPayment.method)} · Booking #${String(selectedPayment.booking).slice(-6).toUpperCase()}`
            : undefined
        }
      >
        {selectedPayment && (
          <div className="adm-stack">
            <div className="adm-detail-block">
              <div className="adm-kv-list">
                <div className="adm-kv-row">
                  <span>Status</span>
                  <span className={`adm-status-pill ${statusPillMeta(selectedPayment.status).cls}`}>
                    {statusPillMeta(selectedPayment.status).label}
                    {selectedPayment.needsReview ? " · Needs review" : ""}
                  </span>
                </div>
                <div className="adm-kv-row">
                  <span>Customer</span>
                  <strong>{selectedPayment.customerInfo?.name || selectedPayment.customer}</strong>
                </div>
                {selectedPayment.razorpay?.orderId && (
                  <div className="adm-kv-row">
                    <span>Razorpay Order</span>
                    <strong className="tnum">{selectedPayment.razorpay.orderId}</strong>
                  </div>
                )}
                {selectedPayment.razorpay?.paymentId && (
                  <div className="adm-kv-row">
                    <span>Razorpay Payment</span>
                    <strong className="tnum">{selectedPayment.razorpay.paymentId}</strong>
                  </div>
                )}
                {selectedPayment.razorpay?.vpaMasked && (
                  <div className="adm-kv-row">
                    <span>Payer VPA</span>
                    <strong className="tnum">{selectedPayment.razorpay.vpaMasked}</strong>
                  </div>
                )}
                {selectedPayment.failureReason && (
                  <div className="adm-kv-row">
                    <span>Notes</span>
                    <span>{selectedPayment.failureReason}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="adm-action-row">
              {selectedPayment.method !== "cash" && selectedPayment.method !== "manual" && (
                <button
                  type="button"
                  className="adm-secondary-btn"
                  disabled={busyAction}
                  onClick={() => void handleRecheck(selectedPayment.id)}
                >
                  Re-check Razorpay
                </button>
              )}
              {onNavigate && (
                <button
                  type="button"
                  className="adm-secondary-btn"
                  onClick={() => {
                    const bId = String(selectedPayment.booking);
                    setSelectedPayment(null);
                    onNavigate("bookings", { id: bId });
                  }}
                >
                  Open booking
                </button>
              )}
              {capabilities.canManagePayments &&
                ["succeeded", "partially_refunded", "refund_pending"].includes(selectedPayment.status) && (
                  <button
                    type="button"
                    className="adm-danger-btn"
                    onClick={() => setRefundOpen((v) => !v)}
                  >
                    Issue refund
                  </button>
                )}
            </div>

            {refundOpen && capabilities.canManagePayments && (
              <div className="adm-inline-card">
                <h4>Issue refund</h4>
                <div className="adm-field">
                  <label htmlFor="ref-inr">Refund amount (₹)</label>
                  <input
                    id="ref-inr"
                    type="number"
                    min="1"
                    step="0.01"
                    className="adm-input tnum"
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
                  className="adm-danger-btn"
                  disabled={busyAction}
                  onClick={() => void handleConfirmRefund()}
                >
                  {busyAction ? "Processing refund..." : "Confirm refund"}
                </button>
              </div>
            )}

            {capabilities.canManagePayments && selectedPayment.status !== "refunded" && (
              <div className="adm-inline-card">
                <h4>Manual status override</h4>
                <div className="adm-field">
                  <label htmlFor="ov-reason">Audit reason (min 5 chars)</label>
                  <input
                    id="ov-reason"
                    className="adm-input"
                    value={overrideReasonDraft}
                    onChange={(e) => setOverrideReasonDraft(e.target.value)}
                    placeholder="e.g. Verified bank statement credit"
                  />
                </div>
                <div className="adm-action-row">
                  <button
                    type="button"
                    className="adm-primary-btn"
                    disabled={overrideReasonDraft.trim().length < 5}
                    onClick={() =>
                      setOverrideConfirm({
                        decision: "mark_succeeded",
                        reason: overrideReasonDraft.trim(),
                      })
                    }
                  >
                    Mark succeeded
                  </button>
                  <button
                    type="button"
                    className="adm-danger-btn"
                    disabled={overrideReasonDraft.trim().length < 5}
                    onClick={() =>
                      setOverrideConfirm({
                        decision: "mark_failed",
                        reason: overrideReasonDraft.trim(),
                      })
                    }
                  >
                    Mark failed
                  </button>
                </div>
              </div>
            )}

            {selectedPayment.history && selectedPayment.history.length > 0 && (
              <div className="adm-detail-block">
                <h4>Status history</h4>
                <ul className="adm-timeline">
                  {selectedPayment.history.map((h, i) => (
                    <li key={`${h.at}-${i}`}>
                      <strong>
                        {h.from || "init"} &rarr; {h.to}
                      </strong>
                      <small className="tnum">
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

      <Drawer
        open={Boolean(settleTech)}
        onClose={() => setSettleTech(null)}
        title="Record cash settlement"
        subtitle={settleTech ? `${settleTech.name} · In hand ${inrFromPaise(settleTech.cashInHandPaise)}` : undefined}
      >
        {settleTech && (
          <form className="adm-stack" onSubmit={handleRecordSettlement}>
            <div className="adm-field">
              <label htmlFor="settle-amt">Amount handed over (₹)</label>
              <input
                id="settle-amt"
                type="number"
                min="1"
                step="0.01"
                className="adm-input tnum"
                value={settleInr}
                onChange={(e) => setSettleInr(e.target.value)}
              />
            </div>
            <div className="adm-field">
              <label htmlFor="settle-note">Reference / note</label>
              <TextareaInput
                id="settle-note"
                value={settleNote}
                onChange={(e) => setSettleNote(e.target.value)}
                placeholder="e.g. Office desk settlement or bank transfer UTR"
              />
            </div>
            <button type="submit" className="adm-primary-btn" disabled={busyAction}>
              {busyAction ? "Saving..." : "Confirm settlement"}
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
