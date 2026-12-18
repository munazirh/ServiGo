import { useMemo, useState } from "react";
import { Icon, StatusPill } from "../../components/Icons";
import { TableSkeleton } from "../../components/loading";
import { ConfirmDialog, EmptyState } from "../../components/ui";
import { COPY } from "../../copy";
import {
  submitBookingReview,
  updateBookingPaymentReference,
  updateBookingStatus,
} from "../../shared/services/api";
import { payBookingWithRazorpay } from "../../shared/services/razorpayCheckout";
import { formatINR } from "../../shared/utils/media";
import type { BookingItem } from "../../types";
import { formatBookingStatus, statusToTone } from "../../utils/catalog";
import { formatDisplayDate } from "../../utils/date";
import { UPI_REF_REGEX } from "../../utils/passwordPolicy";
import { BookingPaymentLedgerCard } from "./BookingPaymentLedgerCard";

function formatCustomerPaymentLabel(booking: BookingItem): string {
  if (booking.paymentState === "refund_pending") return "Refund pending";
  if (booking.paymentState === "refunded") return "Refunded";
  if (booking.paymentState === "on_hold") return "Payment under review";
  if (booking.paymentState === "partially_paid") return "Partially paid · balance due";
  if (
    booking.paymentStatus === "paid" ||
    booking.paymentState === "paid" ||
    booking.paymentState === "overpaid"
  ) {
    return COPY.customerPaymentStatus.paid;
  }
  if (booking.paymentStatus === "failed") return "Payment cancelled · retry available";
  if (booking.paymentMethod === "cash") {
    return COPY.customerPaymentStatus.cash;
  }
  if (
    booking.razorpayOrderId ||
    booking.paymentVerificationMethod === "razorpay" ||
    booking.paymentState === "unpaid"
  ) {
    return "Awaiting online payment";
  }
  return COPY.customerPaymentStatus.confirming;
}

interface CustomerBookingsProps {
  bookings: BookingItem[];
  loading: boolean;
  selectedBookingId?: string;
  isLiveConnected?: boolean;
  onSelectBooking: (id?: string) => void;
  onRefresh: () => Promise<void> | void;
  onBookAgain: (idOrCat?: string) => void;
  onRaiseTicketForBooking: (booking: BookingItem) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type BookingTab = "ongoing" | "past" | "cancelled";

export function CustomerBookings({
  bookings,
  loading,
  selectedBookingId,
  isLiveConnected: _isLiveConnected = false,
  onSelectBooking,
  onRefresh,
  onBookAgain,
  onRaiseTicketForBooking,
  onNotify,
}: CustomerBookingsProps) {
  const [tab, setTab] = useState<BookingTab>("ongoing");
  const [cancelTarget, setCancelTarget] = useState<BookingItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  const [reviewTarget, setReviewTarget] = useState<BookingItem | null>(null);
  const [ratingVal, setRatingVal] = useState(5);
  const [reviewText, setReviewText] = useState("");
  const [reviewSaving, setReviewSaving] = useState(false);
  const [extraPages, setExtraPages] = useState<BookingItem[]>([]);
  const [nextPage, setNextPage] = useState<number>(2);
  const [hasMorePages, setHasMorePages] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [upiRefDraft, setUpiRefDraft] = useState("");
  const [editingUpiBookingId, setEditingUpiBookingId] = useState<string | null>(null);
  const [savingUpiRef, setSavingUpiRef] = useState(false);
  const [payingBookingId, setPayingBookingId] = useState<string | null>(null);

  const allBookings = useMemo(() => {
    if (extraPages.length === 0) return bookings;
    const seen = new Set(bookings.map((b) => b._id));
    return [...bookings, ...extraPages.filter((b) => !seen.has(b._id))];
  }, [bookings, extraPages]);

  const grouped = useMemo(() => {
    return {
      ongoing: allBookings.filter(
        (b) => b.status === "pending" || b.status === "assigned"
      ),
      past: allBookings.filter((b) => b.status === "completed"),
      cancelled: allBookings.filter((b) => b.status === "cancelled"),
    };
  }, [allBookings]);

  const selectedBooking = useMemo(
    () =>
      selectedBookingId
        ? allBookings.find((b) => b._id === selectedBookingId) || null
        : null,
    [allBookings, selectedBookingId]
  );

  const handleLoadMore = async () => {
    try {
      setLoadingMore(true);
      const { fetchMyBookingsPaginated } = await import("../../shared/services/api");
      const res = await fetchMyBookingsPaginated({ page: nextPage, limit: 20 });
      setExtraPages((prev) => [...prev, ...(res.data || [])]);
      setNextPage((p) => p + 1);
      setHasMorePages((res.page || nextPage) < (res.totalPages || 1));
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not load older bookings.",
        true
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    try {
      setCancelling(true);
      await updateBookingStatus(cancelTarget._id, "cancelled");
      onNotify(
        cancelReason.trim()
          ? `Booking cancelled (${cancelReason.trim()}).`
          : "Booking cancelled."
      );
      setCancelTarget(null);
      setCancelReason("");
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not cancel booking.",
        true
      );
    } finally {
      setCancelling(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    try {
      setReviewSaving(true);
      await submitBookingReview(reviewTarget._id, {
        rating: ratingVal,
        review: reviewText.trim(),
      });
      onNotify("Thank you for your feedback!");
      setReviewTarget(null);
      setReviewText("");
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not save review.",
        true
      );
    } finally {
      setReviewSaving(false);
    }
  };

  const renderStepper = (b: BookingItem) => {
    if (b.status === "cancelled") {
      return (
        <div className="cust-stepper" aria-label="Booking progress">
          <div className="cust-step-node is-done">
            <span className="cust-step-num">1</span>
            <span>Booked</span>
          </div>
          <div className="cust-step-node is-cancelled">
            <span className="cust-step-num">×</span>
            <span>Cancelled</span>
          </div>
          <div className="cust-step-node">
            <span className="cust-step-num">3</span>
            <span>Closed</span>
          </div>
        </div>
      );
    }
    const step1Done = true;
    const step2Done = b.status === "assigned" || b.status === "completed";
    const step3Done = b.status === "completed";
    const step2Label =
      b.technicianAction === "accepted"
        ? "Tech Confirmed"
        : b.technician
          ? "Tech Assigned"
          : "Assigning Tech";

    return (
      <div className="cust-stepper" aria-label="Booking progress">
        <div className={`cust-step-node ${step1Done ? "is-done" : ""}`}>
          <span className="cust-step-num">1</span>
          <span>Booked</span>
        </div>
        <div
          className={`cust-step-node ${
            step2Done ? "is-done" : "is-current"
          }`}
        >
          <span className="cust-step-num">2</span>
          <span>{step2Label}</span>
        </div>
        <div className={`cust-step-node ${step3Done ? "is-done" : ""}`}>
          <span className="cust-step-num">3</span>
          <span>Completed</span>
        </div>
      </div>
    );
  };

  if (selectedBooking) {
    const srvId =
      typeof selectedBooking.service === "string"
        ? selectedBooking.service
        : selectedBooking.service?._id || selectedBooking.category;

    return (
      <section aria-label="Booking detail">
        <button
          type="button"
          className="cust-btn cust-btn-ghost"
          onClick={() => onSelectBooking(undefined)}
        >
          <Icon name="back" size={16} /> Back to My Bookings
        </button>

        <article className="cust-card">
          <div className="cust-section-head">
            <div>
              <small className="cust-tnum">Booking #{selectedBooking._id.slice(-8)}</small>
              <h2>{selectedBooking.serviceName}</h2>
            </div>
            <StatusPill tone={statusToTone(selectedBooking.status)}>
              {formatBookingStatus(selectedBooking.status)}
            </StatusPill>
          </div>

          {renderStepper(selectedBooking)}

          <div className="cust-grid-2">
            <div className="cust-card">
              <b>Visit schedule &amp; address</b>
              <p className="cust-tnum">
                {formatDisplayDate(selectedBooking.date)} {selectedBooking.time ? `· ${selectedBooking.time}` : ""}
              </p>
              <p>{selectedBooking.location}</p>
            </div>

            <div className="cust-card">
              <b>Technician</b>
              {selectedBooking.technician ? (
                <>
                  <p>{selectedBooking.technician.name}</p>
                  {selectedBooking.technician.phone && (
                    <a
                      href={`tel:${selectedBooking.technician.phone}`}
                      className="cust-btn cust-btn-secondary"
                    >
                      <Icon name="phone" size={16} /> Call Technician
                    </a>
                  )}
                </>
              ) : (
                <p>Dispatching nearest verified technician shortly.</p>
              )}
            </div>
          </div>

          <div className="cust-price-summary-box">
            <div>
              <small>Payment ({selectedBooking.paymentMethod.toUpperCase()})</small>
              <div>
                <b>{formatCustomerPaymentLabel(selectedBooking)}</b>
              </div>
              {selectedBooking.paymentReference && (
                <small className="cust-tnum">
                  {selectedBooking.paymentVerificationMethod === "razorpay" ? "Razorpay payment ID" : "UPI Ref / UTR"}: {selectedBooking.paymentReference}
                </small>
              )}
              {selectedBooking.paymentMethod !== "cash" &&
                selectedBooking.paymentStatus !== "paid" &&
                selectedBooking.status !== "cancelled" &&
                (selectedBooking.razorpayOrderId || selectedBooking.paymentVerificationMethod === "razorpay") && (
                  <button
                    type="button"
                    className="cust-btn cust-btn-primary"
                    disabled={payingBookingId === selectedBooking._id}
                    onClick={async () => {
                      setPayingBookingId(selectedBooking._id);
                      try {
                        await payBookingWithRazorpay(selectedBooking);
                        onNotify("Payment verified and booking updated.");
                        await onRefresh();
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : "Could not complete payment.", true);
                      } finally {
                        setPayingBookingId(null);
                      }
                    }}
                  >
                    {payingBookingId === selectedBooking._id ? "Opening secure checkout..." : "Pay now via UPI / Online"}
                  </button>
                )}
              {selectedBooking.paymentStatus !== "paid" &&
                selectedBooking.paymentMethod === "upi" &&
                !selectedBooking.razorpayOrderId &&
                selectedBooking.status !== "cancelled" && (
                  <small>{COPY.helpers.upiAfterBooking}</small>
                )}
            </div>
            <strong className="cust-price-tag cust-tnum">
              {formatINR(selectedBooking.price)}
            </strong>
          </div>

          <BookingPaymentLedgerCard
            booking={selectedBooking}
            onNotify={onNotify}
            onBookingChanged={onRefresh}
          />

          {selectedBooking.paymentMethod === "upi" &&
            !(selectedBooking.charges && selectedBooking.charges.length > 0) &&
            !selectedBooking.razorpayOrderId &&
            selectedBooking.paymentStatus !== "paid" &&
            selectedBooking.status !== "cancelled" && (
              <div className="cust-card">
                <div className="cust-section-head">
                  <div>
                    <b>UPI Transaction Reference</b>
                    <small>{COPY.helpers.upiReference}</small>
                  </div>
                  {editingUpiBookingId !== selectedBooking._id && (
                    <button
                      type="button"
                      className="cust-btn cust-btn-secondary"
                      onClick={() => {
                        setEditingUpiBookingId(selectedBooking._id);
                        setUpiRefDraft(selectedBooking.paymentReference || "");
                      }}
                    >
                      {selectedBooking.paymentReference ? "Edit UTR" : "Add UTR"}
                    </button>
                  )}
                </div>
                {editingUpiBookingId === selectedBooking._id && (
                  <form
                    className="cust-form-grid"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const clean = upiRefDraft.trim();
                      if (!UPI_REF_REGEX.test(clean)) {
                        onNotify("Enter an 8-30 character alphanumeric UPI Ref / UTR.", true);
                        return;
                      }
                      try {
                        setSavingUpiRef(true);
                        await updateBookingPaymentReference(selectedBooking._id, clean);
                        setEditingUpiBookingId(null);
                        onNotify("UPI reference saved. Our team will confirm payment shortly.");
                        await onRefresh();
                      } catch (err) {
                        onNotify(
                          err instanceof Error ? err.message : "Could not save UPI reference.",
                          true
                        );
                      } finally {
                        setSavingUpiRef(false);
                      }
                    }}
                  >
                    <input
                      type="text"
                      className="cust-input cust-tnum"
                      maxLength={30}
                      placeholder={COPY.placeholders.upiReference}
                      value={upiRefDraft}
                      onChange={(e) =>
                        setUpiRefDraft(e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 30))
                      }
                    />
                    <div className="cust-chip-row">
                      <button
                        type="submit"
                        className="cust-btn cust-btn-primary"
                        disabled={savingUpiRef}
                      >
                        {savingUpiRef ? "Saving..." : "Save UPI Ref"}
                      </button>
                      <button
                        type="button"
                        className="cust-btn cust-btn-ghost"
                        onClick={() => setEditingUpiBookingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

          <div className="cust-chip-row">
            {selectedBooking.status === "pending" && (
              <button
                type="button"
                className="cust-btn cust-btn-danger"
                onClick={() => setCancelTarget(selectedBooking)}
              >
                Cancel booking
              </button>
            )}
            {selectedBooking.status === "completed" && !selectedBooking.rating && (
              <button
                type="button"
                className="cust-btn cust-btn-primary"
                onClick={() => {
                  setReviewTarget(selectedBooking);
                  setRatingVal(5);
                  setReviewText("");
                }}
              >
                Rate &amp; review
              </button>
            )}
            <button
              type="button"
              className="cust-btn cust-btn-secondary"
              onClick={() => onBookAgain(srvId)}
            >
              Book again
            </button>
            <button
              type="button"
              className="cust-btn cust-btn-ghost"
              onClick={() => onRaiseTicketForBooking(selectedBooking)}
            >
              Need help with this booking
            </button>
          </div>
        </article>
      </section>
    );
  }

  const activeList = grouped[tab];

  return (
    <section aria-label="My bookings">
      <div className="cust-section-head">
        <div>
          <h2>My Bookings</h2>
          <p>Track technician assignment and view invoices</p>
        </div>
      </div>

      <div className="cust-tab-row" role="tablist" aria-label="Booking status tabs">
        {(
          [
            ["ongoing", `Ongoing (${grouped.ongoing.length})`],
            ["past", `Past (${grouped.past.length})`],
            ["cancelled", `Cancelled (${grouped.cancelled.length})`],
          ] as [BookingTab, string][]
        ).map(([key, label]) => (
          <button
            type="button"
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={`cust-nav-pill ${tab === key ? "is-active" : ""}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && bookings.length === 0 ? (
        <TableSkeleton rows={3} />
      ) : activeList.length === 0 ? (
        <EmptyState
          icon="calendar"
          title={`No ${tab} bookings`}
          description="Ready to schedule an appliance visit? Book in 60 seconds."
          action={
            <button
              type="button"
              className="cust-btn cust-btn-primary"
              onClick={() => onBookAgain()}
            >
              Book a service
            </button>
          }
        />
      ) : (
        <div className="cust-form-grid">
          {activeList.map((b) => (
            <article className="cust-card" key={b._id}>
              <div className="cust-section-head">
                <div>
                  <span className="cust-service-cat">{b.category}</span>
                  <h3>{b.serviceName}</h3>
                </div>
                <StatusPill tone={statusToTone(b.status)}>
                  {formatBookingStatus(b.status)}
                </StatusPill>
              </div>

              {renderStepper(b)}

              <p className="cust-tnum">
                {formatDisplayDate(b.date)} {b.time ? `· ${b.time}` : ""} · {b.location}
              </p>

              <div className="cust-service-foot">
                <strong className="cust-price-tag cust-tnum">
                  {formatINR(b.price)}
                </strong>
                <div className="cust-chip-row">
                  {b.status === "pending" && (
                    <button
                      type="button"
                      className="cust-btn cust-btn-danger"
                      onClick={() => setCancelTarget(b)}
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    className="cust-btn cust-btn-secondary"
                    onClick={() => onSelectBooking(b._id)}
                  >
                    View details
                  </button>
                </div>
              </div>
            </article>
          ))}
          {(bookings.length >= 20 || hasMorePages) && (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 8 }}>
              <button
                type="button"
                className="cust-btn cust-btn-secondary"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
              >
                {loadingMore ? "Loading..." : "Load older bookings"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Cancel Confirm Dialog with optional reason */}
      {cancelTarget && (
        <ConfirmDialog
          open={Boolean(cancelTarget)}
          title="Cancel booking?"
          message={`Cancel ${cancelTarget.serviceName} scheduled for ${formatDisplayDate(cancelTarget.date)}?`}
          confirmLabel={cancelling ? "Cancelling..." : "Yes, cancel booking"}
          danger
          busy={cancelling}
          onCancel={() => {
            setCancelTarget(null);
            setCancelReason("");
          }}
          onConfirm={() => void handleConfirmCancel()}
        >
          <div className="cust-field">
            <label htmlFor="cust-cancel-reason">Reason (optional)</label>
            <input
              id="cust-cancel-reason"
              type="text"
              className="cust-input"
              placeholder="e.g., Rescheduling to another day"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </div>
        </ConfirmDialog>
      )}

      {/* Rate & Review Modal */}
      {reviewTarget && (
        <div
          className="cust-wizard-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReviewTarget(null);
          }}
        >
          <form
            className="cust-wizard-panel"
            onSubmit={(e) => void handleSubmitReview(e)}
          >
            <div className="cust-wizard-head">
              <h2>Rate your experience</h2>
              <button
                type="button"
                className="cust-icon-btn"
                aria-label="Close review modal"
                onClick={() => setReviewTarget(null)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="cust-wizard-body">
              <b>{reviewTarget.serviceName}</b>
              <div className="cust-chip-row">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    type="button"
                    key={n}
                    className={`cust-btn ${
                      ratingVal >= n ? "cust-btn-primary" : "cust-btn-secondary"
                    }`}
                    onClick={() => setRatingVal(n)}
                  >
                    {n} ★
                  </button>
                ))}
              </div>
              <div className="cust-field">
                <label htmlFor="cust-review-note">Review notes (optional)</label>
                <textarea
                  id="cust-review-note"
                  rows={3}
                  className="cust-textarea"
                  placeholder="Share how the technician performed..."
                  value={reviewText}
                  onChange={(e) => setReviewText(e.target.value)}
                />
              </div>
            </div>
            <div className="cust-wizard-foot">
              <button
                type="button"
                className="cust-btn cust-btn-ghost"
                onClick={() => setReviewTarget(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="cust-btn cust-btn-primary"
                disabled={reviewSaving}
              >
                {reviewSaving ? "Submitting..." : "Submit rating"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
