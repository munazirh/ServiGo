import { useEffect, useState } from "react";
import { Icon } from "../../components/Icons";
import {
  createSupportCallerBooking,
  fetchSupportCustomerProfile,
  searchSupportCustomers,
} from "../../services/api";
import type { AuthUser, BookingItem, ServiceItem } from "../../types";
import { AdminPageHeader } from "../components/AdminShell";
import type { AdminNavParams, AdminRoute } from "../types";
import { formatINRFull } from "../utils/format";

interface PhoneBookingScreenProps {
  services: ServiceItem[];
  users: AuthUser[];
  params: AdminNavParams;
  onNavigate: (route: AdminRoute, params?: AdminNavParams) => void;
  onCreated: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PhoneBookingScreen({
  services,
  users,
  params,
  onNavigate,
  onCreated,
  onNotify,
}: PhoneBookingScreenProps) {
  const [callerQuery, setCallerQuery] = useState(params.search || "");
  const [matches, setMatches] = useState<AuthUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<AuthUser | null>(null);
  const [pastBookings, setPastBookings] = useState<BookingItem[]>([]);

  const activeServices = services.filter((s) => s.isActive);
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [serviceId, setServiceId] = useState(activeServices[0]?._id || "");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState("10:00 AM");
  const [location, setLocation] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "upi" | "card">("cash");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!serviceId && activeServices[0]?._id) {
      setServiceId(activeServices[0]._id);
    }
  }, [activeServices, serviceId]);

  useEffect(() => {
    const q = callerQuery.trim();
    if (q.length < 2) {
      setMatches(
        users
          .filter((u) => {
            const r = String(u.role || "").toLowerCase();
            return r === "customer" || r === "user";
          })
          .slice(0, 6)
      );
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchSupportCustomers(q);
        if (!cancelled) setMatches(res);
      } catch {
        if (!cancelled) {
          const ql = q.toLowerCase();
          setMatches(
            users.filter((u) =>
              [u.name, u.phone || "", u.email || ""].join(" ").toLowerCase().includes(ql)
            )
          );
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [callerQuery, users]);

  const selectCaller = async (cust: AuthUser) => {
    setSelectedCustomer(cust);
    setCustomerName(cust.name || "");
    setCustomerPhone(cust.phone || "");
    setCustomerEmail(cust.email || "");
    try {
      const profile = await fetchSupportCustomerProfile(cust.phone || cust.email);
      setPastBookings(profile.bookings || []);
      const lastLoc = profile.bookings?.[0]?.location;
      if (lastLoc && !location) setLocation(lastLoc);
    } catch {
      setPastBookings([]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    if (!customerPhone.trim() || !serviceId || !date || !location.trim()) {
      setErrorMsg("Customer phone, service, date, and service address are required.");
      return;
    }
    setSubmitting(true);
    try {
      await createSupportCallerBooking({
        customerPhone: customerPhone.trim(),
        customerName: customerName.trim() || undefined,
        customerEmail: customerEmail.trim() || undefined,
        serviceId,
        date,
        time,
        location: location.trim(),
        paymentMethod,
      });
      onNotify("Phone booking created and added to dispatch queue.");
      await onCreated();
      onNavigate("bookings", { status: "pending" });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to create phone booking."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const chosenService = activeServices.find((s) => s._id === serviceId);

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Phone Booking Desk"
        description="Look up an incoming caller by phone or name, review past orders, and dispatch immediately."
        actions={
          <button
            type="button"
            className="adm-secondary-btn"
            onClick={() => onNavigate("bookings")}
          >
            Back to Bookings
          </button>
        }
      />

      <div className="adm-split-2">
        {/* Left: Caller Lookup */}
        <section className="adm-panel-card">
          <div className="adm-panel-head">
            <div>
              <h3>1. Caller lookup</h3>
              <p>Search by phone, name, or email to pre-fill caller details</p>
            </div>
          </div>

          <div className="adm-search-box">
            <Icon name="search" size={15} />
            <input
              type="search"
              aria-label="Search callers"
              placeholder="Enter phone number or name..."
              value={callerQuery}
              onChange={(e) => setCallerQuery(e.target.value)}
            />
          </div>

          {searching && <small className="adm-muted-sm">Searching customers...</small>}

          <div className="adm-caller-pills">
            {matches.length === 0 ? (
              <div className="adm-panel-empty">
                No existing customer match — enter caller details on the form to create one automatically.
              </div>
            ) : (
              matches.map((m) => {
                const uid = m._id || m.id || m.email;
                const active = (selectedCustomer?._id || selectedCustomer?.id) === (m._id || m.id);
                return (
                  <button
                    key={uid}
                    type="button"
                    className={`adm-caller-pill ${active ? "is-active" : ""}`}
                    onClick={() => selectCaller(m)}
                  >
                    <b>{m.name}</b>
                    <small className="adm-mono tnum">{m.phone || m.email}</small>
                  </button>
                );
              })
            )}
          </div>

          {selectedCustomer && (
            <div className="adm-detail-block">
              <h4>Recent caller bookings ({pastBookings.length})</h4>
              {pastBookings.length === 0 ? (
                <p className="adm-muted-sm">No previous orders found for this customer.</p>
              ) : (
                <ul className="adm-history-mini">
                  {pastBookings.slice(0, 4).map((b) => (
                    <li key={b._id}>
                      <span>{b.serviceName}</span>
                      <small className="tnum">
                        {b.date} · {formatINRFull(b.price)} · {b.status}
                      </small>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* Right: Booking Form */}
        <section className="adm-panel-card">
          <div className="adm-panel-head">
            <div>
              <h3>2. Order details</h3>
              <p>Creates a pending booking ready for technician dispatch</p>
            </div>
          </div>

          <form className="adm-form-stack" onSubmit={handleSubmit}>
            <div className="adm-form-grid-2">
              <label className="adm-field">
                <span>Caller phone *</span>
                <input
                  type="tel"
                  required
                  placeholder="+91 9876543210"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                />
              </label>
              <label className="adm-field">
                <span>Customer name</span>
                <input
                  type="text"
                  placeholder="Full name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
              </label>
            </div>

            <label className="adm-field">
              <span>Customer email (optional)</span>
              <input
                type="email"
                placeholder="customer@example.com"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
              />
            </label>

            <label className="adm-field">
              <span>Service *</span>
              <select
                value={serviceId}
                onChange={(e) => setServiceId(e.target.value)}
                required
              >
                {activeServices.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name} ({s.category}) — {formatINRFull(s.price)}
                  </option>
                ))}
              </select>
            </label>

            <div className="adm-form-grid-2">
              <label className="adm-field">
                <span>Preferred date *</span>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label className="adm-field">
                <span>Time slot</span>
                <select value={time} onChange={(e) => setTime(e.target.value)}>
                  <option value="09:00 AM">09:00 AM</option>
                  <option value="10:00 AM">10:00 AM</option>
                  <option value="12:00 PM">12:00 PM</option>
                  <option value="02:00 PM">02:00 PM</option>
                  <option value="04:00 PM">04:00 PM</option>
                  <option value="06:00 PM">06:00 PM</option>
                </select>
              </label>
            </div>

            <label className="adm-field">
              <span>Service address / locality *</span>
              <input
                type="text"
                required
                placeholder="House no, street, landmark, Godda"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </label>

            <div className="adm-form-grid-2">
              <label className="adm-field">
                <span>Payment method</span>
                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as "cash" | "upi" | "card")
                  }
                >
                  <option value="cash">Cash on service</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                </select>
              </label>
              <div className="adm-price-preview">
                <span>Estimated charge</span>
                <strong className="tnum">
                  {chosenService ? formatINRFull(chosenService.price) : "—"}
                </strong>
              </div>
            </div>

            {errorMsg && (
              <div className="adm-form-error" role="alert">
                {errorMsg}
              </div>
            )}

            <div className="adm-form-actions">
              <button
                type="submit"
                className="adm-primary-btn"
                disabled={submitting}
              >
                {submitting ? "Creating booking..." : "Create phone booking"}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
