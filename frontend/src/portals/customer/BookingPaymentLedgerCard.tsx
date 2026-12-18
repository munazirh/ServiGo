import { useCallback, useEffect, useState } from "react";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { BUSINESS_CONFIG } from "../../config/business";
import { PaymentHoldBanner } from "../../shared/components/PaymentStateCard";
import {
  confirmCashPayment,
  createBookingOnlinePayment,
  failLedgerPayment,
  fetchBookingPaymentSummary,
  recheckLedgerPayment,
  respondBookingCharge,
  verifyLedgerPayment,
} from "../../shared/services/api";
import { openRazorpayCheckoutSheet } from "../../shared/services/razorpayCheckout";
import type { BookingItem, BookingPaymentSummary } from "../../types";

function inrFromPaise(paise: number) {
  const abs = Math.abs(Math.round(paise)) / 100;
  const formatted = abs.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return paise < 0 ? `-₹${formatted}` : `₹${formatted}`;
}

function customerPaymentBadgeLabel(status: string): string {
  if (status === "succeeded") return "Paid";
  if (status === "verifying" || status === "pending") return "Confirming";
  if (status === "on_hold") return "Under review";
  if (status === "refund_pending") return "Refund pending";
  if (status === "refunded" || status === "partially_refunded") return "Refunded";
  if (status === "failed") return "Not completed";
  if (status === "cancelled" || status === "superseded") return "Cancelled";
  return status;
}

export function BookingPaymentLedgerCard({
  booking,
  onNotify,
  onBookingChanged,
}: {
  booking: BookingItem;
  onNotify: (msg: string, isError?: boolean) => void;
  onBookingChanged: () => Promise<void> | void;
}) {
  const [summary, setSummary] = useState<BookingPaymentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [declineNote, setDeclineNote] = useState("");
  const [disputeNote, setDisputeNote] = useState("");
  const [disputingId, setDisputingId] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetchBookingPaymentSummary(booking._id);
      setSummary(res);
    } catch {
      // ignore initial error; fallback uses booking card fields
    } finally {
      setLoading(false);
    }
  }, [booking._id]);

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

  if (loading && !summary) {
    return (
      <div className="cust-card">
        <GearLoader size="sm" label="Loading payment breakdown..." />
      </div>
    );
  }

  if (!summary) return null;

  const pendingApprovals = summary.charges.filter((c) => c.status === "pending_customer_approval");
  const pendingCashPayments = summary.payments.filter(
    (p) => p.method === "cash" && (p.status === "verifying" || p.status === "pending") && !p.cash?.confirmedByCustomer
  );
  const latestOnline = summary.payments.find(
    (p) => (p.method === "online_upi" || p.method === "online_other") && p.status !== "superseded"
  );

  const handlePayDue = async () => {
    setBusyId("pay-due");
    try {
      const order = await createBookingOnlinePayment(booking._id, {
        purpose: summary.totals.paidPaise > 0 ? "extra_due" : "visit_due",
        method: "online_upi",
      });
      const outcome = await openRazorpayCheckoutSheet({
        keyId: order.keyId,
        orderId: order.orderId,
        amountPaise: order.amountPaise,
        description: `${booking.serviceName} · Balance payment`,
        prefill: {
          name: booking.address?.fullName || "",
          contact: booking.address?.phone || "",
        },
      });
      if ("cancelled" in outcome) {
        await failLedgerPayment(order.payment.id, outcome.reason).catch(() => {});
        onNotify(outcome.reason || "Payment cancelled before completion.", true);
      } else {
        const verified = await verifyLedgerPayment(order.payment.id, outcome);
        if (verified.state === "succeeded") {
          onNotify("Payment confirmed cleanly.");
        } else {
          onNotify("Payment received — confirming with Razorpay now.");
        }
      }
      await Promise.all([loadSummary(), Promise.resolve(onBookingChanged())]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not complete online payment.", true);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="sg-ledger-stack">
      {/* Pending customer extra charge approvals */}
      {pendingApprovals.map((ch) => (
        <div key={ch.chargeId} className="cust-card sg-alert-card sg-alert-warn" role="region" aria-label="Approval requested">
          <div className="cust-section-head">
            <div>
              <b>Extra work approval needed</b>
              <p className="sg-ledger-reason">
                {ch.name} &middot; <strong className="num">+{inrFromPaise(ch.amountPaise)}</strong>
              </p>
              {ch.reason && <small>Reason: {ch.reason}</small>}
            </div>
          </div>
          <div className="cust-field">
            <input
              type="text"
              className="cust-input"
              maxLength={200}
              placeholder="Optional note if declining"
              value={declineNote}
              onChange={(e) => setDeclineNote(e.target.value)}
            />
          </div>
          <div className="cust-chip-row">
            <button
              type="button"
              className="cust-btn cust-btn-primary"
              disabled={busyId === ch.chargeId}
              onClick={async () => {
                setBusyId(ch.chargeId);
                try {
                  await respondBookingCharge(booking._id, ch.chargeId, { decision: "approve" });
                  onNotify("Extra charge approved.");
                  await Promise.all([loadSummary(), Promise.resolve(onBookingChanged())]);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : "Could not approve charge.", true);
                } finally {
                  setBusyId(null);
                }
              }}
            >
              Approve (+{inrFromPaise(ch.amountPaise)})
            </button>
            <button
              type="button"
              className="cust-btn cust-btn-danger"
              disabled={busyId === ch.chargeId}
              onClick={async () => {
                setBusyId(ch.chargeId);
                try {
                  await respondBookingCharge(booking._id, ch.chargeId, {
                    decision: "decline",
                    note: declineNote.trim(),
                  });
                  setDeclineNote("");
                  onNotify("Extra charge declined.");
                  await Promise.all([loadSummary(), Promise.resolve(onBookingChanged())]);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : "Could not decline charge.", true);
                } finally {
                  setBusyId(null);
                }
              }}
            >
              Decline
            </button>
            <a className="cust-btn cust-btn-ghost" href={`tel:${BUSINESS_CONFIG.helplineTel}`}>
              <Icon name="phone" size={14} /> Call support
            </a>
          </div>
        </div>
      ))}

      {/* Pending cash confirmations */}
      {pendingCashPayments.map((cp) => (
        <div key={cp.id} className="cust-card sg-alert-card sg-alert-info" role="region" aria-label="Cash payment confirmation">
          <b>Confirm cash payment</b>
          <p className="sg-ledger-reason">
            Technician recorded <strong className="num">{inrFromPaise(cp.amountPaise)}</strong> cash handed over.
          </p>
          {cp.cash?.confirmCode && (
            <div className="sg-cash-code-pill">
              <span>Verification code:</span>
              <strong className="num">{cp.cash.confirmCode}</strong>
            </div>
          )}
          <div className="cust-chip-row">
            <button
              type="button"
              className="cust-btn cust-btn-primary"
              disabled={busyId === cp.id}
              onClick={async () => {
                setBusyId(cp.id);
                try {
                  await confirmCashPayment(booking._id, cp.id, { decision: "confirm" });
                  onNotify("Cash receipt confirmed. Thank you!");
                  await Promise.all([loadSummary(), Promise.resolve(onBookingChanged())]);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : "Could not confirm cash receipt.", true);
                } finally {
                  setBusyId(null);
                }
              }}
            >
              Yes, I paid {inrFromPaise(cp.amountPaise)}
            </button>
            <button
              type="button"
              className="cust-btn cust-btn-danger"
              disabled={busyId === cp.id}
              onClick={() => setDisputingId(disputingId === cp.id ? null : cp.id)}
            >
              Did not pay (Dispute)
            </button>
          </div>
          {disputingId === cp.id && (
            <div className="cust-form-grid">
              <input
                type="text"
                className="cust-input"
                placeholder="Tell us what happened (e.g. paying online instead)"
                value={disputeNote}
                onChange={(e) => setDisputeNote(e.target.value)}
              />
              <button
                type="button"
                className="cust-btn cust-btn-danger"
                disabled={busyId === cp.id}
                onClick={async () => {
                  setBusyId(cp.id);
                  try {
                    await confirmCashPayment(booking._id, cp.id, {
                      decision: "dispute",
                      note: disputeNote.trim() || "Customer disputed cash entry",
                    });
                    setDisputingId(null);
                    setDisputeNote("");
                    onNotify("Dispute recorded. Our support team will resolve this shortly.");
                    await Promise.all([loadSummary(), Promise.resolve(onBookingChanged())]);
                  } catch (err) {
                    onNotify(err instanceof Error ? err.message : "Could not submit dispute.", true);
                  } finally {
                    setBusyId(null);
                  }
                }}
              >
                Submit dispute
              </button>
            </div>
          )}
        </div>
      ))}

      {/* Active online verification / success / failure banner */}
      {latestOnline && (
        <PaymentHoldBanner
          payment={latestOnline}
          rechecking={busyId === `recheck-${latestOnline.id}`}
          onRecheck={async () => {
            setBusyId(`recheck-${latestOnline.id}`);
            try {
              const r = await recheckLedgerPayment(latestOnline.id);
              onNotify(r.message);
              await Promise.all([loadSummary(), Promise.resolve(onBookingChanged())]);
            } catch (err) {
              onNotify(err instanceof Error ? err.message : "Status check failed.", true);
            } finally {
              setBusyId(null);
            }
          }}
          onRetry={
            summary.totals.duePaise > 0 && summary.onlineAvailable
              ? () => void handlePayDue()
              : undefined
          }
        />
      )}

      {!latestOnline && summary.paymentState === "paid" && (
        <div className="sg-pay-banner sg-pay-banner-success" role="status">
          <div className="sg-pay-banner-head">
            <Icon name="check" size={18} />
            <strong>Payment successful ({inrFromPaise(summary.totals.paidPaise)})</strong>
          </div>
          <p className="sg-pay-banner-sub">Settled in full on your booking ledger.</p>
        </div>
      )}

      {/* Itemized Price & Payment Ledger */}
      <div className="cust-card sg-ledger-card">
        <div className="cust-section-head">
          <div className="sg-ledger-head-copy">
            <b>Price &amp; payment breakdown</b>
            <small>
              {summary.paymentState === "paid"
                ? "Fully settled"
                : summary.paymentState === "partially_paid"
                  ? "Partially paid · balance due"
                  : summary.paymentState === "refund_pending"
                    ? "Refund in progress"
                    : summary.paymentState === "refunded"
                      ? "Refunded"
                      : "Pay on visit or online"}
            </small>
          </div>
          <strong className="num">{inrFromPaise(summary.totals.payablePaise)}</strong>
        </div>

        <ul className="sg-ledger-list">
          {summary.charges
            .filter((c) => c.status !== "removed")
            .map((c) => (
              <li key={c.chargeId} className="sg-ledger-row">
                <div>
                  <span>{c.name}</span>
                  {c.reason && c.type !== "base_service" && (
                    <small className="sg-ledger-muted"> &middot; {c.reason}</small>
                  )}
                  {c.status === "pending_customer_approval" && (
                    <span className="sg-chip-tag sg-chip-warn">Pending approval</span>
                  )}
                  {c.status === "declined" && (
                    <span className="sg-chip-tag sg-chip-muted">Declined</span>
                  )}
                </div>
                <strong className={`num ${c.amountPaise < 0 ? "sg-text-brand" : ""}`}>
                  {inrFromPaise(c.amountPaise)}
                </strong>
              </li>
            ))}
        </ul>

        <div className="sg-ledger-summary">
          <div>
            <span>Paid so far</span>
            <strong className="num">{inrFromPaise(summary.totals.paidPaise)}</strong>
          </div>
          {summary.totals.refundedPaise > 0 && (
            <div>
              <span>Refunded</span>
              <strong className="num">{inrFromPaise(summary.totals.refundedPaise)}</strong>
            </div>
          )}
          <div>
            <span>Balance due</span>
            <strong className="num">{inrFromPaise(summary.totals.duePaise)}</strong>
          </div>
        </div>

        {summary.totals.duePaise > 0 && booking.status !== "cancelled" && pendingApprovals.length === 0 && (
          <div className="sg-ledger-pay-cta">
            {summary.onlineAvailable ? (
              <button
                type="button"
                className="cust-btn cust-btn-primary"
                disabled={busyId === "pay-due"}
                onClick={() => void handlePayDue()}
              >
                {busyId === "pay-due"
                  ? "Opening Razorpay..."
                  : `Pay ${inrFromPaise(summary.totals.duePaise)} online (UPI / Card)`}
              </button>
            ) : (
              <small>Online payment not available right now — pay Cash on visit.</small>
            )}
          </div>
        )}

        {summary.payments.length > 0 && (
          <div className="sg-payment-history">
            <small className="sg-history-label">Payment transactions</small>
            <ul className="sg-ledger-list">
              {summary.payments.map((p) => (
                <li key={p.id} className="sg-ledger-row">
                  <div>
                    <span>
                      {p.method === "cash" ? "Cash" : p.method === "manual" ? "Verified" : "UPI / Online"}
                    </span>
                    <small className="sg-ledger-muted"> &middot; {customerPaymentBadgeLabel(p.status)}</small>
                  </div>
                  <strong className="num">{inrFromPaise(p.amountPaise)}</strong>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
