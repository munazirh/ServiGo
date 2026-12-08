import { useMemo, useState } from "react";
import {
  createTicket,
  resolveMediaUrl,
  seedServices,
  submitBookingReview,
  updateBookingStatus,
} from "../services/api";
import type {
  BookingItem,
  ProductItem,
  ServiceItem,
  TicketCategory,
  TicketItem,
  TicketPriority,
} from "../types";
import {
  CATEGORY_PRESETS,
  formatBookingStatus,
  getCategoryPreset,
  getInitials,
  OFFERS,
  statusToTone,
} from "../utils/catalog";
import { Icon, LazyImage, StatusPill } from "./Icons";

export function CustomerHome({
  services,
  products,
  bookings,
  loadingServices,
  onBook,
  onTrack,
  onSupport,
  onRefreshServices,
  onNotify,
}: {
  services: ServiceItem[];
  products: ProductItem[];
  bookings: BookingItem[];
  loadingServices: boolean;
  onBook: (idOrCategory?: string) => void;
  onTrack: () => void;
  onSupport: () => void;
  onRefreshServices: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");
  const [seeding, setSeeding] = useState(false);

  const categoryCards = useMemo(() => {
    const map = new Map(CATEGORY_PRESETS.map((c) => [c.id, c]));
    services.forEach((srv) => {
      const cat = srv.category.toLowerCase();
      if (!map.has(cat)) {
        map.set(cat, getCategoryPreset(cat));
      }
    });
    const list = Array.from(map.values());
    if (!query.trim()) return list;
    const q = query.trim().toLowerCase();
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        services.some(
          (s) =>
            s.category.toLowerCase() === c.id &&
            (s.name.toLowerCase().includes(q) ||
              s.description.toLowerCase().includes(q))
        )
    );
  }, [services, query]);

  const filteredServices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return services.filter((s) => {
      const matchesCat =
        activeCategory === "all" || s.category.toLowerCase() === activeCategory;
      const matchesQuery =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [services, activeCategory, query]);

  const activeBooking = useMemo(
    () =>
      bookings.find((b) => b.status === "assigned" || b.status === "pending") ||
      null,
    [bookings]
  );

  const handleSeed = async () => {
    try {
      setSeeding(true);
      await seedServices();
      await onRefreshServices();
      onNotify("Starter services added!");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not seed services",
        true
      );
    } finally {
      setSeeding(false);
    }
  };

  return (
    <>
      <section className="search-wrap">
        <Icon name="search" size={20} />
        <input
          type="search"
          aria-label="Search appliance services"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search AC, fridge, geyser..."
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setQuery("")}
          >
            <Icon name="close" size={17} />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Reset filter"
            onClick={() => setActiveCategory("all")}
          >
            <Icon name="menu" size={19} />
          </button>
        )}
      </section>

      <section className="hero">
        <LazyImage
          src="/assets/servigo-technician.png"
          alt="ServiGo appliance repair technician"
          className="hero-image"
        />
        <div className="hero-shade" />
        <div className="hero-copy">
          <span className="eyebrow">
            <Icon name="shield" size={13} /> 30-day service warranty
          </span>
          <h2>
            Repairs that feel
            <br />
            effortless.
          </h2>
          <p>Verified experts at your doorstep in 90 minutes.</p>
          <button
            type="button"
            onClick={() => onBook()}
            className="primary-button"
          >
            Book a service <Icon name="arrow" size={17} />
          </button>
        </div>
        <div className="rating-float">
          <b>4.9</b>
          <Icon name="star" size={12} />
          <small>2.4k ratings</small>
        </div>
      </section>

      <section className="trust-strip">
        <div>
          <Icon name="shield" />
          <span>
            <b>Verified</b>
            <small>professionals</small>
          </span>
        </div>
        <div>
          <Icon name="clock" />
          <span>
            <b>90 min</b>
            <small>quick arrival</small>
          </span>
        </div>
        <div>
          <Icon name="wallet" />
          <span>
            <b>Fair price</b>
            <small>no surprises</small>
          </span>
        </div>
      </section>

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">EXPLORE</span>
            <h3>What can we fix?</h3>
          </div>
          <button type="button" onClick={() => setActiveCategory("all")}>
            View all
          </button>
        </div>
        <div className="category-grid">
          {categoryCards.map((item) => (
            <button
              type="button"
              className="category-card"
              key={item.id}
              onClick={() => {
                setActiveCategory(item.id);
                onBook(item.id);
              }}
              style={{ background: item.color }}
            >
              <div className="category-image">
                <LazyImage src={item.image} alt={item.name} />
              </div>
              <b>{item.name}</b>
              <small>{item.subtitle}</small>
            </button>
          ))}
        </div>
        {categoryCards.length === 0 && (
          <div className="empty-mini">
            No services match "{query}". Try another keyword.
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">LIVE CATALOG</span>
            <h3>Available services</h3>
          </div>
          {activeCategory !== "all" && (
            <button type="button" onClick={() => setActiveCategory("all")}>
              Show all
            </button>
          )}
        </div>

        {loadingServices ? (
          <div className="empty-mini">Loading live services...</div>
        ) : filteredServices.length === 0 ? (
          <div className="empty-mini">
            <p style={{ marginTop: 0 }}>
              {services.length === 0
                ? "No services in database yet."
                : "No services found in this filter."}
            </p>
            {services.length === 0 && (
              <button
                type="button"
                className="primary-pill-btn"
                onClick={handleSeed}
                disabled={seeding}
              >
                {seeding ? "Loading..." : "Load demo services"}
              </button>
            )}
          </div>
        ) : (
          <div className="services-catalog-grid">
            {filteredServices.map((srv) => {
              const preset = getCategoryPreset(srv.category);
              const img = resolveMediaUrl(srv.image) || preset.image;
              return (
                <article className="service-catalog-card" key={srv._id}>
                  <div className="service-catalog-thumb">
                    <LazyImage src={img} alt={srv.name} />
                  </div>
                  <div className="service-catalog-info">
                    <b>{srv.name}</b>
                    <p>{srv.description}</p>
                    <div className="service-catalog-meta">
                      <span>₹{srv.price}</span>
                      <span>·</span>
                      <span>ETA {srv.etaMinutes || 60} min</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="primary-pill-btn"
                    onClick={() => onBook(srv._id)}
                  >
                    Book
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">SAVE MORE</span>
            <h3>Offers for you</h3>
          </div>
        </div>
        <div className="offer-row">
          {OFFERS.map((offer) => (
            <article className={`offer-card ${offer.tone}`} key={offer.code}>
              <span>{offer.label}</span>
              <h4>{offer.title}</h4>
              <p>
                Use code <b>{offer.code}</b>
              </p>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(offer.code);
                  onNotify(`Copied offer code ${offer.code}`);
                }}
              >
                COPY
              </button>
            </article>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">LIVE UPDATE</span>
            <h3>Your active booking</h3>
          </div>
          <button type="button" onClick={onTrack}>
            {activeBooking ? "Track" : "View all"}
          </button>
        </div>

        {activeBooking ? (
          <button type="button" className="active-booking" onClick={onTrack}>
            <div className="booking-top">
              <div className="appliance-icon">
                <Icon name="tools" />
              </div>
              <div>
                <b>{activeBooking.serviceName}</b>
                <small>
                  #{activeBooking._id.slice(-6).toUpperCase()} ·{" "}
                  {activeBooking.date} {activeBooking.time}
                </small>
              </div>
              <StatusPill tone={statusToTone(activeBooking.status)}>
                {formatBookingStatus(activeBooking.status)}
              </StatusPill>
            </div>
            <div className="progress-line">
              <span />
              <span
                className={activeBooking.status === "assigned" ? "" : "muted"}
              />
              <span
                className={
                  activeBooking.technicianAction === "accepted" ? "" : "muted"
                }
              />
              <span className="muted" />
            </div>
            <div className="tech-row">
              <div className="tech-avatar">
                {activeBooking.technician?.name
                  ? getInitials(activeBooking.technician.name)
                  : "SG"}
              </div>
              <div>
                <b>
                  {activeBooking.technician?.name ||
                    "Assigning verified expert"}
                </b>
                <span>
                  <Icon name="location" size={12} /> {activeBooking.location}
                </span>
              </div>
              <span className="eta">₹{activeBooking.price}</span>
              <span className="round-phone">
                <Icon name="phone" size={16} />
              </span>
            </div>
          </button>
        ) : (
          <div className="empty-mini">
            No active repair right now. Book a service anytime and track it live
            here.
          </div>
        )}
      </section>

      {products.length > 0 && (
        <section className="section">
          <div className="section-title">
            <div>
              <span className="kicker">GENUINE PARTS</span>
              <h3>Spares & accessories</h3>
            </div>
          </div>
          <div className="offer-row">
            {products.slice(0, 8).map((prod) => (
              <article
                className="offer-card"
                key={prod._id}
                style={{ background: "white", borderStyle: "solid", borderColor: "var(--line)" }}
              >
                <span>{prod.category.toUpperCase()}</span>
                <h4 style={{ fontSize: 15 }}>{prod.name}</h4>
                <p>
                  <b>₹{prod.price}</b> ·{" "}
                  {prod.stock > 0 ? `${prod.stock} in stock` : "Out of stock"}
                </p>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="brand-section">
        <span className="kicker">BRANDS WE SERVICE</span>
        <h3>Every major brand. One trusted team.</h3>
        <div className="brand-cloud">
          {[
            "SAMSUNG",
            "LG",
            "Whirlpool",
            "Haier",
            "VOLTAS",
            "Godrej",
            "Panasonic",
            "HITACHI",
          ].map((brand) => (
            <span key={brand}>{brand}</span>
          ))}
        </div>
      </section>

      <section className="dark-cta">
        <span className="kicker">SERVIGO CARE</span>
        <h3>
          Appliances deserve
          <br />a longer life.
        </h3>
        <p>Book certified maintenance & repairs at transparent rates.</p>
        <button type="button" onClick={() => onBook()}>
          Book maintenance <Icon name="arrow" size={17} />
        </button>
      </section>

      <footer className="desktop-footer">
        <div>
          <div className="footer-brand-mark">
            <span>S</span>
            <div>
              <b>ServiGo</b>
              <small>Repair. Track. Relax.</small>
            </div>
          </div>
          <p>
            Professional appliance care, delivered by verified experts and
            backed by transparent service.
          </p>
        </div>
        <div>
          <b>Services</b>
          <button type="button" onClick={() => onBook("ac")}>
            AC service
          </button>
          <button type="button" onClick={() => onBook("fridge")}>
            Refrigerator
          </button>
          <button type="button" onClick={() => onBook("washer")}>
            Washing machine
          </button>
          <button type="button" onClick={() => onBook("geyser")}>
            Geyser repair
          </button>
        </div>
        <div>
          <b>Company</b>
          <button type="button" onClick={() => onBook()}>
            Book a technician
          </button>
          <button type="button" onClick={onTrack}>
            Track bookings
          </button>
          <button type="button" onClick={onSupport}>
            Customer care
          </button>
        </div>
        <div>
          <b>Support</b>
          <button type="button" onClick={onSupport}>
            Help center
          </button>
          <button type="button" onClick={onSupport}>
            30-day warranty
          </button>
          <a
            href="tel:+917970503756"
            style={{ color: "#91aaa3", fontSize: 11, textDecoration: "none" }}
          >
            +91 79705 03756
          </a>
        </div>
        <section>
          <span>© 2026 ServiGo Technologies</span>
          <span>Serving Godda and surrounding areas</span>
        </section>
      </footer>
    </>
  );
}

export function CustomerBookings({
  bookings,
  loading,
  onRefresh,
  onBookAgain,
  onNeedHelp,
  onNotify,
}: {
  bookings: BookingItem[];
  loading: boolean;
  onRefresh: () => Promise<void> | void;
  onBookAgain: (category?: string) => void;
  onNeedHelp: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [filter, setFilter] = useState<"ongoing" | "past" | "cancelled">(
    "ongoing"
  );
  const [expandedId, setExpandedId] = useState<string>("");
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState("");
  const [saving, setSaving] = useState(false);

  const counts = useMemo(
    () => ({
      ongoing: bookings.filter(
        (b) => b.status === "pending" || b.status === "assigned"
      ).length,
      past: bookings.filter((b) => b.status === "completed").length,
      cancelled: bookings.filter((b) => b.status === "cancelled").length,
    }),
    [bookings]
  );

  const visibleBookings = useMemo(() => {
    if (filter === "ongoing") {
      return bookings.filter(
        (b) => b.status === "pending" || b.status === "assigned"
      );
    }
    if (filter === "past") {
      return bookings.filter((b) => b.status === "completed");
    }
    return bookings.filter((b) => b.status === "cancelled");
  }, [bookings, filter]);

  const paymentStats = useMemo(() => {
    const dueCash = bookings
      .filter(
        (b) => b.status !== "cancelled" && b.paymentStatus === "pending"
      )
      .reduce((sum, b) => sum + (b.price || 0), 0);
    const paidOnline = bookings
      .filter((b) => b.paymentStatus === "paid")
      .reduce((sum, b) => sum + (b.price || 0), 0);
    return { dueCash, paidOnline };
  }, [bookings]);

  const handleSaveReview = async (bookingId: string) => {
    try {
      setSaving(true);
      await submitBookingReview(bookingId, { rating, review: reviewText.trim() });
      setReviewingId(null);
      await onRefresh();
      onNotify("Thank you! Your review has been saved.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not submit review",
        true
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async (bookingId: string) => {
    try {
      setSaving(true);
      await updateBookingStatus(bookingId, "cancelled");
      await onRefresh();
      onNotify("Booking cancelled.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Unable to cancel booking",
        true
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="page-section">
      <div className="page-heading">
        <span className="kicker">YOUR SERVICES</span>
        <h2>Bookings</h2>
        <p>Track live visits, contact technicians, and review completed repairs.</p>
      </div>

      <div className="segmented">
        <button
          type="button"
          className={filter === "ongoing" ? "active" : ""}
          onClick={() => setFilter("ongoing")}
        >
          Ongoing {counts.ongoing > 0 && <span>{counts.ongoing}</span>}
        </button>
        <button
          type="button"
          className={filter === "past" ? "active" : ""}
          onClick={() => setFilter("past")}
        >
          Past {counts.past > 0 && <span>{counts.past}</span>}
        </button>
        <button
          type="button"
          className={filter === "cancelled" ? "active" : ""}
          onClick={() => setFilter("cancelled")}
        >
          Cancelled {counts.cancelled > 0 && <span>{counts.cancelled}</span>}
        </button>
      </div>

      <article className="customer-payment-card">
        <div className="payment-card-top">
          <span>
            <Icon name="wallet" />
          </span>
          <div>
            <small>PAYMENT SUMMARY</small>
            <h3>
              ₹{paymentStats.dueCash}{" "}
              <em>due on service · ₹{paymentStats.paidOnline} paid</em>
            </h3>
          </div>
          <StatusPill tone={paymentStats.dueCash > 0 ? "amber" : "green"}>
            {paymentStats.dueCash > 0 ? "Due" : "Settled"}
          </StatusPill>
        </div>
        <p>
          <Icon name="shield" size={12} /> Cash bookings are settled only after your
          service is completed.
        </p>
      </article>

      {loading ? (
        <div className="empty-mini">Loading your bookings...</div>
      ) : visibleBookings.length === 0 ? (
        <div className="empty-mini">
          No {filter} bookings yet.
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="primary-pill-btn"
              onClick={() => onBookAgain()}
            >
              Book a service
            </button>
          </div>
        </div>
      ) : (
        visibleBookings.map((booking, index) => {
          const isExpanded =
            expandedId === booking._id || (expandedId === "" && index === 0);
          const stepIdx =
            booking.status === "completed"
              ? 4
              : booking.technicianAction === "accepted"
              ? 3
              : booking.status === "assigned"
              ? 2
              : 1;

          return (
            <article className="booking-card" key={booking._id}>
              <button
                type="button"
                className="booking-summary"
                onClick={() =>
                  setExpandedId(isExpanded ? "__none__" : booking._id)
                }
              >
                <div className="appliance-icon">
                  <Icon name="tools" />
                </div>
                <div>
                  <b>{booking.serviceName}</b>
                  <small>
                    {booking.date} {booking.time || ""} · #
                    {booking._id.slice(-6).toUpperCase()}
                  </small>
                </div>
                <StatusPill tone={statusToTone(booking.status)}>
                  {formatBookingStatus(booking.status)}
                </StatusPill>
              </button>

              {isExpanded && (
                <div className="booking-detail">
                  <div className="timeline">
                    <span className={stepIdx >= 1 ? "done" : ""} />
                    <span className={stepIdx >= 2 ? "done" : ""} />
                    <span className={stepIdx >= 3 ? "done" : ""} />
                    <span className={stepIdx >= 4 ? "done" : ""} />
                  </div>
                  <div className="detail-labels">
                    <span>Booked</span>
                    <span>Assigned</span>
                    <span>Accepted</span>
                    <span>Done</span>
                  </div>

                  <div className="assigned-row">
                    <div className="tech-avatar">
                      {booking.technician?.name
                        ? getInitials(booking.technician.name)
                        : "SG"}
                    </div>
                    <div>
                      <small>
                        {booking.technician?.name
                          ? "Assigned expert"
                          : "Address & slot"}
                      </small>
                      <b>
                        {booking.technician?.name || booking.location}
                      </b>
                      {booking.technician?.phone && (
                        <small>{booking.technician.phone}</small>
                      )}
                    </div>
                    {booking.technician?.phone && (
                      <a
                        href={`tel:${booking.technician.phone}`}
                        aria-label={`Call ${booking.technician.name}`}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: "50%",
                          background: "var(--soft-green)",
                          color: "var(--brand)",
                          display: "grid",
                          placeItems: "center",
                        }}
                      >
                        <Icon name="phone" size={16} />
                      </a>
                    )}
                  </div>

                  <div className="invoice-strip">
                    <span>
                      <Icon name="wallet" size={15} />{" "}
                      {booking.paymentMethod.toUpperCase()} ·{" "}
                      {booking.paymentStatus}
                    </span>
                    <b>₹{booking.price}</b>
                    {booking.address?.googleMapsLink && (
                      <a
                        href={booking.address.googleMapsLink}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          color: "var(--brand)",
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        Map ↗
                      </a>
                    )}
                  </div>

                  {booking.rating && (
                    <div
                      style={{
                        marginTop: 10,
                        padding: 10,
                        borderRadius: 10,
                        background: "white",
                        border: "1px solid var(--line)",
                      }}
                    >
                      <small style={{ color: "var(--brand)", fontWeight: 700 }}>
                        Your rating: {"★".repeat(booking.rating)}
                      </small>
                      {booking.review && (
                        <p style={{ margin: "4px 0 0", fontSize: 12 }}>
                          "{booking.review}"
                        </p>
                      )}
                    </div>
                  )}

                  {reviewingId === booking._id && (
                    <div className="inline-form-card" style={{ marginTop: 10 }}>
                      <label>Rate your service experience</label>
                      <div className="star-picker">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            type="button"
                            key={star}
                            className={rating >= star ? "active" : ""}
                            onClick={() => setRating(star)}
                          >
                            ★
                          </button>
                        ))}
                      </div>
                      <textarea
                        value={reviewText}
                        onChange={(e) => setReviewText(e.target.value)}
                        placeholder="Share feedback on technician punctuality and repair quality..."
                      />
                      <div className="card-actions">
                        <button
                          type="button"
                          onClick={() => setReviewingId(null)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="solid"
                          disabled={saving}
                          onClick={() => handleSaveReview(booking._id)}
                        >
                          {saving ? "Saving..." : "Submit review"}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="card-actions">
                    <button type="button" onClick={onNeedHelp}>
                      Get help
                    </button>
                    {booking.status === "completed" ? (
                      <button
                        type="button"
                        className="solid"
                        onClick={() => {
                          setReviewingId(booking._id);
                          setRating(booking.rating || 5);
                          setReviewText(booking.review || "");
                        }}
                      >
                        {booking.rating ? "Update review" : "Rate service"}
                      </button>
                    ) : booking.status === "pending" ? (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleCancel(booking._id)}
                      >
                        Cancel booking
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="solid"
                        onClick={() => onBookAgain(booking.category)}
                      >
                        Book again
                      </button>
                    )}
                  </div>
                </div>
              )}
            </article>
          );
        })
      )}
    </section>
  );
}

export function CustomerTicketsPage({
  tickets,
  loading,
  ticketApiBlocked,
  onRefresh,
  onNotify,
}: {
  tickets: TicketItem[];
  loading: boolean;
  ticketApiBlocked?: boolean;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [showComposer, setShowComposer] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<TicketCategory>("service");
  const [priority, setPriority] = useState<TicketPriority>("medium");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [apiRestricted, setApiRestricted] = useState(Boolean(ticketApiBlocked));
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  const faqs = [
    [
      "Booking and rescheduling",
      "You can cancel any pending booking directly from the Bookings tab, or contact support for instant slot changes.",
    ],
    [
      "Payments, refunds and invoices",
      "UPI and card payments are recorded immediately. Cash payments are collected after repair completion.",
    ],
    [
      "Service warranty and rework",
      "Every ServiGo repair includes a 30-day service warranty. Raise a ticket if an issue recurs.",
    ],
    [
      "How verified experts are selected",
      "Every technician undergoes ID verification and admin approval before receiving customer jobs.",
    ],
  ];

  const visibleTickets = useMemo(() => {
    if (statusFilter === "all") return tickets;
    return tickets.filter((t) => t.status === statusFilter);
  }, [tickets, statusFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      onNotify("Title and description are required.", true);
      return;
    }
    try {
      setSubmitting(true);
      await createTicket({
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
      });
      setTitle("");
      setDescription("");
      setShowComposer(false);
      await onRefresh();
      onNotify("Support ticket created!");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not create ticket";
      if (msg.toLowerCase().includes("technician only")) {
        setApiRestricted(true);
        setShowComposer(false);
        onNotify(
          "Ticket endpoint is blocked by backend technician middleware; please call support helpline directly.",
          true
        );
      } else {
        onNotify(msg, true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="page-section tickets-page">
      <div className="page-heading">
        <span className="kicker">WE ARE HERE TO HELP</span>
        <h2>Support & help.</h2>
        <p>Raise a ticket or track resolutions from our support team.</p>
      </div>

      <div className="help-callout">
        <span>
          <Icon name="headset" />
        </span>
        <div>
          <b>Need urgent help?</b>
          <small>Call our service desk: +91 79705 03756</small>
        </div>
        <a
          href="tel:+917970503756"
          aria-label="Call ServiGo support"
          style={{
            width: 34,
            height: 34,
            borderRadius: "50%",
            background: "var(--lime)",
            color: "var(--brand-dark)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <Icon name="phone" size={16} />
        </a>
      </div>

      {(apiRestricted || ticketApiBlocked) && (
        <div
          className="inline-form-card"
          style={{ background: "#fff8eb", borderColor: "#f3d59c", marginBottom: 12 }}
        >
          <b style={{ fontSize: 12, color: "#8e5b14" }}>
            Direct phone support active
          </b>
          <small style={{ color: "#7a5b2b" }}>
            Note: In the existing backend (`backend/index.js`), `technicianRoutes`
            is mounted before `ticketRoutes`, which blocks customer ticket API
            calls (`403`). Use the helpline button above to reach support immediately.
          </small>
        </div>
      )}

      {!(apiRestricted || ticketApiBlocked) && (
        <button
          type="button"
          className="floating-action"
          style={{ marginBottom: 14, marginTop: 0 }}
          onClick={() => setShowComposer(!showComposer)}
        >
          <Icon name="ticket" size={17} />{" "}
          {showComposer ? "Close ticket form" : "Raise a new ticket"}
        </button>
      )}

      {showComposer && (
        <form className="inline-form-card" onSubmit={handleSubmit}>
          <h3>Raise a support ticket</h3>
          <label htmlFor="tk-title">
            Issue title *
            <input
              id="tk-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Technician arrival update or billing query"
              required
            />
          </label>
          <div className="inline-form-grid">
            <label htmlFor="tk-cat">
              Category
              <select
                id="tk-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as TicketCategory)}
              >
                <option value="service">Service</option>
                <option value="billing">Billing</option>
                <option value="technical">Technical</option>
                <option value="complaint">Complaint</option>
                <option value="feedback">Feedback</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label htmlFor="tk-prio">
              Priority
              <select
                id="tk-prio"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TicketPriority)}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </label>
          </div>
          <label htmlFor="tk-desc">
            Describe your issue *
            <textarea
              id="tk-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Include booking details or what went wrong..."
              required
            />
          </label>
          <button
            type="submit"
            className="primary-pill-btn"
            disabled={submitting}
          >
            {submitting ? "Submitting..." : "Submit ticket"}
          </button>
        </form>
      )}

      <div className="filter-chips">
        {[
          ["all", "All"],
          ["open", "Open"],
          ["in_progress", "In progress"],
          ["resolved", "Resolved"],
        ].map(([val, label]) => (
          <button
            type="button"
            key={val}
            className={statusFilter === val ? "active" : ""}
            onClick={() => setStatusFilter(val)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="empty-mini">Loading your tickets...</div>
      ) : visibleTickets.length === 0 ? (
        <div className="empty-mini">
          No tickets in this view. Tap "Raise a new ticket" above if you need help.
        </div>
      ) : (
        visibleTickets.map((ticket) => (
          <article
            className="support-ticket-card"
            key={ticket._id}
            style={{ marginBottom: 10 }}
          >
            <div>
              <span className="priority-dot" />
              <small>
                #{ticket._id.slice(-6).toUpperCase()} ·{" "}
                {ticket.priority.toUpperCase()} · {ticket.category.toUpperCase()}
              </small>
              <StatusPill tone={statusToTone(ticket.status)}>
                {formatBookingStatus(ticket.status)}
              </StatusPill>
            </div>
            <h3>{ticket.title}</h3>
            <p>{ticket.description}</p>
            {ticket.resolution && (
              <div className="message-preview">
                <div className="tech-avatar">SG</div>
                <p>
                  <b>Support resolution</b>
                  <br />
                  {ticket.resolution}
                </p>
              </div>
            )}
          </article>
        ))
      )}

      <div className="section-title workspace-title">
        <div>
          <span className="kicker">SELF SERVICE</span>
          <h3>Popular help topics</h3>
        </div>
      </div>
      <div className="faq-list">
        {faqs.map(([q, a], idx) => (
          <div key={q}>
            <button
              type="button"
              onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
            >
              <span>{q}</span>
              <Icon name="chevron" size={17} />
            </button>
            {openFaq === idx && (
              <div
                style={{
                  padding: "0 12px 12px",
                  fontSize: 12,
                  color: "var(--muted)",
                  background: "#fbfdfc",
                }}
              >
                {a}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
