import { useEffect, useMemo, useState } from "react";
import { Icon, StatusPill } from "../../components/Icons";
import { ThemedSelect } from "../../components/ThemedSelect";
import { TableSkeleton } from "../../components/loading";
import { EmptyState } from "../../components/ui";
import { BUSINESS_CONFIG } from "../../config/business";
import { COPY } from "../../copy";
import { createTicket } from "../../shared/services/api";
import type {
  BookingItem,
  TicketCategory,
  TicketItem,
  TicketPriority,
} from "../../types";
import { statusToTone } from "../../utils/catalog";
import { formatDisplayDate } from "../../utils/date";

const SUPPORT_FAQS = [
  {
    q: "How do I track technician arrival?",
    a: "As soon as a technician is assigned or accepts your job, your booking stepper updates automatically and you get their direct phone number to coordinate arrival.",
  },
  {
    q: "What if the technician finds extra part costs?",
    a: "Labor & diagnostic check are fixed upfront. Any spare part or extra work is sent to your booking for approval before replacement begins.",
  },
  ...(BUSINESS_CONFIG.verifiedClaims.showWarrantyClaim
    ? [
        {
          q: `How does the ${BUSINESS_CONFIG.verifiedClaims.warrantyDays}-day warranty work?`,
          a: `Raise a support ticket linked to your completed booking or call ${BUSINESS_CONFIG.helplineDisplay} within ${BUSINESS_CONFIG.verifiedClaims.warrantyDays} days for a free labor revisit.`,
        },
      ]
    : []),
  {
    q: "What are the support desk hours?",
    a: `Our ${BUSINESS_CONFIG.city} operations team is reachable ${BUSINESS_CONFIG.supportHours}.`,
  },
];

const MORE_HELP_ARTICLES = [
  {
    q: "How online UPI & Razorpay payment confirmation works",
    a: "Once you complete checkout, our server confirms the payment status with Razorpay automatically. If you closed checkout early or switched apps, you can re-open payment or check status anytime inside your booking detail page.",
  },
  {
    q: "Cancelling or changing a scheduled doorstep visit",
    a: "You can cancel any pending or assigned booking from My Bookings with a quick reason. If you need a different time slot, cancel and rebook the preferred window in two taps.",
  },
  {
    q: "How ServiGo verifies technicians & home visit safety",
    a: "Every technician on ServiGo completes identity verification, skill screening, and city-area onboarding before receiving job assignments.",
  },
  {
    q: "Understanding Cash on Visit confirmation & digital invoices",
    a: "When paying cash at the doorstep, confirm the amount handed over right inside your booking screen so your digital payment summary marks settled cleanly.",
  },
];

interface CustomerSupportProps {
  tickets: TicketItem[];
  bookings: BookingItem[];
  loading: boolean;
  prelinkedBooking?: BookingItem | null;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function CustomerSupport({
  tickets,
  bookings,
  loading,
  prelinkedBooking,
  onRefresh,
  onNotify,
}: CustomerSupportProps) {
  const [title, setTitle] = useState("");
  const [linkedBookingId, setLinkedBookingId] = useState("");
  const [category, setCategory] = useState<TicketCategory>("service");
  const [priority, setPriority] = useState<TicketPriority>("medium");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [faqSearch, setFaqSearch] = useState("");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [showMoreArticles, setShowMoreArticles] = useState(false);

  useEffect(() => {
    if (prelinkedBooking) {
      setLinkedBookingId(prelinkedBooking._id);
      setTitle(`Help with ${prelinkedBooking.serviceName}`);
      setCategory("service");
    }
  }, [prelinkedBooking]);

  const allArticles = useMemo(() => [...SUPPORT_FAQS, ...MORE_HELP_ARTICLES], []);

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    if (!q) {
      return showMoreArticles ? allArticles : SUPPORT_FAQS;
    }
    return allArticles.filter((f) => `${f.q} ${f.a}`.toLowerCase().includes(q));
  }, [faqSearch, showMoreArticles, allArticles]);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2 || description.trim().length < 2) {
      onNotify("Please enter a subject and clear issue description.", true);
      return;
    }
    try {
      setSubmitting(true);
      const linkedBk = bookings.find((b) => b._id === linkedBookingId);
      const finalDescription = linkedBk
        ? `[Booking #${linkedBk._id.slice(-8)} · ${linkedBk.serviceName} on ${formatDisplayDate(linkedBk.date)}]\n${description.trim()}`
        : description.trim();

      await createTicket({
        title: title.trim(),
        category,
        priority,
        description: finalDescription,
      });
      setTitle("");
      setDescription("");
      setLinkedBookingId("");
      onNotify("Support request sent! Our desk will update you shortly.");
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not submit support request.",
        true
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-label="Customer support">
      <div className="cust-section-head">
        <div>
          <h2>Customer Help &amp; Support</h2>
          <p>Talk directly to our {BUSINESS_CONFIG.city} desk or raise a tracked request</p>
        </div>
      </div>

      {/* Instant Contact Strip (1 row, 2 balanced columns) */}
      <div className="cust-support-contact-grid">
        <div className="cust-card cust-contact-card">
          <div className="cust-contact-copy">
            <b>Call Helpline</b>
            <small>{BUSINESS_CONFIG.supportHours}</small>
          </div>
          <a href={`tel:${BUSINESS_CONFIG.helplineTel}`} className="cust-btn cust-btn-primary">
            <Icon name="phone" size={16} /> <span>{BUSINESS_CONFIG.helplineDisplay}</span>
          </a>
        </div>
        <div className="cust-card cust-contact-card">
          <div className="cust-contact-copy">
            <b>WhatsApp Desk</b>
            <small>Share fault photos for quick help</small>
          </div>
          <a
            href={`https://wa.me/${BUSINESS_CONFIG.whatsappNumber}`}
            target="_blank"
            rel="noopener noreferrer"
            className="cust-btn cust-btn-whatsapp"
          >
            <Icon name="whatsapp" size={17} /> <span>WhatsApp support</span>
          </a>
        </div>
      </div>

      <div className="cust-section cust-grid-2">
        {/* Raise Ticket Form */}
        <form className="cust-card" onSubmit={(e) => void handleSubmitTicket(e)}>
          <h3>Raise a support ticket</h3>

          <div className="cust-field">
            <label htmlFor="cs-bk">Related booking (optional)</label>
            <ThemedSelect
              id="cs-bk"
              label="Related booking (optional)"
              value={linkedBookingId}
              options={[
                { value: "", label: "General inquiry (no specific booking)" },
                ...bookings.map((b) => ({
                  value: b._id,
                  label: `${b.serviceName} (${formatDisplayDate(b.date)})`,
                  meta: `₹${b.price}`,
                })),
              ]}
              onChange={(val) => setLinkedBookingId(val)}
            />
          </div>

          <div className="cust-form-grid cust-form-grid-2">
            <div className="cust-field">
              <label htmlFor="cs-cat">Topic</label>
              <ThemedSelect
                id="cs-cat"
                label="Topic"
                value={category}
                options={[
                  { value: "service", label: "Service & Visit" },
                  { value: "billing", label: "Billing & Refund" },
                  { value: "technical", label: "Warranty Claim" },
                  { value: "feedback", label: "Feedback" },
                  { value: "complaint", label: "Complaint" },
                  { value: "other", label: "Other" },
                ]}
                onChange={(val) => setCategory(val as TicketCategory)}
              />
            </div>
            <div className="cust-field">
              <label htmlFor="cs-prio">Urgency</label>
              <ThemedSelect
                id="cs-prio"
                label="Urgency"
                value={priority}
                options={[
                  { value: "low", label: "Low" },
                  { value: "medium", label: "Medium" },
                  { value: "high", label: "High" },
                  { value: "urgent", label: "Urgent" },
                ]}
                onChange={(val) => setPriority(val as TicketPriority)}
              />
            </div>
          </div>

          <div className="cust-field">
            <label htmlFor="cs-title">Subject</label>
            <input
              id="cs-title"
              type="text"
              className="cust-input"
              placeholder={COPY.placeholders.ticketSubject}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="cust-field">
            <label htmlFor="cs-desc">Describe what happened</label>
            <textarea
              id="cs-desc"
              rows={3}
              className="cust-textarea"
              placeholder={COPY.placeholders.ticketDetails}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <button
            type="submit"
            className="cust-btn cust-btn-primary"
            disabled={submitting}
          >
            {submitting ? "Sending request..." : "Submit ticket"}
          </button>
        </form>

        {/* My Tickets List */}
        <div className="cust-card">
          <h3>Your support requests ({tickets.length})</h3>
          {loading && tickets.length === 0 ? (
            <TableSkeleton rows={3} />
          ) : tickets.length === 0 ? (
            <EmptyState
              icon="ticket"
              title="No open tickets"
              description="Any request you submit appears here with live status updates."
            />
          ) : (
            <div className="cust-form-grid">
              {tickets.map((tk) => (
                <article className="cust-card" key={tk._id}>
                  <div className="cust-section-head">
                    <b>{tk.title}</b>
                    <StatusPill tone={statusToTone(tk.status)}>
                      {tk.status.replace("_", " ")}
                    </StatusPill>
                  </div>
                  <p>{tk.description}</p>
                  {tk.resolution && (
                    <div className="cust-price-summary-box">
                      <span>
                        <strong>Resolution:</strong> {tk.resolution}
                      </span>
                    </div>
                  )}
                  <small className="cust-tnum">
                    {formatDisplayDate(tk.createdAt)} · {tk.priority.toUpperCase()}
                  </small>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Searchable FAQs */}
      <section className="cust-section" aria-label="Help FAQs">
        <div className="cust-section-head">
          <div>
            <h3>Frequently asked questions</h3>
          </div>
        </div>
        <div className="cust-field">
          <label htmlFor="cs-faq-q">Search help articles</label>
          <input
            id="cs-faq-q"
            type="search"
            className="cust-input"
            placeholder={COPY.placeholders.faqSearch}
            value={faqSearch}
            onChange={(e) => setFaqSearch(e.target.value)}
          />
        </div>
        <div className="cust-section cust-form-grid">
          {filteredFaqs.map((item, idx) => (
            <div className="cust-faq-item" key={item.q}>
              <button
                type="button"
                className="cust-faq-q"
                aria-expanded={openFaq === idx}
                onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
              >
                <span>{item.q}</span>
                <Icon name="chevron" size={16} />
              </button>
              {openFaq === idx && <p className="cust-faq-a">{item.a}</p>}
            </div>
          ))}
        </div>
        {!faqSearch.trim() && (
          <div className="cust-support-more-row">
            <button
              type="button"
              className="cust-btn cust-btn-secondary"
              onClick={() => setShowMoreArticles((prev) => !prev)}
            >
              {showMoreArticles
                ? "Show fewer articles"
                : `More help articles (${MORE_HELP_ARTICLES.length})`}
            </button>
          </div>
        )}
      </section>
    </section>
  );
}
