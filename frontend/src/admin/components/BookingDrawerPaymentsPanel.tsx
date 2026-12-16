import { useCallback, useEffect, useState } from "react";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { ConfirmDialog } from "../../components/ui";
import { getStaffCapabilities, type StaffCapabilities } from "../../shared/config/capabilities";
import type {
  BookingItem,
  BookingPaymentSummary,
  PaymentLedgerItem,
  ProductItem,
  ServiceItem,
} from "../../types";
import { adminApi } from "../services/adminApiClient";
import { formatAbsoluteTime } from "../utils/format";
import { SelectInput } from "./FormControls";

function inrFromPaise(paise: number) {
  const abs = Math.abs(Math.round(paise)) / 100;
  const formatted = abs.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return paise < 0 ? `-₹${formatted}` : `₹${formatted}`;
}

function humanChargeType(type: string) {
  switch (type) {
    case "base_service":
      return "Quote";
    case "extra_service":
      return "Extra";
    case "part":
      return "Part";
    case "discount":
      return "Discount";
    case "adjustment":
      return "Adjust";
    default:
      return "Charge";
  }
}

function humanPaymentMethod(method: string) {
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
      return method.toUpperCase();
  }
}

function paymentPillMeta(status: string): { label: string; cls: string } {
  switch (status) {
    case "paid":
    case "succeeded":
      return { label: "Paid", cls: "st-completed" };
    case "partially_paid":
      return { label: "Partial", cls: "st-assigned" };
    case "verifying":
      return { label: "Verifying", cls: "st-pending" };
    case "pending":
    case "unpaid":
      return { label: "Unpaid", cls: "st-pending" };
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

export function BookingDrawerPaymentsPanel({
  booking,
  services = [],
  products = [],
  capabilities = getStaffCapabilities("admin"),
  busyExternal = false,
  onVerifyLegacyPayment,
  onCopyReference,
  onRefresh,
  onNotify,
}: {
  booking: BookingItem;
  services?: ServiceItem[];
  products?: ProductItem[];
  capabilities?: StaffCapabilities;
  busyExternal?: boolean;
  onVerifyLegacyPayment?: (status: "paid" | "pending") => Promise<void> | void;
  onCopyReference?: (val: string) => Promise<void> | void;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [summary, setSummary] = useState<BookingPaymentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"none" | "charge" | "manual">("none");
  const [busy, setBusy] = useState(false);

  const [chargeType, setChargeType] = useState<
    "extra_service" | "part" | "custom" | "discount" | "adjustment"
  >("extra_service");
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [chargeName, setChargeName] = useState("");
  const [chargeAmountInr, setChargeAmountInr] = useState("");
  const [chargeReason, setChargeReason] = useState("");

  const [manualMethod, setManualMethod] = useState<"cash" | "manual">("manual");
  const [manualAmountInr, setManualAmountInr] = useState("");
  const [manualRef, setManualRef] = useState("");
  const [manualReason, setManualReason] = useState("");

  const [refundTarget, setRefundTarget] = useState<PaymentLedgerItem | null>(null);
  const [refundReason, setRefundReason] = useState("");

  const loadSummary = useCallback(async () => {
    try {
      const res = await adminApi.getBookingPaymentSummary(booking._id);
      setSummary(res);
      if (!manualAmountInr && res.totals.duePaise > 0) {
        setManualAmountInr(String(Number((res.totals.duePaise / 100).toFixed(2))));
      }
    } catch {
      // fall back quietly
    } finally {
      setLoading(false);
    }
  }, [booking._id, manualAmountInr]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    const onSync = (evt: Event) => {
      const detail = (evt as CustomEvent<{ bookingId?: string }>).detail;
      if (detail?.bookingId === booking._id) {
        void loadSummary();
      }
    };
    window.addEventListener("servigo:payment-sync", onSync);
    return () => window.removeEventListener("servigo:payment-sync", onSync);
  }, [booking._id, loadSummary]);

  const handleAddCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(chargeAmountInr);
    if (!chargeName.trim() || !Number.isFinite(amt) || amt === 0) {
      onNotify("Enter item label and non-zero amount.", true);
      return;
    }
    if (chargeReason.trim().length < 3) {
      onNotify("Reason is required (min 3 characters).", true);
      return;
    }
    setBusy(true);
    try {
      const res = await adminApi.addBookingCharge(booking._id, {
        type: chargeType,
        name: chargeName.trim(),
        serviceId: chargeType === "extra_service" && selectedServiceId ? selectedServiceId : null,
        productId: chargeType === "part" && selectedProductId ? selectedProductId : null,
        amountPaise: Math.round(amt * 100),
        reason: chargeReason.trim(),
      });
      onNotify(res.message);
      setChargeName("");
      setChargeAmountInr("");
      setChargeReason("");
      setSelectedServiceId("");
      setSelectedProductId("");
      setMode("none");
      await Promise.all([loadSummary(), Promise.resolve(onRefresh())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not add charge.", true);
    } finally {
      setBusy(false);
    }
  };

  const handleManualPay = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(manualAmountInr);
    if (!Number.isFinite(amt) || amt <= 0 || manualReason.trim().length < 3) {
      onNotify("Enter valid amount and reason (min 3 chars).", true);
      return;
    }
    setBusy(true);
    try {
      const res = await adminApi.recordManualBookingPayment(booking._id, {
        method: manualMethod,
        amountPaise: Math.round(amt * 100),
        reference: manualRef.trim() || undefined,
        reason: manualReason.trim(),
      });
      onNotify(res.message);
      setManualRef("");
      setManualReason("");
      setMode("none");
      await Promise.all([loadSummary(), Promise.resolve(onRefresh())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not record manual payment.", true);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRefund = async () => {
    if (!refundTarget || refundReason.trim().length < 3) {
      onNotify("Enter a refund reason (min 3 chars).", true);
      return;
    }
    setBusy(true);
    try {
      const res = await adminApi.refundPayment(refundTarget.id, {
        amountPaise: refundTarget.amountPaise,
        reason: refundReason.trim(),
      });
      onNotify(res.message);
      setRefundTarget(null);
      setRefundReason("");
      await Promise.all([loadSummary(), Promise.resolve(onRefresh())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Refund failed.", true);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !summary) {
    return (
      <div className="adm-detail-block">
        <GearLoader size="sm" label="Loading billing..." />
      </div>
    );
  }

  if (!summary) return null;

  const stateMeta = paymentPillMeta(summary.paymentState);

  return (
    <div className="adm-detail-block">
      <div className="adm-billing-head">
        <h4>Billing &amp; payments</h4>
        <div className="adm-billing-badges">
          <span className="adm-chip-subtle">{booking.paymentMethod.toUpperCase()}</span>
          <span className={`adm-status-pill ${stateMeta.cls}`}>{stateMeta.label}</span>
        </div>
      </div>

      {/* Compact 3-cell financial bar */}
      <div className="adm-billing-strip">
        <div className="adm-billing-cell">
          <span>Total payable</span>
          <strong className="tnum">{inrFromPaise(summary.totals.payablePaise)}</strong>
        </div>
        <div className="adm-billing-cell">
          <span>Verified paid</span>
          <strong className="tnum">{inrFromPaise(summary.totals.paidPaise)}</strong>
        </div>
        <div className="adm-billing-cell">
          <span>Balance due</span>
          <strong className={`tnum ${summary.totals.duePaise > 0 ? "is-due" : ""}`}>
            {inrFromPaise(summary.totals.duePaise)}
          </strong>
        </div>
      </div>

      {/* Compact gateway / legacy verification row */}
      <div className="adm-kv-list">
        {booking.paymentReference && (
          <div className="adm-kv-row">
            <span>{booking.paymentVerificationMethod === "razorpay" ? "Razorpay ID" : "Ref / UTR"}</span>
            <div className="adm-copy-row">
              <span className="tnum">{booking.paymentReference}</span>
              {onCopyReference && (
                <button
                  type="button"
                  className="adm-mini-btn"
                  onClick={() => void onCopyReference(booking.paymentReference || "")}
                >
                  Copy
                </button>
              )}
            </div>
          </div>
        )}
        {booking.declineReason && (
          <div className="adm-kv-row">
            <span>Last decline</span>
            <span>{booking.declineReason}</span>
          </div>
        )}
        {onVerifyLegacyPayment && (
          <div className="adm-kv-row">
            <span>Verification</span>
            <div className="adm-copy-row">
              <button
                type="button"
                className={`adm-mini-btn ${booking.paymentStatus === "paid" && booking.paymentVerifiedAt ? "adm-mini-btn-accent" : ""}`}
                disabled={busyExternal || busy || (booking.paymentStatus === "paid" && Boolean(booking.paymentVerifiedAt))}
                onClick={() => void onVerifyLegacyPayment("paid")}
              >
                {booking.paymentStatus === "paid" && booking.paymentVerifiedAt ? "Verified ✓" : "Verify paid"}
              </button>
              {booking.paymentStatus === "paid" && (
                <button
                  type="button"
                  className="adm-mini-btn"
                  disabled={busyExternal || busy}
                  onClick={() => void onVerifyLegacyPayment("pending")}
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Itemized Charges */}
      {summary.charges.length > 0 && (
        <ul className="adm-charge-list">
          {summary.charges
            .filter((c) => c.status !== "removed")
            .map((c) => (
              <li key={c.chargeId} className="adm-charge-row">
                <div className="adm-charge-meta">
                  <div className="adm-charge-title-row">
                    <span className="adm-charge-tag">{humanChargeType(c.type)}</span>
                    <strong>{c.name}</strong>
                    {c.status === "pending_customer_approval" && (
                      <span className="adm-chip-warn">Needs customer OK</span>
                    )}
                    {c.status === "declined" && (
                      <span className="adm-chip-subtle">Declined</span>
                    )}
                  </div>
                  {c.reason && c.type !== "base_service" && (
                    <span className="adm-muted-sub">{c.reason}</span>
                  )}
                </div>
                <div className="adm-charge-right">
                  <strong className="tnum">{inrFromPaise(c.amountPaise)}</strong>
                  {capabilities.canManagePayments && c.type !== "base_service" && (
                    <button
                      type="button"
                      className="adm-btn-icon"
                      aria-label={`Remove ${c.name}`}
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await adminApi.removeBookingCharge(booking._id, c.chargeId);
                          onNotify("Charge line removed.");
                          await Promise.all([loadSummary(), Promise.resolve(onRefresh())]);
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : "Could not remove line.", true);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      <Icon name="close" size={14} />
                    </button>
                  )}
                </div>
              </li>
            ))}
        </ul>
      )}

      {/* Styled button toolbar */}
      {capabilities.canManagePayments && (
        <div className="adm-action-row">
          <button
            type="button"
            className="adm-mini-btn"
            onClick={() => setMode(mode === "charge" ? "none" : "charge")}
          >
            {mode === "charge" ? "Close charge form" : "+ Add charge"}
          </button>
          {summary.totals.duePaise > 0 && (
            <button
              type="button"
              className="adm-mini-btn"
              onClick={() => {
                setManualAmountInr(String(Number((summary.totals.duePaise / 100).toFixed(2))));
                setMode(mode === "manual" ? "none" : "manual");
              }}
            >
              {mode === "manual" ? "Close pay form" : "Record payment"}
            </button>
          )}
          {!summary.finalAmountConfirmedAt ? (
            <button
              type="button"
              className="adm-mini-btn adm-mini-btn-accent"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await adminApi.confirmBookingFinalAmount(booking._id);
                  onNotify("Final booking amount confirmed.");
                  await Promise.all([loadSummary(), Promise.resolve(onRefresh())]);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : "Cannot confirm final amount.", true);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Confirm final amount
            </button>
          ) : (
            <span className="adm-chip-subtle">Final bill confirmed ✓</span>
          )}
        </div>
      )}

      {mode === "charge" && capabilities.canManagePayments && (
        <form className="adm-inline-card" onSubmit={handleAddCharge}>
          <div className="adm-inline-grid-2">
            <div className="adm-field">
              <label htmlFor="adm-ch-type">Type</label>
              <SelectInput
                id="adm-ch-type"
                value={chargeType}
                onChange={(e) => {
                  setChargeType(
                    e.target.value as "extra_service" | "part" | "custom" | "discount" | "adjustment"
                  );
                  setChargeName("");
                  setChargeAmountInr("");
                }}
              >
                <option value="extra_service">Extra Service</option>
                <option value="part">Spare Part</option>
                <option value="custom">Custom Addition</option>
                <option value="discount">Discount (-)</option>
                <option value="adjustment">Adjustment (+/-)</option>
              </SelectInput>
            </div>
            <div className="adm-field">
              <label htmlFor="adm-ch-amt">Amount (₹)</label>
              <input
                id="adm-ch-amt"
                type="number"
                step="0.01"
                className="adm-input tnum"
                value={chargeAmountInr}
                onChange={(e) => setChargeAmountInr(e.target.value)}
                placeholder="350"
              />
            </div>
          </div>

          {chargeType === "extra_service" && services.length > 0 && (
            <div className="adm-field">
              <label htmlFor="adm-ch-svc">Catalog service (optional)</label>
              <SelectInput
                id="adm-ch-svc"
                value={selectedServiceId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setSelectedServiceId(sid);
                  const found = services.find((s) => s._id === sid);
                  if (found) {
                    setChargeName(found.name);
                    setChargeAmountInr(String(found.price));
                  }
                }}
              >
                <option value="">Choose service...</option>
                {services.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name} (₹{s.price})
                  </option>
                ))}
              </SelectInput>
            </div>
          )}

          {chargeType === "part" && products.length > 0 && (
            <div className="adm-field">
              <label htmlFor="adm-ch-prod">Spare part (optional)</label>
              <SelectInput
                id="adm-ch-prod"
                value={selectedProductId}
                onChange={(e) => {
                  const pid = e.target.value;
                  setSelectedProductId(pid);
                  const found = products.find((p) => p._id === pid);
                  if (found) {
                    setChargeName(found.name);
                    setChargeAmountInr(String(found.price));
                  }
                }}
              >
                <option value="">Choose part...</option>
                {products.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} (₹{p.price})
                  </option>
                ))}
              </SelectInput>
            </div>
          )}

          <div className="adm-inline-grid-2">
            <div className="adm-field">
              <label htmlFor="adm-ch-name">Label</label>
              <input
                id="adm-ch-name"
                className="adm-input"
                value={chargeName}
                onChange={(e) => setChargeName(e.target.value)}
                placeholder="e.g. Copper pipe"
              />
            </div>
            <div className="adm-field">
              <label htmlFor="adm-ch-rsn">Reason</label>
              <input
                id="adm-ch-rsn"
                className="adm-input"
                value={chargeReason}
                onChange={(e) => setChargeReason(e.target.value)}
                placeholder="Audit reason"
              />
            </div>
          </div>

          <div className="adm-action-row">
            <button type="submit" className="adm-primary-btn" disabled={busy}>
              {busy ? "Saving..." : "Apply to bill"}
            </button>
            <button type="button" className="adm-secondary-btn" onClick={() => setMode("none")}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {mode === "manual" && capabilities.canManagePayments && (
        <form className="adm-inline-card" onSubmit={handleManualPay}>
          <div className="adm-inline-grid-2">
            <div className="adm-field">
              <label htmlFor="adm-mp-method">Mode</label>
              <SelectInput
                id="adm-mp-method"
                value={manualMethod}
                onChange={(e) => setManualMethod(e.target.value as "cash" | "manual")}
              >
                <option value="manual">Verified UPI / Bank</option>
                <option value="cash">Cash collected</option>
              </SelectInput>
            </div>
            <div className="adm-field">
              <label htmlFor="adm-mp-amt">Amount (₹)</label>
              <input
                id="adm-mp-amt"
                type="number"
                min="1"
                step="0.01"
                className="adm-input tnum"
                value={manualAmountInr}
                onChange={(e) => setManualAmountInr(e.target.value)}
              />
            </div>
          </div>
          <div className="adm-inline-grid-2">
            <div className="adm-field">
              <label htmlFor="adm-mp-ref">UTR / Ref (optional)</label>
              <input
                id="adm-mp-ref"
                className="adm-input tnum"
                value={manualRef}
                onChange={(e) => setManualRef(e.target.value)}
              />
            </div>
            <div className="adm-field">
              <label htmlFor="adm-mp-rsn">Audit reason</label>
              <input
                id="adm-mp-rsn"
                className="adm-input"
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
                placeholder="Received on desk"
              />
            </div>
          </div>
          <div className="adm-action-row">
            <button type="submit" className="adm-primary-btn" disabled={busy}>
              {busy ? "Saving..." : "Save payment"}
            </button>
            <button type="button" className="adm-secondary-btn" onClick={() => setMode("none")}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Payment transactions */}
      {summary.payments.length > 0 && (
        <div className="adm-stack">
          <span className="adm-muted-sub">Transactions ({summary.payments.length})</span>
          {summary.payments.map((p) => {
            const pMeta = paymentPillMeta(p.status);
            return (
              <div key={p.id} className="adm-tx-row">
                <div className="adm-tx-meta">
                  <strong>
                    {humanPaymentMethod(p.method)} &middot;{" "}
                    <span className="tnum">{inrFromPaise(p.amountPaise)}</span>
                  </strong>
                  <span className="adm-muted-sub tnum">
                    {formatAbsoluteTime(p.createdAt)}
                    {p.razorpay?.paymentId ? ` · ${p.razorpay.paymentId}` : ""}
                  </span>
                </div>
                <div className="adm-action-row">
                  <span className={`adm-status-pill ${pMeta.cls}`}>{pMeta.label}</span>
                  {p.method !== "cash" && p.method !== "manual" && p.status !== "succeeded" && (
                    <button
                      type="button"
                      className="adm-mini-btn"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const r = await adminApi.recheckPayment(p.id);
                          onNotify(r.message);
                          await Promise.all([loadSummary(), Promise.resolve(onRefresh())]);
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : "Re-check failed.", true);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Re-check
                    </button>
                  )}
                  {capabilities.canManagePayments &&
                    ["succeeded", "partially_refunded", "refund_pending"].includes(p.status) && (
                      <button
                        type="button"
                        className="adm-mini-btn adm-mini-btn-danger"
                        disabled={busy}
                        onClick={() => {
                          setRefundTarget(p);
                          setRefundReason("");
                        }}
                      >
                        Refund
                      </button>
                    )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(refundTarget)}
        title="Confirm refund"
        message={
          refundTarget
            ? `Refund ${inrFromPaise(refundTarget.amountPaise)} (${humanPaymentMethod(refundTarget.method)}) to customer? Enter reason below.`
            : ""
        }
        confirmLabel="Refund payment"
        danger
        onConfirm={() => void handleConfirmRefund()}
        onCancel={() => setRefundTarget(null)}
      >
        {refundTarget && (
          <input
            type="text"
            className="adm-input"
            placeholder="Refund reason (required, min 3 chars)"
            value={refundReason}
            onChange={(e) => setRefundReason(e.target.value)}
          />
        )}
      </ConfirmDialog>
    </div>
  );
}
