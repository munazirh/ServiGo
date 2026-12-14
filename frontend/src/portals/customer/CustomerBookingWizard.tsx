import { useEffect, useId, useMemo, useState } from "react";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { PhoneInput } from "../../components/PhoneInput";
import { BUSINESS_CONFIG } from "../../config/business";
import { COPY } from "../../copy";
import { createBooking } from "../../shared/services/api";
import { formatINR } from "../../shared/utils/media";
import type { AuthUser, BookingItem, SavedAddress, ServiceItem } from "../../types";
import {
  CATEGORY_PRESETS,
  getCategoryPreset,
  TIME_SLOTS,
} from "../../utils/catalog";
import { UPI_REF_REGEX } from "../../utils/passwordPolicy";
import {
  extract10Digits,
  getSavedAddresses,
  saveAddressesList,
} from "../../utils/session";

const DRAFT_KEY_PREFIX = "servigo-booking-draft";

interface BookingDraft {
  step: number;
  serviceId: string;
  issueNotes: string;
  fullName: string;
  phoneDigits: string;
  addressLine1: string;
  addressLine2: string;
  landmark: string;
  subcity: string;
  city: string;
  stateName: string;
  pincode: string;
  googleMapsLink: string;
  selectedDate: string;
  selectedTime: string;
  paymentMethod: "upi" | "card" | "cash";
}

function getUpcomingDays(count = 6) {
  const out: { label: string; sub: string; iso: string }[] = [];
  const base = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    out.push({
      label:
        i === 0
          ? "Today"
          : i === 1
            ? "Tomorrow"
            : d.toLocaleDateString("en-IN", { weekday: "short" }),
      sub: `${day} ${d.toLocaleDateString("en-IN", { month: "short" })}`,
      iso: `${yr}-${mo}-${day}`,
    });
  }
  return out;
}

function isSlotDisabled(dateIso: string, slotHHmm: string): boolean {
  const now = new Date();
  const dt = new Date(`${dateIso}T${slotHHmm}:00`);
  if (Number.isNaN(dt.getTime())) return false;
  return dt.getTime() <= now.getTime() + 15 * 60_000;
}

function downloadCalendarInvite(booking: BookingItem) {
  const startStr = `${booking.date.replace(/-/g, "")}T${(booking.time || "10:00").replace(":", "")}00`;
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ServiGo//Home Services//EN",
    "BEGIN:VEVENT",
    `UID:${booking._id}@servigo.me`,
    `DTSTART:${startStr}`,
    `SUMMARY:ServiGo - ${booking.serviceName}`,
    `LOCATION:${booking.location}`,
    `DESCRIPTION:Booking ID ${booking._id} · ₹${booking.price}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `servigo-booking-${booking._id.slice(-6)}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

interface CustomerBookingWizardProps {
  open: boolean;
  services: ServiceItem[];
  initialCategoryOrServiceId?: string;
  user?: AuthUser | null;
  onClose: () => void;
  onBooked: (booking: BookingItem) => void;
  onTrackBooking: (bookingId: string) => void;
  onNotify?: (msg: string, isError?: boolean) => void;
}

export function CustomerBookingWizard({
  open,
  services,
  initialCategoryOrServiceId,
  user,
  onClose,
  onBooked,
  onTrackBooking,
  onNotify,
}: CustomerBookingWizardProps) {
  const titleId = useId();
  const days = useMemo(() => getUpcomingDays(6), []);
  const draftKey = `${DRAFT_KEY_PREFIX}-${user?._id || user?.id || "guest"}`;

  const [step, setStep] = useState(1);
  const [catFilter, setCatFilter] = useState("all");
  const [serviceId, setServiceId] = useState("");
  const [issueNotes, setIssueNotes] = useState("");
  const [savedAddrs, setSavedAddrs] = useState<SavedAddress[]>(() => getSavedAddresses());
  const [fullName, setFullName] = useState(user?.name || "");
  const [phoneDigits, setPhoneDigits] = useState(extract10Digits(user?.phone || ""));
  const [addressLine1, setAddressLine1] = useState("");
  const [addressLine2, setAddressLine2] = useState("");
  const [landmark, setLandmark] = useState("");
  const [subcity, setSubcity] = useState("Godda Town");
  const [city, setCity] = useState("Godda");
  const [stateName, setStateName] = useState("Jharkhand");
  const [pincode, setPincode] = useState("814133");
  const [googleMapsLink, setGoogleMapsLink] = useState("");
  const [saveAddressForFuture, setSaveAddressForFuture] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);

  const [selectedDate, setSelectedDate] = useState(days[1]?.iso || days[0].iso);
  const [selectedTime, setSelectedTime] = useState("10:00");
  const [paymentMethod, setPaymentMethod] = useState<"upi" | "card" | "cash">("upi");
  const [paymentReference, setPaymentReference] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmedBooking, setConfirmedBooking] = useState<BookingItem | null>(null);
  const [attemptKey, setAttemptKey] = useState<string>(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `bk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  // Restore draft or preselect service when opened
  useEffect(() => {
    if (!open) return;
    setError("");
    setConfirmedBooking(null);
    setAttemptKey(
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `bk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    );
    setSavedAddrs(getSavedAddresses());

    let restored: Partial<BookingDraft> | null = null;
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) restored = JSON.parse(raw) as Partial<BookingDraft>;
    } catch {
      restored = null;
    }

    const addrs = getSavedAddresses();
    const def = addrs.find((a) => a.isDefault) || addrs[0];

    setFullName(restored?.fullName || def?.fullName || user?.name || "");
    setPhoneDigits(
      restored?.phoneDigits || extract10Digits(def?.phone || user?.phone || "")
    );
    setAddressLine1(restored?.addressLine1 || def?.addressLine1 || "");
    setAddressLine2(restored?.addressLine2 || def?.addressLine2 || "");
    setLandmark(restored?.landmark || def?.landmark || "");
    setSubcity(restored?.subcity || "Godda Town");
    setCity(restored?.city || def?.city || "Godda");
    setStateName(restored?.stateName || def?.state || "Jharkhand");
    setPincode(restored?.pincode || def?.pincode || "814133");
    setGoogleMapsLink(restored?.googleMapsLink || "");
    setIssueNotes(restored?.issueNotes || "");
    if (restored?.selectedDate && days.some((d) => d.iso === restored?.selectedDate)) {
      setSelectedDate(restored.selectedDate);
    }
    if (restored?.selectedTime) setSelectedTime(restored.selectedTime);
    if (restored?.paymentMethod) setPaymentMethod(restored.paymentMethod);

    if (initialCategoryOrServiceId) {
      const match = services.find((s) => s._id === initialCategoryOrServiceId);
      if (match) {
        setCatFilter(match.category.toLowerCase());
        setServiceId(match._id);
      } else {
        const cat = initialCategoryOrServiceId.toLowerCase();
        setCatFilter(cat);
        const first = services.find((s) => s.category.toLowerCase() === cat);
        setServiceId(first?._id || services[0]?._id || "");
      }
      setStep(1);
    } else {
      setServiceId(restored?.serviceId || services[0]?._id || "");
      setStep(restored?.step && restored.step >= 1 && restored.step <= 4 ? restored.step : 1);
    }
  }, [open, initialCategoryOrServiceId, services, user, draftKey, days]);

  // Persist local draft cleanly while editing
  useEffect(() => {
    if (!open || confirmedBooking) return;
    try {
      const payload: BookingDraft = {
        step,
        serviceId,
        issueNotes,
        fullName,
        phoneDigits,
        addressLine1,
        addressLine2,
        landmark,
        subcity,
        city,
        stateName,
        pincode,
        googleMapsLink,
        selectedDate,
        selectedTime,
        paymentMethod,
      };
      localStorage.setItem(draftKey, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [
    open,
    confirmedBooking,
    draftKey,
    step,
    serviceId,
    issueNotes,
    fullName,
    phoneDigits,
    addressLine1,
    addressLine2,
    landmark,
    subcity,
    city,
    stateName,
    pincode,
    googleMapsLink,
    selectedDate,
    selectedTime,
    paymentMethod,
  ]);

  const filteredServices = useMemo(() => {
    if (catFilter === "all") return services;
    return services.filter((s) => s.category.toLowerCase() === catFilter);
  }, [services, catFilter]);

  const activeService = useMemo(
    () => services.find((s) => s._id === serviceId) || filteredServices[0] || services[0] || null,
    [services, filteredServices, serviceId]
  );

  if (!open) return null;

  const applySavedAddress = (addr: SavedAddress) => {
    setFullName(addr.fullName || user?.name || "");
    setPhoneDigits(extract10Digits(addr.phone || user?.phone || ""));
    setAddressLine1(addr.addressLine1 || "");
    setAddressLine2(addr.addressLine2 || "");
    setLandmark(addr.landmark || "");
    setCity(addr.city || "Godda");
    setStateName(addr.state || "Jharkhand");
    setPincode(addr.pincode || "814133");
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      onNotify?.("Location GPS is not supported on this device.", true);
      return;
    }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setGoogleMapsLink(`https://maps.google.com/?q=${latitude},${longitude}`);
        if (!addressLine1.trim()) {
          setAddressLine1(`GPS Pin (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`);
        }
        setGeoBusy(false);
        onNotify?.("GPS coordinates attached cleanly.");
      },
      () => {
        setGeoBusy(false);
        onNotify?.("Could not fetch GPS. Please type your house/street address.", true);
      },
      { timeout: 8000 }
    );
  };

  const goNext = () => {
    setError("");
    if (step === 1 && !activeService) {
      setError("Please pick a service to continue.");
      return;
    }
    if (step === 2) {
      if (fullName.trim().length < 2) {
        setError("Please enter contact full name.");
        return;
      }
      if (!/^\d{10}$/.test(phoneDigits)) {
        setError("Please enter a valid 10-digit mobile number.");
        return;
      }
      if (addressLine1.trim().length < 4) {
        setError("Please enter house / flat / street address.");
        return;
      }
      if (!/^\d{6}$/.test(pincode.trim())) {
        setError("Please enter a valid 6-digit pincode.");
        return;
      }
    }
    if (step === 3 && isSlotDisabled(selectedDate, selectedTime)) {
      setError("Selected time slot has passed. Please pick an upcoming slot.");
      return;
    }
    setStep((s) => Math.min(4, s + 1));
  };

  const handleConfirmBooking = async () => {
    if (!activeService || submitting) return;
    const cleanRef = paymentReference.trim();
    if (paymentMethod === "upi" && cleanRef && !UPI_REF_REGEX.test(cleanRef)) {
      setError("UPI transaction ID / UTR must be 8-30 letters or digits (no spaces).");
      return;
    }
    setError("");
    try {
      setSubmitting(true);
      const formattedPhone = `+91${phoneDigits}`;
      const line2Combined = [
        addressLine2.trim(),
        subcity,
        issueNotes.trim() ? `Note: ${issueNotes.trim()}` : "",
      ]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 180);

      const created = await createBooking({
        serviceId: activeService._id,
        date: selectedDate,
        time: selectedTime,
        paymentMethod,
        paymentReference: paymentMethod === "upi" && cleanRef ? cleanRef : undefined,
        idempotencyKey: attemptKey,
        location: `${addressLine1.trim()}, ${subcity}, ${city.trim()}`,
        address: {
          fullName: fullName.trim(),
          phone: formattedPhone,
          addressLine1: addressLine1.trim(),
          addressLine2: line2Combined || undefined,
          landmark: landmark.trim() || undefined,
          city: city.trim(),
          state: stateName.trim(),
          pincode: pincode.trim(),
          googleMapsLink: googleMapsLink || undefined,
        },
      });

      if (saveAddressForFuture) {
        const nextAddr: SavedAddress = {
          id: `addr-${Date.now()}`,
          label: "Saved",
          fullName: fullName.trim(),
          phone: formattedPhone,
          addressLine1: addressLine1.trim(),
          addressLine2: addressLine2.trim(),
          landmark: landmark.trim(),
          city: city.trim(),
          state: stateName.trim(),
          pincode: pincode.trim(),
          isDefault: savedAddrs.length === 0,
        };
        saveAddressesList([nextAddr, ...savedAddrs].slice(0, 6));
      }

      try {
        localStorage.removeItem(draftKey);
      } catch {
        // ignore
      }
      setConfirmedBooking(created);
      onBooked(created);
      onNotify?.("Booking confirmed!");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not place booking. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="cust-wizard-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="cust-wizard-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="cust-wizard-head">
          <h2 id={titleId}>
            {confirmedBooking ? "Booking Confirmed!" : "Schedule Doorstep Visit"}
          </h2>
          <button
            type="button"
            className="cust-icon-btn"
            aria-label="Close booking wizard"
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {!confirmedBooking && (
          <div className="cust-wizard-steps" aria-label="Booking progress">
            {["1. Service", "2. Address", "3. Slot", "4. Confirm"].map((lbl, i) => {
              const num = i + 1;
              return (
                <div
                  key={lbl}
                  className={`cust-step-pill ${
                    step === num ? "is-active" : step > num ? "is-done" : ""
                  }`}
                >
                  {lbl}
                </div>
              );
            })}
          </div>
        )}

        <div className="cust-wizard-body">
          {error && (
            <div className="cust-err-banner" role="alert">
              {error}
            </div>
          )}

          {confirmedBooking ? (
            <div className="cust-card">
              <span className="cust-hero-kicker">
                <Icon name="check" size={14} /> CONFIRMED BOOKING
              </span>
              <h3>{confirmedBooking.serviceName}</h3>
              <p>
                Booking ID: <strong className="cust-tnum">{confirmedBooking._id}</strong>
              </p>
              <p>
                Slot:{" "}
                <strong className="cust-tnum">
                  {confirmedBooking.date} · {confirmedBooking.time}
                </strong>
              </p>
              <p>Address: {confirmedBooking.location}</p>
              <p>
                Amount: <strong className="cust-tnum">{formatINR(confirmedBooking.price)}</strong> (
                {confirmedBooking.paymentMethod.toUpperCase()} ·{" "}
                {confirmedBooking.paymentStatus === "paid"
                  ? "Paid"
                  : confirmedBooking.paymentMethod === "cash"
                    ? "Pay on visit"
                    : "Payment being confirmed"})
              </p>
              <div className="cust-chip-row">
                <button
                  type="button"
                  className="cust-btn cust-btn-secondary"
                  onClick={() => downloadCalendarInvite(confirmedBooking)}
                >
                  <Icon name="calendar" size={16} /> Add to calendar
                </button>
                <button
                  type="button"
                  className="cust-btn cust-btn-primary"
                  onClick={() => {
                    onClose();
                    onTrackBooking(confirmedBooking._id);
                  }}
                >
                  Track booking →
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Always-visible live price summary */}
              {activeService && (
                <div className="cust-price-summary-box">
                  <div>
                    <small>{getCategoryPreset(activeService.category).name}</small>
                    <div>
                      <b>{activeService.name}</b>
                    </div>
                  </div>
                  <div>
                    <small>Upfront total</small>
                    <div className="cust-price-tag cust-tnum">
                      {formatINR(activeService.price)}
                    </div>
                  </div>
                </div>
              )}

              {step === 1 && (
                <div className="cust-form-grid">
                  <div className="cust-field">
                    <label htmlFor="bw-cat">Appliance category</label>
                    <select
                      id="bw-cat"
                      className="cust-select"
                      value={catFilter}
                      onChange={(e) => {
                        const nextCat = e.target.value;
                        setCatFilter(nextCat);
                        const match = services.find(
                          (s) => nextCat === "all" || s.category.toLowerCase() === nextCat
                        );
                        if (match) setServiceId(match._id);
                      }}
                    >
                      <option value="all">All appliances</option>
                      {CATEGORY_PRESETS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="cust-field">
                    <label htmlFor="bw-srv">Select service</label>
                    <select
                      id="bw-srv"
                      className="cust-select"
                      value={activeService?._id || ""}
                      onChange={(e) => setServiceId(e.target.value)}
                    >
                      {filteredServices.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.name} — ₹{s.price}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="cust-field">
                    <label htmlFor="bw-notes">Issue description (optional)</label>
                    <textarea
                      id="bw-notes"
                      rows={3}
                      maxLength={140}
                      className="cust-textarea"
                      placeholder="e.g., Split AC not cooling well, indoor water dripping..."
                      value={issueNotes}
                      onChange={(e) => setIssueNotes(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="cust-form-grid">
                  {savedAddrs.length > 0 && (
                    <div>
                      <small>Saved addresses</small>
                      <div className="cust-chip-row">
                        {savedAddrs.map((addr) => (
                          <button
                            type="button"
                            key={addr.id}
                            className="cust-tag-chip"
                            onClick={() => applySavedAddress(addr)}
                          >
                            {addr.label}: {addr.addressLine1}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="cust-form-grid cust-form-grid-2">
                    <div className="cust-field">
                      <label htmlFor="bw-name">Full name</label>
                      <input
                        id="bw-name"
                        type="text"
                        className="cust-input"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                      />
                    </div>
                    <div className="cust-field">
                      <PhoneInput
                        id="bw-phone"
                        label="Mobile number (+91)"
                        required
                        value={phoneDigits}
                        onChange={setPhoneDigits}
                      />
                    </div>
                  </div>

                  <div className="cust-field">
                    <label htmlFor="bw-line1">House / Flat / Street address</label>
                    <input
                      id="bw-line1"
                      type="text"
                      className="cust-input"
                      autoComplete="street-address"
                      placeholder="House no, mohalla, road name"
                      value={addressLine1}
                      onChange={(e) => setAddressLine1(e.target.value)}
                    />
                  </div>

                  <div className="cust-form-grid cust-form-grid-2">
                    <div className="cust-field">
                      <label htmlFor="bw-subcity">Service area</label>
                      <select
                        id="bw-subcity"
                        className="cust-select"
                        value={subcity}
                        onChange={(e) => setSubcity(e.target.value)}
                      >
                        {BUSINESS_CONFIG.subcities.map((area) => (
                          <option key={area} value={area}>
                            {area}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="cust-field">
                      <label htmlFor="bw-pin">Pincode</label>
                      <input
                        id="bw-pin"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        className="cust-input cust-tnum"
                        value={pincode}
                        onChange={(e) =>
                          setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))
                        }
                      />
                    </div>
                  </div>

                  <div className="cust-form-grid cust-form-grid-2">
                    <div className="cust-field">
                      <label htmlFor="bw-landmark">Landmark (optional)</label>
                      <input
                        id="bw-landmark"
                        type="text"
                        className="cust-input"
                        value={landmark}
                        onChange={(e) => setLandmark(e.target.value)}
                      />
                    </div>
                    <div className="cust-field">
                      <label>Location pin</label>
                      <button
                        type="button"
                        className="cust-btn cust-btn-secondary"
                        disabled={geoBusy}
                        onClick={handleUseGps}
                      >
                        <Icon name="location" size={16} />
                        {geoBusy
                          ? "Detecting GPS..."
                          : googleMapsLink
                            ? "GPS Pin Attached ✓"
                            : "Use current GPS"}
                      </button>
                    </div>
                  </div>

                  <label className="cust-tag-chip">
                    <input
                      type="checkbox"
                      checked={saveAddressForFuture}
                      onChange={(e) => setSaveAddressForFuture(e.target.checked)}
                    />{" "}
                    Save address for future bookings
                  </label>
                </div>
              )}

              {step === 3 && (
                <div className="cust-form-grid">
                  <div>
                    <small>Pick visit day</small>
                    <div className="cust-slot-grid">
                      {days.map((d) => (
                        <button
                          type="button"
                          key={d.iso}
                          className={`cust-slot-btn ${selectedDate === d.iso ? "is-active" : ""}`}
                          onClick={() => {
                            setSelectedDate(d.iso);
                            const validSlot = TIME_SLOTS.find(
                              (s) => !isSlotDisabled(d.iso, s.value)
                            );
                            if (validSlot && isSlotDisabled(d.iso, selectedTime)) {
                              setSelectedTime(validSlot.value);
                            }
                          }}
                        >
                          <span>{d.label}</span>
                          <small className="cust-tnum">{d.sub}</small>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <small>Pick visit time window</small>
                    <div className="cust-slot-grid">
                      {TIME_SLOTS.map((slot) => {
                        const disabled = isSlotDisabled(selectedDate, slot.value);
                        return (
                          <button
                            type="button"
                            key={slot.value}
                            disabled={disabled}
                            className={`cust-slot-btn cust-tnum ${
                              selectedTime === slot.value && !disabled ? "is-active" : ""
                            }`}
                            onClick={() => setSelectedTime(slot.value)}
                          >
                            {slot.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="cust-form-grid">
                  <div className="cust-card">
                    <div className="cust-section-head">
                      <b>Review booking summary</b>
                    </div>
                    <p>
                      Service: <b>{activeService?.name}</b>{" "}
                      <button
                        type="button"
                        className="cust-link-btn"
                        onClick={() => setStep(1)}
                      >
                        Edit
                      </button>
                    </p>
                    <p>
                      Address: <b>{addressLine1}, {subcity}, {city} - {pincode}</b>{" "}
                      <button
                        type="button"
                        className="cust-link-btn"
                        onClick={() => setStep(2)}
                      >
                        Edit
                      </button>
                    </p>
                    <p>
                      Slot:{" "}
                      <b className="cust-tnum">
                        {selectedDate} · {selectedTime}
                      </b>{" "}
                      <button
                        type="button"
                        className="cust-link-btn"
                        onClick={() => setStep(3)}
                      >
                        Edit
                      </button>
                    </p>
                  </div>

                  <div className="cust-field">
                    <label>Select payment mode</label>
                    <div className="cust-chip-row">
                      {(
                        [
                          ["upi", "UPI Instant Pay"],
                          ["card", "Card"],
                          ["cash", "Cash on Visit"],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          type="button"
                          key={mode}
                          className={`cust-btn ${
                            paymentMethod === mode ? "cust-btn-primary" : "cust-btn-secondary"
                          }`}
                          onClick={() => setPaymentMethod(mode)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {paymentMethod === "upi" && (
                    <div className="cust-card">
                      <b>UPI Quick Pay</b>
                      <p>
                        UPI ID: <strong className="cust-tnum">{BUSINESS_CONFIG.upiId}</strong> · Amount:{" "}
                        <strong className="cust-tnum">
                          {formatINR(activeService?.price || 0)}
                        </strong>
                      </p>
                      <div className="cust-field">
                        <label htmlFor="bw-upi-ref">UPI transaction ID / UTR (optional)</label>
                        <input
                          id="bw-upi-ref"
                          type="text"
                          className="cust-input cust-tnum"
                          maxLength={30}
                          placeholder={COPY.placeholders.upiReference}
                          value={paymentReference}
                          onChange={(e) =>
                            setPaymentReference(e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 30))
                          }
                        />
                        <small>{COPY.helpers.upiReference}</small>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {!confirmedBooking && (
          <div className="cust-wizard-foot">
            {step > 1 ? (
              <button
                type="button"
                className="cust-btn cust-btn-secondary"
                disabled={submitting}
                onClick={() => setStep((s) => Math.max(1, s - 1))}
              >
                <Icon name="back" size={16} /> Back
              </button>
            ) : (
              <button type="button" className="cust-btn cust-btn-ghost" onClick={onClose}>
                Cancel
              </button>
            )}

            {step < 4 ? (
              <button type="button" className="cust-btn cust-btn-primary" onClick={goNext}>
                Continue <Icon name="arrow" size={16} />
              </button>
            ) : (
              <button
                type="button"
                className="cust-btn cust-btn-primary"
                disabled={submitting}
                onClick={() => void handleConfirmBooking()}
              >
                {submitting ? (
                  <>
                    <GearLoader size="sm" inline tone="dark" /> Confirming...
                  </>
                ) : (
                  `Confirm Booking (${formatINR(activeService?.price || 0)})`
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
