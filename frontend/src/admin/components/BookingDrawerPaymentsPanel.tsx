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

export function BookingDrawerPaymentsPanel({
  booking,
  services = [],
  products = [],
  capabilities = getStaffCapabilities("admin"),
  onRefresh,
  onNotify,
}: {
  booking: BookingItem;
  services?: ServiceItem[];
  products?: ProductItem[];
  capabilities?: StaffCapabilities;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [summary, setSummary] = useState<BookingPaymentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"none" | "charge" | "manual">("none");
  const [busy, setBusy] = useState(false);

  // Add charge/discount state
  const [chargeType, setChargeType] = useState<
    "extra_service" | "part" | "custom" | "discount" | "adjustment"
  >("extra_service");
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [chargeName, setChargeName] = useState("");
  const [chargeAmountInr, setChargeAmountInr] = useState("");
  const [chargeReason, setChargeReason] = useState("");

  // Record manual payment state
  const [manualMethod, setManualMethod] = useState<"cash" | "manual">("manual");
  const [manualAmountInr, setManualAmountInr] = useState("");
  const [manualRef, setManualRef] = useState("");
  const [manualReason, setManualReason] = useState("");

  // Refund confirmation state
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
      onNotify("Enter item name and non-zero amount.", true);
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
      <div className="adm-drawer-section">
        <GearLoader size="sm" label="Loading payment ledger..." />
      </div>
    );
  }

  if (!summary) return null;

  return (
    <div className="adm-drawer-section">
      <div className="adm-detail-row">
        <h4>Variable pricing &amp; payment ledger</h4>
        <span className="adm-status-pill tone-assigned">{summary.paymentState}</span>
      </div>

      <div className="adm-ledger-box">
        <div className="adm-detail-row">
          <span>Payable total</span>
          <strong className="num">{inrFromPaise(summary.totals.payablePaise)}</strong>
        </div>
        <div className="adm-detail-row">
          <span>Verified paid</span>
          <strong className="num">{inrFromPaise(summary.totals.paidPaise)}</strong>
        </div>
        <div className="adm-detail-row">
          <span>Balance due</span>
          <strong className="num">{inrFromPaise(summary.totals.duePaise)}</strong>
        </div>
        {summary.totals.refundedPaise > 0 && (
          <div className="adm-detail-row">
            <span>Refunded</span>
            <strong className="num">{inrFromPaise(summary.totals.refundedPaise)}</strong>
          </div>
        )}
      </div>

      {summary.charges.length > 0 && (
        <ul className="adm-charge-list">
          {summary.charges
            .filter((c) => c.status !== "removed")
            .map((c) => (
              <li key={c.chargeId} className="adm-charge-row">
                <div>
                  <strong>{c.name}</strong>
                  <span className="adm-muted-sub">
                    {" "}
                    · {c.type} · {c.status}
                  </span>
                  {c.reason && <div className="adm-muted-sub">{c.reason}</div>}
                </div>
                <div className="adm-charge-right">
                  <span className="num">{inrFromPaise(c.amountPaise)}</span>
                  {capabilities.canManagePayments && c.type !== "base_service" && (
                    <button
                      type="button"
                      className="adm-btn-icon"
                      title="Remove charge"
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

      {capabilities.canManagePayments && (
        <div className="adm-action-row">
          <button
            type="button"
            className="adm-btn adm-btn-secondary"
            onClick={() => setMode(mode === "charge" ? "none" : "charge")}
          >
            {mode === "charge" ? "Cancel" : "+ Charge / Discount"}
          </button>
          {summary.totals.duePaise > 0 && (
            <button
              type="button"
              className="adm-btn adm-btn-secondary"
              onClick={() => {
                setManualAmountInr(String(Number((summary.totals.duePaise / 100).toFixed(2))));
                setMode(mode === "manual" ? "none" : "manual");
              }}
            >
              {mode === "manual" ? "Cancel" : "Record manual pay"}
            </button>
          )}
          {!summary.finalAmountConfirmedAt && (
            <button
              type="button"
              className="adm-btn adm-btn-primary"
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
          )}
        </div>
      )}

      {mode === "charge" && capabilities.canManagePayments && (
        <form className="adm-panel" onSubmit={handleAddCharge}>
          <div className="adm-field">
            <label htmlFor="adm-ch-type">Line type</label>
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
              <option value="adjustment">Manual Adjustment (+/-)</option>
            </SelectInput>
          </div>
          {chargeType === "extra_service" && services.length > 0 && (
            <div className="adm-field">
              <label htmlFor="adm-ch-svc">Catalog service</label>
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
              <label htmlFor="adm-ch-prod">Spare part</label>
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
                <option value="">Choose product...</option>
                {products.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} (₹{p.price})
                  </option>
                ))}
              </SelectInput>
            </div>
          )}
          <div className="adm-field">
            <label htmlFor="adm-ch-name">Label</label>
            <input
              id="adm-ch-name"
              className="adm-input"
              value={chargeName}
              onChange={(e) => setChargeName(e.target.value)}
              placeholder="e.g. Loyalty discount or Extra coil cleaning"
            />
          </div>
          <div className="adm-field">
            <label htmlFor="adm-ch-amt">Amount (₹)</label>
            <input
              id="adm-ch-amt"
              type="number"
              step="0.01"
              className="adm-input num"
              value={chargeAmountInr}
              onChange={(e) => setChargeAmountInr(e.target.value)}
            />
          </div>
          <div className="adm-field">
            <label htmlFor="adm-ch-rsn">Reason</label>
            <input
              id="adm-ch-rsn"
              className="adm-input"
              value={chargeReason}
              onChange={(e) => setChargeReason(e.target.value)}
              placeholder="Audit reason required"
            />
          </div>
          <button type="submit" className="adm-btn adm-btn-primary" disabled={busy}>
            {busy ? "Applying..." : "Apply line to ledger"}
          </button>
        </form>
      )}

      {mode === "manual" && capabilities.canManagePayments && (
        <form className="adm-panel" onSubmit={handleManualPay}>
          <div className="adm-field">
            <label htmlFor="adm-mp-method">Payment mode</label>
            <SelectInput
              id="adm-mp-method"
              value={manualMethod}
              onChange={(e) => setManualMethod(e.target.value as "cash" | "manual")}
            >
              <option value="manual">Verified UPI / Bank transfer</option>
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
              className="adm-input num"
              value={manualAmountInr}
              onChange={(e) => setManualAmountInr(e.target.value)}
            />
          </div>
          <div className="adm-field">
            <label htmlFor="adm-mp-ref">UTR / Reference (optional)</label>
            <input
              id="adm-mp-ref"
              className="adm-input num"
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
              placeholder="e.g. Received on merchant QR / office cash"
            />
          </div>
          <button type="submit" className="adm-btn adm-btn-primary" disabled={busy}>
            {busy ? "Recording..." : "Save verified payment"}
          </button>
        </form>
      )}

      {summary.payments.length > 0 && (
        <div className="adm-panel">
          <h5>Payment attempts ({summary.payments.length})</h5>
          <ul className="adm-charge-list">
            {summary.payments.map((p) => (
              <li key={p.id} className="adm-charge-row">
                <div>
                  <strong>
                    {p.method} · <span className="num">{inrFromPaise(p.amountPaise)}</span>
                  </strong>
                  <div className="adm-muted-sub num">
                    {p.status} · {formatAbsoluteTime(p.createdAt)}
                    {p.razorpay?.paymentId ? ` · ${p.razorpay.paymentId}` : ""}
                  </div>
                </div>
                <div className="adm-charge-right">
                  {p.method !== "cash" && p.method !== "manual" && p.status !== "succeeded" && (
                    <button
                      type="button"
                      className="adm-btn adm-btn-secondary"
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
                        className="adm-btn adm-btn-danger"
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
              </li>
            ))}
          </ul>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(refundTarget)}
        title="Confirm refund"
        message={
          refundTarget
            ? `Refund ${inrFromPaise(refundTarget.amountPaise)} (${refundTarget.method}) to customer? Enter reason below first.`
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
