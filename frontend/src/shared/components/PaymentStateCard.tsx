import { useEffect, useState } from "react";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import type { PaymentLedgerItem } from "../../types";

function formatInrPaise(paise: number) {
  return `₹${(Math.round(paise) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function PaymentHoldBanner({
  payment,
  onRecheck,
  onRetry,
  rechecking = false,
}: {
  payment: PaymentLedgerItem;
  onRecheck: () => void;
  onRetry?: () => void;
  rechecking?: boolean;
}) {
  const [elapsedSec, setElapsedSec] = useState(() =>
    Math.max(0, Math.floor((Date.now() - new Date(payment.updatedAt || payment.createdAt).getTime()) / 1000))
  );

  useEffect(() => {
    if (payment.status !== "verifying" && payment.status !== "pending") return;
    const id = window.setInterval(() => {
      setElapsedSec(
        Math.max(0, Math.floor((Date.now() - new Date(payment.updatedAt || payment.createdAt).getTime()) / 1000))
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [payment.status, payment.updatedAt, payment.createdAt]);

  if (payment.status === "succeeded") {
    return (
      <div className="sg-pay-banner sg-pay-banner-success" role="status">
        <div className="sg-pay-banner-head">
          <Icon name="check" size={18} />
          <strong>Payment confirmed · Payment successful ({formatInrPaise(payment.amountPaise)})</strong>
        </div>
        <p className="sg-pay-banner-sub">
          {payment.razorpay?.paymentId ? `Ref: ${payment.razorpay.paymentId}` : "Verified on your booking ledger"}
        </p>
      </div>
    );
  }

  if (payment.status === "failed" || payment.status === "cancelled") {
    return (
      <div className="sg-pay-banner sg-pay-banner-error" role="alert">
        <div className="sg-pay-banner-head">
          <Icon name="close" size={18} />
          <strong>{payment.status === "cancelled" ? "Payment cancelled" : "Payment failed"}</strong>
        </div>
        <p className="sg-pay-banner-sub">
          {payment.failureReason ||
            (payment.status === "cancelled"
              ? "Checkout was closed before completion. No money was deducted."
              : "No money was captured on your booking ledger. You can retry online or pay cash.")}
        </p>
        {onRetry && (
          <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={onRetry}>
            Retry online payment
          </button>
        )}
      </div>
    );
  }

  if (payment.status === "on_hold" && payment.method !== "cash") {
    return (
      <div className="sg-pay-banner sg-pay-banner-warn" role="status">
        <div className="sg-pay-banner-head">
          <Icon name="clock" size={18} />
          <strong>Payment on hold for verification ({formatInrPaise(payment.amountPaise)})</strong>
        </div>
        <p className="sg-pay-banner-sub">
          {payment.failureReason || "Our operations team is verifying this transaction with the bank."}
        </p>
        <button
          type="button"
          className="ui-btn ui-btn-secondary ui-btn-sm"
          disabled={rechecking}
          onClick={onRecheck}
        >
          {rechecking ? "Checking..." : "Check status now"}
        </button>
      </div>
    );
  }

  if (payment.status === "pending") {
    return (
      <div className="sg-pay-banner sg-pay-banner-pending" role="status">
        <div className="sg-pay-banner-head">
          <Icon name="wallet" size={18} />
          <strong>Awaiting online payment ({formatInrPaise(payment.amountPaise)})</strong>
        </div>
        <p className="sg-pay-banner-sub">
          Complete your online checkout below or pay cash on visit when the technician arrives.
        </p>
        <div className="sg-pay-banner-actions">
          {onRetry && (
            <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={onRetry}>
              Pay now online
            </button>
          )}
          <button
            type="button"
            className="ui-btn ui-btn-secondary ui-btn-sm"
            disabled={rechecking}
            onClick={onRecheck}
          >
            {rechecking ? "Checking..." : "Check status"}
          </button>
        </div>
      </div>
    );
  }

  if (payment.status !== "verifying") {
    return null;
  }

  let headline = "Confirming payment with Razorpay...";
  let detail = "Please wait a moment while we confirm your transaction safely.";
  if (elapsedSec >= 600) {
    headline = "Taking longer than expected";
    detail =
      "Your bank has not sent final confirmation yet. If money was debited, tap check status below—you will not be charged twice.";
  } else if (elapsedSec >= 120) {
    headline = "Pending bank confirmation";
    detail = "Waiting for UPI/bank webhook clearance. You can re-check immediately if you completed payment.";
  } else if (elapsedSec >= 30) {
    headline = "Still verifying with your bank...";
    detail = "Checking gateway capture status automatically.";
  }

  return (
    <div className="sg-pay-banner sg-pay-banner-hold" role="status" aria-live="polite">
      <div className="sg-pay-banner-head">
        <GearLoader size="sm" />
        <strong>{headline}</strong>
      </div>
      <p className="sg-pay-banner-sub">{detail}</p>
      <div className="sg-pay-banner-actions">
        <button
          type="button"
          className="ui-btn ui-btn-secondary ui-btn-sm"
          disabled={rechecking}
          onClick={onRecheck}
        >
          {rechecking ? "Checking..." : "I paid, check status"}
        </button>
        {elapsedSec >= 120 && onRetry && (
          <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={onRetry}>
            Try another payment method
          </button>
        )}
      </div>
    </div>
  );
}
