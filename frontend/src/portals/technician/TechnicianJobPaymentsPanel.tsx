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

function techChargeTag(type: string) {
  if (type === "base_service") return "Quote";
  if (type === "extra_service") return "Extra";
  if (type === "part") return "Part";
  if (type === "discount") return "Discount";
  return "Charge";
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
  const [sheet, setSheet] = useState<"none" | "extra" | "collect">("none");
  const [collectMode, setCollectMode] = useState<"cash" | "upi">("cash");
  const [busy, setBusy] = useState(false);

  const [catalogServices, setCatalogServices] = useState<ServiceItem[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<ProductItem[]>([]);
  const [chargeType, setChargeType] = useState<"extra_service" | "part" | "custom">("extra_service");
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [chargeName, setChargeName] = useState("");
  const [chargeAmountInr, setChargeAmountInr] = useState("");
  const [chargeReason, setChargeReason] = useState("");

  const [payLinkInfo, setPayLinkInfo] = useState<{
    paymentId: string;
    payUrl: string;
    qrDataUrl: string;
  } | null>(null);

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

  const toggleExtraSheet = async () => {
    if (sheet === "extra") {
      setSheet("none");
      return;
    }
    setSheet("extra");
    if (catalogServices.length === 0) {
      try {
        const [svcs, prods] = await Promise.all([fetchServices(), fetchProducts()]);
        setCatalogServices(svcs.filter((s) => s.isActive));
        setCatalogProducts(prods);
      } catch {
        // custom charge still works offline
      }
    }
  };

  const generateQrLink = async () => {
    setBusy(true);
    setCollectMode("upi");
    try {
      const res = await createTechnicianPayLink(job._id, { method: "online_upi" });
      setPayLinkInfo({
        paymentId: res.payment.id,
        payUrl: res.payLink?.payUrl || "",
        qrDataUrl: res.payment.razorpay?.qrImageUrl || res.payLink?.qrDataUrl || "",
      });
      await loadSummary();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not generate UPI QR.", true);
    } finally {
      setBusy(false);
    }
  };

  const handleAddCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(chargeAmountInr);
    if (!chargeName.trim() || !Number.isFinite(amt) || amt <= 0) {
      onNotify("Enter item name and positive amount.", true);
      return;
    }
    if (chargeReason.trim().length < 3) {
      onNotify("Enter a short reason (min 3 characters).", true);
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
      setSheet("none");
      await Promise.all([loadSummary(), Promise.resolve(onRefreshJobs())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not add item.", true);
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
      onNotify(res.message || "Cash recorded — ask customer to confirm.");
      setCashNote("");
      setSheet("none");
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
        <GearLoader size="sm" label="Loading billing..." />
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
        <span className="tech-pay-kicker">Billing &amp; payment</span>
        <span className={`tech-status-chip ${summary.totals.duePaise === 0 ? "is-completed" : "is-awaiting"}`}>
          {summary.totals.duePaise === 0 ? "Settled ✓" : `Due ${inrFromPaise(summary.totals.duePaise)}`}
        </span>
      </div>

      {/* Compact 3-cell horizontal strip */}
      <div className="tech-pay-strip">
        <div className="tech-pay-cell">
          <span>Total</span>
          <strong className="tnum">{inrFromPaise(summary.totals.payablePaise)}</strong>
        </div>
        <div className="tech-pay-cell">
          <span>Paid</span>
          <strong className="tnum">{inrFromPaise(summary.totals.paidPaise)}</strong>
        </div>
        <div className="tech-pay-cell">
          <span>Due</span>
          <strong className="tnum">{inrFromPaise(summary.totals.duePaise)}</strong>
        </div>
      </div>

      {summary.charges.length > 0 && (
        <ul className="tech-charge-list">
          {summary.charges
            .filter((c) => c.status !== "removed")
            .map((c) => (
              <li key={c.chargeId} className="tech-charge-row">
                <div className="tech-charge-left">
                  <div>
                    <span className="tech-charge-badge">{techChargeTag(c.type)}</span>
                    <b>{c.name}</b>
                  </div>
                  {c.status === "pending_customer_approval" && (
                    <span className="tech-tag-warn">Waiting for customer approval</span>
                  )}
                  {c.status === "declined" && (
                    <span className="tech-tag-err">Declined by customer</span>
                  )}
                </div>
                <div className="tech-charge-right">
                  <b className="tnum">{inrFromPaise(c.amountPaise)}</b>
                  {c.type !== "base_service" && (
                    <button
                      type="button"
                      className="tech-mini-remove"
                      aria-label={`Remove ${c.name}`}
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

      {pendingCashList.map((cp) => (
        <div key={cp.id} className="tech-cash-wait-box">
          <b>Confirm {inrFromPaise(cp.amountPaise)} cash handover</b>
          <small>Customer taps Yes in ServiGo, OR shares their 4-digit code:</small>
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
                  onNotify("Cash confirmed cleanly!");
                  await Promise.all([loadSummary(), Promise.resolve(onRefreshJobs())]);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : "Incorrect code.", true);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Verify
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
              onNotify(err instanceof Error ? err.message : "Status check failed.", true);
            } finally {
              setBusy(false);
            }
          }}
          onRetry={summary.onlineAvailable ? () => void generateQrLink() : undefined}
        />
      )}

      {/* Clean 2-button bar */}
      <div className="tech-pay-actions">
        <button type="button" className="tech-btn-secondary" onClick={() => void toggleExtraSheet()}>
          {sheet === "extra" ? "Close extra" : "+ Extra / Part"}
        </button>

        {summary.totals.duePaise > 0 ? (
          <button
            type="button"
            className="tech-btn-primary"
            onClick={() => {
              setCashAmountInr(String(Number((summary.totals.duePaise / 100).toFixed(2))));
              setSheet(sheet === "collect" ? "none" : "collect");
            }}
          >
            {sheet === "collect" ? "Close collect" : `Collect ${inrFromPaise(summary.totals.duePaise)}`}
          </button>
        ) : !summary.finalAmountConfirmedAt && pendingApprovalCharges.length === 0 ? (
          <button
            type="button"
            className="tech-btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await confirmBookingFinalAmount(job._id);
                onNotify("Final amount confirmed.");
                await Promise.all([loadSummary(), Promise.resolve(onRefreshJobs())]);
              } catch (err) {
                onNotify(err instanceof Error ? err.message : "Could not confirm.", true);
              } finally {
                setBusy(false);
              }
            }}
          >
            Confirm final ({inrFromPaise(summary.totals.payablePaise)})
          </button>
        ) : (
          <div className="tech-btn-ghost">Final amount locked ✓</div>
        )}

        {summary.totals.duePaise > 0 && !summary.finalAmountConfirmedAt && pendingApprovalCharges.length === 0 && (
          <button
            type="button"
            className="tech-btn-ghost tech-btn-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await confirmBookingFinalAmount(job._id);
                onNotify("Final amount confirmed.");
                await Promise.all([loadSummary(), Promise.resolve(onRefreshJobs())]);
              } catch (err) {
                onNotify(err instanceof Error ? err.message : "Could not confirm.", true);
              } finally {
                setBusy(false);
              }
            }}
          >
            Confirm final bill ({inrFromPaise(summary.totals.payablePaise)})
          </button>
        )}
      </div>

      {sheet === "extra" && (
        <form className="tech-sub-sheet" onSubmit={handleAddCharge}>
          <div className="tech-field">
            <label htmlFor={`ch-type-${job._id}`}>Item type</label>
            <select
              id={`ch-type-${job._id}`}
              value={chargeType}
              onChange={(e) => {
                setChargeType(e.target.value as "extra_service" | "part" | "custom");
                setChargeName("");
                setChargeAmountInr("");
              }}
            >
              <option value="extra_service">Extra Service</option>
              <option value="part">Spare Part</option>
              <option value="custom">Custom Charge</option>
            </select>
          </div>

          {chargeType === "extra_service" && catalogServices.length > 0 && (
            <div className="tech-field">
              <label htmlFor={`ch-svc-${job._id}`}>Service</label>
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
                <option value="">Select service...</option>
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
              <label htmlFor={`ch-prod-${job._id}`}>Spare part</label>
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
                <option value="">Select part...</option>
                {catalogProducts.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} (₹{p.price})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="tech-field">
            <label htmlFor={`ch-name-${job._id}`}>Name</label>
            <input
              id={`ch-name-${job._id}`}
              value={chargeName}
              onChange={(e) => setChargeName(e.target.value)}
              placeholder="e.g. Copper pipe (1.5m)"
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
            <label htmlFor={`ch-rsn-${job._id}`}>Reason</label>
            <input
              id={`ch-rsn-${job._id}`}
              value={chargeReason}
              onChange={(e) => setChargeReason(e.target.value)}
              placeholder="Why this extra work is needed"
            />
          </div>

          <button type="submit" className="tech-btn-primary" disabled={busy}>
            {busy ? "Adding..." : "Add to customer bill"}
          </button>
        </form>
      )}

      {sheet === "collect" && (
        <div className="tech-sub-sheet">
          <div className="tech-segmented" role="tablist" aria-label="Collection mode">
            <button
              type="button"
              role="tab"
              aria-selected={collectMode === "cash"}
              className={collectMode === "cash" ? "is-active" : ""}
              onClick={() => setCollectMode("cash")}
            >
              Cash collected
            </button>
            {summary.onlineAvailable && (
              <button
                type="button"
                role="tab"
                aria-selected={collectMode === "upi"}
                className={collectMode === "upi" ? "is-active" : ""}
                onClick={() => {
                  if (!payLinkInfo) void generateQrLink();
                  else setCollectMode("upi");
                }}
              >
                QR / UPI Link
              </button>
            )}
          </div>

          {collectMode === "cash" ? (
            <form className="tech-stack" onSubmit={handleRecordCash}>
              <div className="tech-field">
                <label htmlFor={`cash-amt-${job._id}`}>Cash received (₹)</label>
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
                  placeholder="e.g. Received after test run"
                />
              </div>
              <button type="submit" className="tech-btn-primary" disabled={busy}>
                {busy ? "Recording..." : `Record ₹${cashAmountInr || 0} Cash`}
              </button>
            </form>
          ) : payLinkInfo ? (
            <div className="tech-qr-box">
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
                      onNotify("Pay link copied!");
                    }
                  }}
                >
                  Copy link
                </button>
                <button
                  type="button"
                  className="tech-btn-ghost"
                  onClick={() => void generateQrLink()}
                >
                  Refresh QR
                </button>
              </div>
            </div>
          ) : (
            <GearLoader size="sm" label="Creating payment link..." />
          )}
        </div>
      )}
    </section>
  );
}
