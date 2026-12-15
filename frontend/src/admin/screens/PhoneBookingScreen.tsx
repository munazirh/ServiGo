import { useEffect, useMemo, useState } from "react";
import { GearLoader } from "../../components/loading";
import {
  createSupportCallerBooking,
  fetchSupportCustomerProfile,
  searchSupportCustomers,
} from "../../shared/services/api";
import type { AuthUser, BookingItem, ServiceItem } from "../../types";
import { AdminPageHeader } from "../components/AdminShell";
import {
  Combobox,
  type ComboboxOption,
  SearchField,
  SelectInput,
  TextInput,
} from "../components/FormControls";
import type { AdminNavParams, AdminRoute } from "../types";
import { formatDisplayDate, formatINRFull } from "../utils/format";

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

  const activeServices = useMemo(() => services.filter((s) => s.isActive), [services]);
  const serviceOptions = useMemo<ComboboxOption[]>(
    () =>
      activeServices.map((s) => ({
        value: s._id,
        label: `${s.name} — ${formatINRFull(s.price)}`,
        sublabel: `${s.category.toUpperCase()} · ${s.etaMinutes || 45} min`,
        keywords: `${s.name} ${s.category} ${s.description || ""}`,
      })),
    [activeServices]
  );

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
  const [fieldErrors, setFieldErrors] = useState<{
    phone?: string;
    service?: string;
    location?: string;
  }>({});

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
            users.filter((u) => {
              const r = String(u.role || "").toLowerCase();
              return (
                (r === "customer" || r === "user") &&
                [u.name, u.phone || "", u.email || ""].join(" ").toLowerCase().includes(ql)
              );
            })
          );
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 240);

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
    setFieldErrors((f) => ({ ...f, phone: undefined }));
    try {
      const profile = await fetchSupportCustomerProfile(cust.phone || cust.email);
      setPastBookings(profile.bookings || []);
      const lastLoc = profile.bookings?.[0]?.location;
      if (lastLoc && !location) {
        setLocation(lastLoc);
        setFieldErrors((f) => ({ ...f, location: undefined }));
      }
    } catch {
      setPastBookings([]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    const nextErrs: { phone?: string; service?: string; location?: string } = {};
    if (!customerPhone.trim() || customerPhone.replace(/\D/g, "").length < 10) {
      nextErrs.phone = "Enter a valid 10-digit customer phone number.";
    }
    if (!serviceId) {
      nextErrs.service = "Select a service to book.";
    }
    if (!location.trim()) {
      nextErrs.location = "Enter full street address or landmark.";
    }
    setFieldErrors(nextErrs);
    if (Object.keys(nextErrs).length > 0 || !date) {
      setErrorMsg("Please review the highlighted booking fields.");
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
  const canSubmit =
    !submitting &&
    customerPhone.trim().length > 0 &&
    serviceId.length > 0 &&
    date.length > 0 &&
    location.trim().length > 0;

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

          <SearchField
            value={callerQuery}
            onChange={setCallerQuery}
            placeholder="Enter phone number or name..."
            ariaLabel="Search callers"
          />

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
                    <small className="tnum">{m.phone || m.email}</small>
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
                        {formatDisplayDate(b.date)} · {formatINRFull(b.price)} · {b.status}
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

          <form className="adm-form-stack" noValidate onSubmit={handleSubmit}>
            <div className="adm-form-grid-2">
              <TextInput
                label="Caller phone"
                required
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+91 9876543210"
                value={customerPhone}
                error={fieldErrors.phone}
                onChange={(e) => {
                  setCustomerPhone(e.target.value);
                  if (fieldErrors.phone) setFieldErrors((f) => ({ ...f, phone: undefined }));
                }}
              />
              <TextInput
                label="Customer name"
                type="text"
                autoComplete="name"
                placeholder="Full name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </div>

            <TextInput
              label="Customer email (optional)"
              type="email"
              autoComplete="email"
              placeholder="customer@example.com"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
            />

            <Combobox
              label="Service"
              required
              value={serviceId}
              options={serviceOptions}
              placeholder="Search and select service..."
              searchPlaceholder="Filter by appliance or service..."
              emptyText="No active service found."
              error={fieldErrors.service}
              onChange={(nextId) => {
                setServiceId(nextId);
                if (fieldErrors.service) setFieldErrors((f) => ({ ...f, service: undefined }));
              }}
            />

            <div className="adm-form-grid-2">
              <TextInput
                label="Preferred date"
                required
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
              <SelectInput
                label="Time slot"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              >
                <option value="09:00 AM">09:00 AM</option>
                <option value="10:00 AM">10:00 AM</option>
                <option value="12:00 PM">12:00 PM</option>
                <option value="02:00 PM">02:00 PM</option>
                <option value="04:00 PM">04:00 PM</option>
                <option value="06:00 PM">06:00 PM</option>
              </SelectInput>
            </div>

            <TextInput
              label="Service address / locality"
              required
              type="text"
              autoComplete="street-address"
              placeholder="House no, street, landmark, Godda"
              value={location}
              error={fieldErrors.location}
              onChange={(e) => {
                setLocation(e.target.value);
                if (fieldErrors.location) setFieldErrors((f) => ({ ...f, location: undefined }));
              }}
            />

            <div className="adm-form-grid-2">
              <SelectInput
                label="Payment method"
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as "cash" | "upi" | "card")
                }
              >
                <option value="cash">Cash on service</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
              </SelectInput>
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
                disabled={!canSubmit}
              >
                {submitting ? (
                  <>
                    <GearLoader size="sm" />
                    <span>Saving...</span>
                  </>
                ) : (
                  "Create phone booking"
                )}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
