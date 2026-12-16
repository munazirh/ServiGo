import { useCallback, useEffect, useState } from "react";
import { BrandLogo } from "../../components/BrandLogo";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { PaymentHoldBanner } from "../../shared/components/PaymentStateCard";
import { useDocumentTitle } from "../../shared/hooks/useDocumentTitle";
import {
  failPublicPayLink,
  fetchPublicPayLink,
  verifyPublicPayLink,
} from "../../shared/services/api";
import { openRazorpayCheckoutSheet } from "../../shared/services/razorpayCheckout";
import type { BookingPaymentSummary, PaymentLedgerItem } from "../../types";

export function PublicPayLinkView({ token }: { token: string }) {
  useDocumentTitle("Pay · ServiGo");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState<{
    payment: PaymentLedgerItem;
    booking: {
      id: string;
      serviceName: string;
      date: string;
      time?: string;
      status: string;
      paymentState: string;
      totals?: BookingPaymentSummary["totals"];
    };
    orderId: string;
    keyId: string;
    onlineAvailable: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError("");
      const res = await fetchPublicPayLink(token);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "This payment link could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePayNow = async () => {
    if (!data || !data.onlineAvailable || !data.keyId || !data.orderId) return;
    setBusy(true);
    setError("");
    try {
      const outcome = await openRazorpayCheckoutSheet({
        keyId: data.keyId,
        orderId: data.orderId,
        amountPaise: data.payment.amountPaise,
        description: `${data.booking.serviceName} · Booking #${data.booking.id.slice(-6).toUpperCase()}`,
      });
      if ("cancelled" in outcome) {
        await failPublicPayLink(token, outcome.reason).catch(() => {});
        await load();
        return;
      }
      await verifyPublicPayLink(token, outcome);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment could not be verified.");
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <main className="sg-paylink-shell">
        <div className="sg-paylink-card">
          <GearLoader size="md" label="Loading payment request..." />
        </div>
      </main>
    );
  }

  return (
    <main className="sg-paylink-shell">
      <section className="sg-paylink-card">
        <div className="sg-paylink-brand">
          <div className="sg-paylink-logo-wrap">
            <BrandLogo variant="horizontal" tone="dark" size="sm" />
            <span className="sg-paylink-badge">Verified Checkout</span>
          </div>
          <a href="#/home" className="ui-btn ui-btn-ghost ui-btn-sm">
            Back to ServiGo
          </a>
        </div>

        {error && !data ? (
          <div className="sg-pay-banner sg-pay-banner-error">
            <div className="sg-pay-banner-head">
              <Icon name="close" size={18} />
              <strong>Link unavailable</strong>
            </div>
            <p className="sg-pay-banner-sub">{error}</p>
          </div>
        ) : data ? (
          <>
            <h1 className="sg-paylink-title">{data.booking.serviceName}</h1>
            <p className="sg-paylink-meta">
              Booking #{data.booking.id.slice(-6).toUpperCase()} &middot; {data.booking.date}
              {data.booking.time ? ` at ${data.booking.time}` : ""}
            </p>
            <div className="sg-paylink-amount">
              <span>Amount due</span>
              <strong className="num">
                ₹{(data.payment.amountPaise / 100).toLocaleString("en-IN")}
              </strong>
            </div>

            {error && <p className="cust-inline-error">{error}</p>}

            <PaymentHoldBanner
              payment={data.payment}
              onRecheck={() => void load()}
              onRetry={data.payment.status === "failed" ? () => void handlePayNow() : undefined}
            />

            {data.payment.status !== "succeeded" && data.onlineAvailable && data.keyId && data.orderId && (
              <button
                type="button"
                className="ui-btn ui-btn-primary sg-paylink-cta"
                disabled={busy || data.payment.status === "verifying"}
                onClick={() => void handlePayNow()}
              >
                {busy
                  ? "Opening Razorpay..."
                  : `Pay ₹${(data.payment.amountPaise / 100).toLocaleString("en-IN")} via Razorpay`}
              </button>
            )}

            {!data.onlineAvailable && (
              <p className="cust-helper-copy">
                Online checkout is currently unavailable. Please pay the technician via cash on visit.
              </p>
            )}
          </>
        ) : null}
      </section>
    </main>
  );
}
