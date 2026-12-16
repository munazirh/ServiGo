import { useCallback, useEffect, useState } from "react";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { PaymentHoldBanner } from "../../shared/components/PaymentStateCard";
import {
  addBookingCharge,
  confirmBookingFinalAmount,
  createTechnicianPayLink,
  fetchBookingPaymentSummary,
  fetchProducts,
  fetchServices,
  recheckLedgerPayment,
  recordTechnicianCash,
  removeBookingCharge,
  verifyTechnicianCashCode,
} from "../../shared/services/api";
import type {
  BookingItem,
  BookingPaymentSummary,
  ProductItem,
  ServiceItem,
} from "../../types";

function inrFromPaise(paise: number) {
  const abs = Math.abs(Math.round(paise)) / 100;
  const formatted = abs.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return paise < 0 ? `-₹${formatted}` : `₹${formatted}`;
}

export function TechnicianJobPaymentsPanel({
  job,
  onNotify,
  onRefreshJobs,
  onSummaryChange,
}: {
  job: BookingItem;
  onNotify: (msg: string, isError?: boolean) => void;
  onRefreshJobs: () => Promise<void> | void;
  onSummaryChange?: (bookingId: string, summary: BookingPaymentSummary) => void;
}) {
  const [summary, setSummary] = useState<BookingPaymentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"none" | "extra" | "upi" | "cash">("none");
  const [busy, setBusy] = useState(false);

  // Extra charge form
  const [catalogServices, setCatalogServices] = useState<ServiceItem[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<ProductItem[]>([]);
  const [chargeType, setChargeType] = useState<"extra_service" | "part" | "custom">("extra_service");
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [chargeName, setChargeName] = useState("");
  const [chargeAmountInr, setChargeAmountInr] = useState("");
  const [chargeReason, setChargeReason] = useState("");

  // Online pay-link / QR
  const [payLinkInfo, setPayLinkInfo] = useState<{
    paymentId: string;
    payUrl: string;
    qrDataUrl: string;
  } | null>(null);

  // Cash collection & 4-digit code
  const [cashAmountInr, setCashAmountInr] = useState("");
  const [cashNote, setCashNote] = useState("");
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});

  const loadSummary = useCallback(async () => {
    try {
      const s = await fetchBookingPaymentSummary(job._id);
      setSummary(s);
      onSummaryChange?.(job._id, s);
      if (!cashAmountInr && s.totals.duePaise > 0) {
        setCashAmountInr(String(Number((s.totals.duePaise / 100).toFixed(2))));
      }
    } catch {
      // keep existing UI if offline briefly
    } finally {
      setLoading(false);
    }
  }, [job._id, cashAmountInr, onSummaryChange]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    const onSync = (evt: Event) => {
      const detail = (evt as CustomEvent<{ bookingId?: string }>).detail;
      if (detail?.bookingId === job._id) {
        void loadSummary();
      }
    };
    window.addEventListener("servigo:payment-sync", onSync);
    return () => window.removeEventListener("servigo:payment-sync", onSync);
  }, [job._id, loadSummary]);

  const openExtraMode = async () => {
    setMode(mode === "extra" ? "none" : "extra");
    if (catalogServices.length === 0) {
      try {
        const [svcs, prods] = await Promise.all([fetchServices(), fetchProducts()]);
        setCatalogServices(svcs.filter((s) => s.isActive));
        setCatalogProducts(prods);
      } catch {
        // manual custom entry always works
      }
    }
  };

  const handleAddCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(chargeAmountInr);
    if (!chargeName.trim() || !Number.isFinite(amt) || amt <= 0) {
      onNotify("Enter item name and valid positive amount.", true);
      return;
    }
    if (chargeReason.trim().length < 3) {
      onNotify("Please enter a brief reason (at least 3 chars).", true);
      return;
    }
    setBusy(true);
    try {
      const res = await addBookingCharge(job._id, {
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
      await Promise.all([loadSummary(), Promise.resolve(onRefreshJobs())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not add charge.", true);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmFinal = async () => {
    setBusy(true);
    try {
      await confirmBookingFinalAmount(job._id);
      onNotify("Final amount confirmed cleanly.");
      await Promise.all([loadSummary(), Promise.resolve(onRefreshJobs())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Cannot confirm final amount yet.", true);
    } finally {
      setBusy(false);
    }
  };

  const handleStartUpiCollect = async () => {
    setBusy(true);
    setMode("upi");
    try {
      const res = await createTechnicianPayLink(job._id, { method: "online_upi" });
      setPayLinkInfo({
        paymentId: res.payment.id,
        payUrl: res.payLink?.payUrl || "",
        qrDataUrl: res.payment.razorpay?.qrImageUrl || res.payLink?.qrDataUrl || "",
      });
      await loadSummary();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not generate UPI payment link.", true);
      setMode("none");
    } finally {
      setBusy(false);
    }
  };

  const handleRecordCash = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(cashAmountInr);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify("Enter cash amount received.", true);
      return;
    }
    setBusy(true);
    try {
      const res = await recordTechnicianCash(job._id, {
        amountPaise: Math.round(amt * 100),
        note: cashNote.trim() || "Cash collected at doorstep",
      });
      onNotify(res.message || "Cash recorded — ask customer to confirm or share their 4-digit code.");
      setCashNote("");
      setMode("none");
      await Promise.all([loadSummary(), Promise.resolve(onRefreshJobs())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not record cash.", true);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !summary) {
    return (
      <div className="tech-pay-panel">
        <GearLoader size="sm" label="Checking ledger..." />
      </div>
    );
  }

  if (!summary) return null;

  const pendingCashList = summary.payments.filter(
    (p) => p.method === "cash" && (p.status === "verifying" || p.status === "pending") && !p.cash?.confirmedByCustomer
  );
  const pendingApprovalCharges = summary.charges.filter((c) => c.status === "pending_customer_approval");
  const latestOnline = summary.payments.find(
    (p) => (p.method === "online_upi" || p.method === "online_other") && p.status !== "superseded"
  );

  return (
    <section className="tech-pay-panel" aria-label="Doorstep billing and payment">
      <div className="tech-pay-summary-row">
        <div>
          <span className="tech-pay-kicker">BILLING LEDGER</span>
          <strong className="tnum">
            Total {inrFromPaise(summary.totals.payablePaise)} · Paid {inrFromPaise(summary.totals.paidPaise)}
          </strong>
        </div>
        <span className={`tech-status-chip ${summary.totals.duePaise === 0 ? "is-completed" : "is-pending"}`}>
          {summary.totals.duePaise === 0 ? "Settled" : `Due ${inrFromPaise(summary.totals.duePaise)}`}
        </span>
      </div>

      {summary.charges.length > 0 && (
        <ul className="tech-charge-list">
          {summary.charges
            .filter((c) => c.status !== "removed")
            .map((c) => (
              <li key={c.chargeId} className="tech-charge-row">
                <div>
                  <span>{c.name}</span>
                  {c.status === "pending_customer_approval" && (
                    <small className="tech-tag-warn"> · Awaiting customer approval</small>
                  )}
                  {c.status === "declined" && (
                    <small className="tech-tag-err"> · Declined by customer</small>
                  )}
                </div>
                <div className="tech-charge-right">
                  <b className="tnum">{inrFromPaise(c.amountPaise)}</b>
                  {c.type !== "base_service" && (
                    <button
                      type="button"
                      className="tech-mini-remove"
                      title="Remove extra charge"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await removeBookingCharge(job._id, c.chargeId);
                          onNotify("Charge removed.");
                          await Promise.all([loadSummary(), Promise.resolve(onRefreshJobs())]);
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : "Could not remove.", true);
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

      {/* Pending cash confirmation with 4-digit customer code input */}
      {pendingCashList.map((cp) => (
        <div key={cp.id} className="tech-cash-wait-box">
          <b>Waiting for customer cash confirmation ({inrFromPaise(cp.amountPaise)})</b>
          <small>Customer can tap Yes in ServiGo OR share their 4-digit code:</small>
          <div className="tech-code-row">
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              className="tech-code-input tnum"
              placeholder="4-digit code"
              value={codeInputs[cp.id] || ""}
              onChange={(e) =>
                setCodeInputs((prev) => ({
                  ...prev,
                  [cp.id]: e.target.value.replace(/\D/g, "").slice(0, 4),
                }))
              }
            />
            <button
              type="button"
              className="tech-btn-primary"
              disabled={busy || (codeInputs[cp.id] || "").length !== 4}
              onClick={async () => {
                setBusy(true);
                try {
                  await verifyTechnicianCashCode(job._id, cp.id, codeInputs[cp.id] || "");
                  onNotify("Cash verified via customer 4-digit code!");
                  await Promise.all([loadSummary(), Promise.resolve(onRefreshJobs())]);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : "Incorrect confirmation code.", true);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Verify code
            </button>
          </div>
        </div>
      ))}

      {latestOnline && latestOnline.status !== "succeeded" && (
        <PaymentHoldBanner
          payment={latestOnline}
          rechecking={busy}
          onRecheck={async () => {
            setBusy(true);
            try {
              const r = await recheckLedgerPayment(latestOnline.id);
              onNotify(r.message);
              await Promise.all([loadSummary(), Promise.resolve(onRefreshJobs())]);
            } catch (err) {
              onNotify(err instanceof Error ? err.message : "Could not check status.", true);
            } finally {
              setBusy(false);
            }
          }}
          onRetry={summary.onlineAvailable ? () => void handleStartUpiCollect() : undefined}
        />
      )}

      {/* Quick actions row for variable pricing & payment */}
      <div className="tech-pay-actions">
        <button type="button" className="tech-btn-secondary" onClick={() => void openExtraMode()}>
          {mode === "extra" ? "Close extra form" : "+ Add extra / part"}
        </button>

        {!summary.finalAmountConfirmedAt && pendingApprovalCharges.length === 0 && (
          <button
            type="button"
            className="tech-btn-secondary"
            disabled={busy}
            onClick={() => void handleConfirmFinal()}
          >
            Confirm final ({inrFromPaise(summary.totals.payablePaise)})
          </button>
        )}

        {summary.totals.duePaise > 0 && (
          <>
            <button
              type="button"
              className="tech-btn-secondary"
              disabled={busy}
              onClick={() => {
                setCashAmountInr(String(Number((summary.totals.duePaise / 100).toFixed(2))));
                setMode(mode === "cash" ? "none" : "cash");
              }}
            >
              Collect Cash
            </button>
            {summary.onlineAvailable && (
              <button
                type="button"
                className="tech-btn-primary"
                disabled={busy}
                onClick={() => void handleStartUpiCollect()}
              >
                QR / UPI Link
              </button>
            )}
          </>
        )}
      </div>

      {mode === "extra" && (
        <form className="tech-sub-sheet" onSubmit={handleAddCharge}>
          <div className="tech-field">
            <label htmlFor={`ch-type-${job._id}`}>Charge type</label>
            <select
              id={`ch-type-${job._id}`}
              value={chargeType}
              onChange={(e) => {
                setChargeType(e.target.value as "extra_service" | "part" | "custom");
                setChargeName("");
                setChargeAmountInr("");
              }}
            >
              <option value="extra_service">Catalog Extra Service</option>
              <option value="part">Spare Part / Consumable</option>
              <option value="custom">Custom Field Charge</option>
            </select>
          </div>

          {chargeType === "extra_service" && catalogServices.length > 0 && (
            <div className="tech-field">
              <label htmlFor={`ch-svc-${job._id}`}>Select service</label>
              <select
                id={`ch-svc-${job._id}`}
                value={selectedServiceId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setSelectedServiceId(sid);
                  const found = catalogServices.find((s) => s._id === sid);
                  if (found) {
                    setChargeName(found.name);
                    setChargeAmountInr(String(found.price));
                  }
                }}
              >
                <option value="">Choose service...</option>
                {catalogServices.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name} (₹{s.price})
                  </option>
                ))}
              </select>
            </div>
          )}

          {chargeType === "part" && catalogProducts.length > 0 && (
            <div className="tech-field">
              <label htmlFor={`ch-prod-${job._id}`}>Select spare part</label>
              <select
                id={`ch-prod-${job._id}`}
                value={selectedProductId}
                onChange={(e) => {
                  const pid = e.target.value;
                  setSelectedProductId(pid);
                  const found = catalogProducts.find((p) => p._id === pid);
                  if (found) {
                    setChargeName(found.name);
                    setChargeAmountInr(String(found.price));
                  }
                }}
              >
                <option value="">Choose part...</option>
                {catalogProducts.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} (₹{p.price})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="tech-field">
            <label htmlFor={`ch-name-${job._id}`}>Item name</label>
            <input
              id={`ch-name-${job._id}`}
              value={chargeName}
              onChange={(e) => setChargeName(e.target.value)}
              placeholder="e.g. Copper pipe replacement (1.5m)"
            />
          </div>

          <div className="tech-field">
            <label htmlFor={`ch-amt-${job._id}`}>Amount (₹)</label>
            <input
              id={`ch-amt-${job._id}`}
              type="number"
              min="1"
              step="1"
              value={chargeAmountInr}
              onChange={(e) => setChargeAmountInr(e.target.value)}
              placeholder="350"
            />
          </div>

          <div className="tech-field">
            <label htmlFor={`ch-rsn-${job._id}`}>Reason (required for customer)</label>
            <input
              id={`ch-rsn-${job._id}`}
              value={chargeReason}
              onChange={(e) => setChargeReason(e.target.value)}
              placeholder="e.g. Damaged valve leaking during inspection"
            />
          </div>

          <button type="submit" className="tech-btn-primary" disabled={busy}>
            {busy ? "Saving..." : "Save extra item"}
          </button>
        </form>
      )}

      {mode === "cash" && (
        <form className="tech-sub-sheet" onSubmit={handleRecordCash}>
          <div className="tech-field">
            <label htmlFor={`cash-amt-${job._id}`}>Cash received from customer (₹)</label>
            <input
              id={`cash-amt-${job._id}`}
              type="number"
              min="1"
              step="0.01"
              value={cashAmountInr}
              onChange={(e) => setCashAmountInr(e.target.value)}
            />
          </div>
          <div className="tech-field">
            <label htmlFor={`cash-note-${job._id}`}>Optional note</label>
            <input
              id={`cash-note-${job._id}`}
              value={cashNote}
              onChange={(e) => setCashNote(e.target.value)}
              placeholder="e.g. Cash collected after testing"
            />
          </div>
          <button type="submit" className="tech-btn-primary" disabled={busy}>
            {busy ? "Recording..." : `Record ₹${cashAmountInr || 0} Cash`}
          </button>
        </form>
      )}

      {mode === "upi" && payLinkInfo && (
        <div className="tech-sub-sheet tech-qr-box">
          <b>Scan to pay {inrFromPaise(summary.totals.duePaise)}</b>
          {payLinkInfo.qrDataUrl && (
            <img
              src={payLinkInfo.qrDataUrl}
              alt="UPI payment QR code"
              className="tech-qr-img"
            />
          )}
          <div className="tech-pay-actions">
            <button
              type="button"
              className="tech-btn-secondary"
              onClick={() => {
                if (payLinkInfo.payUrl && navigator.clipboard) {
                  void navigator.clipboard.writeText(payLinkInfo.payUrl);
                  onNotify("Payment link copied — share via WhatsApp/SMS.");
                }
              }}
            >
              Copy link
            </button>
            <button type="button" className="tech-btn-ghost" onClick={() => setMode("none")}>
              Hide QR
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
