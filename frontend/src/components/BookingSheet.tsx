import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createBooking, resolveMediaUrl, seedServices } from "../services/api";
import type { AuthUser, BookingItem, ServiceItem } from "../types";
import {
  getCategoryPreset,
  SERVICE_AREA_SUBCITIES,
  TIME_SLOTS,
} from "../utils/catalog";
import { extract10Digits, getSavedAddresses } from "../utils/session";
import { Icon, LazyImage } from "./Icons";
import { NativeDialog } from "./NativeDialog";
import { BUSINESS_CONFIG } from "../config/business";
import { COPY } from "../copy";
import { UPI_REF_REGEX } from "../utils/passwordPolicy";

interface BookingSheetProps {
  open: boolean;
  services: ServiceItem[];
  initialCategoryOrServiceId?: string;
  user?: AuthUser | null;
  onClose: () => void;
  onBooked: (booking: BookingItem) => void;
  onServicesUpdated?: () => Promise<void> | void;
  onNotify?: (msg: string, isError?: boolean) => void;
}

function getUpcomingDates(count = 4) {
  const list: { day: string; num: string; iso: string }[] = [];
  const base = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const iso = d.toISOString().slice(0, 10);
    const day =
      i === 0
        ? "Today"
        : i === 1
        ? "Tomorrow"
        : d.toLocaleDateString("en-US", { weekday: "short" });
    const num = String(d.getDate());
    list.push({ day, num, iso });
  }
  return list;
}

export default function BookingSheet({
  open,
  services,
  initialCategoryOrServiceId,
  user,
  onClose,
  onBooked,
  onServicesUpdated,
  onNotify,
}: BookingSheetProps) {
  const titleId = useId();
  const dates = useMemo(() => getUpcomingDates(4), []);
  const [step, setStep] = useState(1);
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  const [fullName, setFullName] = useState(user?.name || "");
  const [phoneDigits, setPhoneDigits] = useState(
    extract10Digits(user?.phone || "")
  );
  const [addressLine1, setAddressLine1] = useState("");
  const [addressLine2, setAddressLine2] = useState("");
  const [landmark, setLandmark] = useState("");
  const [subcity, setSubcity] = useState(BUSINESS_CONFIG.subcities[0] || BUSINESS_CONFIG.city);
  const [city, setCity] = useState(BUSINESS_CONFIG.city);
  const [stateName, setStateName] = useState(BUSINESS_CONFIG.state);
  const [pincode, setPincode] = useState(BUSINESS_CONFIG.defaultPincode);
  const [googleMapsLink, setGoogleMapsLink] = useState("");
  const [geoStatus, setGeoStatus] = useState("");

  const [selectedDate, setSelectedDate] = useState(dates[1].iso);
  const [selectedTime, setSelectedTime] = useState("10:00");
  const [paymentMethod, setPaymentMethod] = useState<"upi" | "card" | "cash">("upi");
  const [paymentReference, setPaymentReference] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [error, setError] = useState("");
  const [createdBooking, setCreatedBooking] = useState<BookingItem | null>(null);
  const idempotencyKeyRef = useRef<string>("");

  const createAttemptKey = () =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `bk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setError("");
    setCreatedBooking(null);
    idempotencyKeyRef.current = createAttemptKey();

    const saved = getSavedAddresses();
    const defaultAddr = saved.find((a) => a.isDefault) || saved[0];
    if (defaultAddr) {
      setFullName(defaultAddr.fullName || user?.name || "");
      setPhoneDigits(extract10Digits(defaultAddr.phone || user?.phone || ""));
      setAddressLine1(defaultAddr.addressLine1 || "");
      setAddressLine2(defaultAddr.addressLine2 || "");
      setLandmark(defaultAddr.landmark || "");
      setCity(defaultAddr.city || "Godda");
      setStateName(defaultAddr.state || "Jharkhand");
      setPincode(defaultAddr.pincode || "814133");
    } else {
      setFullName((prev) => prev || user?.name || "");
      setPhoneDigits((prev) => prev || extract10Digits(user?.phone || ""));
    }

    if (initialCategoryOrServiceId) {
      const exactService = services.find(
        (s) => s._id === initialCategoryOrServiceId
      );
      if (exactService) {
        setSelectedServiceId(exactService._id);
        setCategoryFilter(exactService.category.toLowerCase());
      } else {
        const targetCat = initialCategoryOrServiceId.toLowerCase();
        setCategoryFilter(targetCat);
        const firstInCat = services.find(
          (s) => s.category.toLowerCase() === targetCat
        );
        setSelectedServiceId(firstInCat?._id || "");
      }
    } else {
      setCategoryFilter("all");
      setSelectedServiceId(services[0]?._id || "");
    }
  }, [open, initialCategoryOrServiceId, services, user]);

  const filteredServices = useMemo(() => {
    if (categoryFilter === "all") return services;
    return services.filter(
      (s) => s.category.toLowerCase() === categoryFilter
    );
  }, [services, categoryFilter]);

  const selectedService = useMemo(
    () =>
      services.find((s) => s._id === selectedServiceId) ||
      filteredServices[0] ||
      services[0],
    [services, filteredServices, selectedServiceId]
  );

  const uniqueCategories = useMemo(
    () => ["all", ...Array.from(new Set(services.map((s) => s.category.toLowerCase())))],
    [services]
  );

  const availableSlots = useMemo(() => {
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    return TIME_SLOTS.map((slot) => {
      const dt = new Date(`${selectedDate}T${slot.value}`);
      const isPast =
        selectedDate === todayIso && dt.getTime() <= now.getTime() + 5 * 60 * 1000;
      return { ...slot, disabled: isPast };
    });
  }, [selectedDate]);

  useEffect(() => {
    const firstValid = availableSlots.find((s) => !s.disabled);
    const current = availableSlots.find((s) => s.value === selectedTime);
    if ((!current || current.disabled) && firstValid) {
      setSelectedTime(firstValid.value);
    }
  }, [availableSlots, selectedTime]);

  const fullAddress = useMemo(
    () =>
      [addressLine1, addressLine2, landmark, subcity, city, stateName, pincode]
        .map((v) => v.trim())
        .filter(Boolean)
        .join(", "),
    [addressLine1, addressLine2, landmark, subcity, city, stateName, pincode]
  );

  const upiUri = useMemo(() => {
    const amount = Number(selectedService?.price || 0);
    const note = `${selectedService?.name || "ServiGo Service"} Booking`;
    return `upi://pay?pa=${encodeURIComponent(BUSINESS_CONFIG.upiId)}&pn=${encodeURIComponent(
      BUSINESS_CONFIG.brandName
    )}&am=${amount}&cu=INR&tn=${encodeURIComponent(note)}`;
  }, [selectedService]);

  const upiQrUrl = useMemo(
    () =>
      `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
        upiUri
      )}`,
    [upiUri]
  );

  const fetchGps = () => {
    setGeoStatus("");
    if (!navigator.geolocation) {
      setGeoStatus("Location is not supported by this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const link = `https://www.google.com/maps?q=${pos.coords.latitude},${pos.coords.longitude}`;
        setGoogleMapsLink(link);
        setGeoStatus("GPS pin attached to booking.");
      },
      () => setGeoStatus("Unable to read GPS location. Enter address manually.")
    );
  };

  const handleSeedDemo = async () => {
    try {
      setSeeding(true);
      setError("");
      await seedServices();
      await onServicesUpdated?.();
      onNotify?.("Popular services are now available!");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load popular services right now.");
    } finally {
      setSeeding(false);
    }
  };

  const handleNext = async () => {
    setError("");
    if (step === 1) {
      if (!selectedService) {
        setError("Please select a service to continue.");
        return;
      }
      setStep(2);
      return;
    }

    if (step === 2) {
      if (!fullName.trim() || !addressLine1.trim() || !city.trim() || !stateName.trim()) {
        setError("Please enter your full name and street address.");
        return;
      }
      if (!/^\d{10}$/.test(phoneDigits)) {
        setError("Please enter a valid 10-digit mobile number.");
        return;
      }
      setStep(3);
      return;
    }

    if (step === 3) {
      if (!selectedService || !selectedDate || !selectedTime) {
        setError("Please select a valid date and time slot.");
        return;
      }
      const chosen = new Date(`${selectedDate}T${selectedTime}`);
      if (Number.isNaN(chosen.getTime()) || chosen < new Date()) {
        setError("Please choose an upcoming date and time slot.");
        return;
      }

      const cleanRef = paymentReference.trim().toUpperCase();
      if (paymentMethod === "upi" && cleanRef && !UPI_REF_REGEX.test(cleanRef)) {
        setError("UPI reference / UTR must be 8-30 letters and digits.");
        return;
      }

      try {
        setSubmitting(true);
        const mapsUrl =
          googleMapsLink ||
          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            fullAddress
          )}`;
        const booking = await createBooking({
          serviceId: selectedService._id,
          location: fullAddress,
          address: {
            fullName: fullName.trim(),
            phone: `+91${phoneDigits}`,
            addressLine1: addressLine1.trim(),
            addressLine2: addressLine2.trim(),
            landmark: landmark.trim(),
            city: city.trim(),
            state: stateName.trim(),
            pincode: pincode.trim(),
            googleMapsLink: mapsUrl,
          },
          date: selectedDate,
          time: selectedTime,
          paymentMethod,
          paymentReference: paymentMethod === "upi" && cleanRef ? cleanRef : undefined,
          idempotencyKey: idempotencyKeyRef.current || createAttemptKey(),
        });
        idempotencyKeyRef.current = createAttemptKey();
        setCreatedBooking(booking);
        setStep(4);
        onBooked(booking);
        onNotify?.("Booking confirmed!");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Booking failed.");
      } finally {
        setSubmitting(false);
      }
    }
  };

  return (
    <NativeDialog open={open} onClose={onClose} labelledBy={titleId}>
      {step === 4 && createdBooking ? (
        <div className="sheet success-sheet">
          <div className="success-mark">
            <Icon name="check" size={34} />
          </div>
          <span className="kicker">BOOKING CONFIRMED</span>
          <h2 id={titleId}>Your expert is scheduled.</h2>
          <p>
            Booking <b>#{createdBooking._id.slice(-6).toUpperCase()}</b> is confirmed
            for {createdBooking.date} at {createdBooking.time}. We will notify you as
            soon as a technician is assigned.
          </p>
          <div className="confirmation-card">
            <div className="appliance-icon">
              <Icon name="tools" />
            </div>
            <div>
              <b>{createdBooking.serviceName}</b>
              <small>
                {createdBooking.date} · {createdBooking.time} ·{" "}
                {createdBooking.paymentMethod.toUpperCase()}
              </small>
            </div>
            <b>₹{createdBooking.price}</b>
          </div>
          <button type="button" className="primary-wide" onClick={onClose}>
            Track booking
          </button>
        </div>
      ) : (
        <div className="sheet">
          <div className="sheet-handle" />
          <div className="sheet-header">
            <button
              type="button"
              onClick={step === 1 ? onClose : () => setStep(step - 1)}
              aria-label={step === 1 ? "Close booking" : "Previous step"}
            >
              <Icon name={step === 1 ? "close" : "back"} />
            </button>
            <div>
              <span>STEP {step} OF 3</span>
              <h2 id={titleId}>
                {step === 1
                  ? "Choose your service"
                  : step === 2
                  ? "Service address"
                  : "Pick date, time & payment"}
              </h2>
            </div>
          </div>

          <div className="step-track">
            <span className="active" />
            <span className={step > 1 ? "active" : ""} />
            <span className={step > 2 ? "active" : ""} />
          </div>

          {step === 1 && (
            <div className="sheet-body">
              {services.length === 0 ? (
                <div className="empty-mini">
                  <p>No services are available in your area yet.</p>
                  <button
                    type="button"
                    className="primary-pill-btn"
                    onClick={handleSeedDemo}
                    disabled={seeding}
                  >
                    {seeding ? "Loading services..." : "Show popular services"}
                  </button>
                </div>
              ) : (
                <>
                  <div className="filter-chips">
                    {uniqueCategories.map((cat) => (
                      <button
                        type="button"
                        key={cat}
                        className={categoryFilter === cat ? "active" : ""}
                        onClick={() => {
                          setCategoryFilter(cat);
                          const first =
                            cat === "all"
                              ? services[0]
                              : services.find((s) => s.category.toLowerCase() === cat);
                          if (first) setSelectedServiceId(first._id);
                        }}
                      >
                        {cat === "all" ? "All Services" : getCategoryPreset(cat).name}
                      </button>
                    ))}
                  </div>
                  <div className="select-grid">
                    {filteredServices.map((srv) => {
                      const preset = getCategoryPreset(srv.category);
                      const imgSrc = resolveMediaUrl(srv.image) || preset.image;
                      return (
                        <button
                          type="button"
                          key={srv._id}
                          className={
                            selectedService?._id === srv._id ? "selected" : ""
                          }
                          onClick={() => setSelectedServiceId(srv._id)}
                        >
                          <LazyImage src={imgSrc} alt={srv.name} />
                          <b>{srv.name}</b>
                          <small style={{ padding: "0 4px", color: "var(--brand)", fontWeight: 700 }}>
                            ₹{srv.price} · {srv.etaMinutes || 60} min
                          </small>
                          <span>
                            <Icon name="check" size={13} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="sheet-body">
              <div className="inline-form-card" style={{ border: 0, padding: 0 }}>
                <div className="inline-form-grid">
                  <label htmlFor="bk-fullname">
                    Full name *
                    <input
                      id="bk-fullname"
                      name="name"
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your full name"
                      required
                    />
                  </label>
                  <label htmlFor="bk-phone">
                    Mobile number *
                    <div className="phone-prefix-wrap">
                      <span>+91</span>
                      <input
                        id="bk-phone"
                        name="phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        value={phoneDigits}
                        onChange={(e) =>
                          setPhoneDigits(
                            e.target.value.replace(/\D/g, "").slice(0, 10)
                          )
                        }
                        placeholder="10 digits"
                        required
                      />
                    </div>
                  </label>
                </div>

                <label htmlFor="bk-line1">
                  House / Street / Colony *
                  <input
                    id="bk-line1"
                    name="address-line1"
                    autoComplete="address-line1"
                    value={addressLine1}
                    onChange={(e) => setAddressLine1(e.target.value)}
                    placeholder="Flat 204, Shanti Residency, Main Road"
                    required
                  />
                </label>

                <div className="inline-form-grid">
                  <label htmlFor="bk-subcity">
                    Area / Sub-city
                    <select
                      id="bk-subcity"
                      value={subcity}
                      onChange={(e) => setSubcity(e.target.value)}
                    >
                      {SERVICE_AREA_SUBCITIES.map((area) => (
                        <option key={area} value={area}>
                          {area}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label htmlFor="bk-pincode">
                    Pincode
                    <input
                      id="bk-pincode"
                      name="postal-code"
                      inputMode="numeric"
                      autoComplete="postal-code"
                      maxLength={6}
                      value={pincode}
                      onChange={(e) =>
                        setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                      placeholder="814133"
                    />
                  </label>
                </div>

                <div className="inline-form-grid">
                  <label htmlFor="bk-landmark">
                    Landmark (optional)
                    <input
                      id="bk-landmark"
                      value={landmark}
                      onChange={(e) => setLandmark(e.target.value)}
                      placeholder="Near Station Chowk"
                    />
                  </label>
                  <label htmlFor="bk-city">
                    City
                    <input
                      id="bk-city"
                      name="city"
                      autoComplete="address-level2"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    />
                  </label>
                </div>

                <div className="action-row-inline">
                  <button
                    type="button"
                    className="secondary-pill-btn"
                    onClick={fetchGps}
                  >
                    <Icon name="location" size={14} /> Attach current GPS pin
                  </button>
                  {geoStatus && <small style={{ color: "var(--brand)" }}>{geoStatus}</small>}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="sheet-body">
              <div className="date-row">
                {dates.map((d) => (
                  <button
                    type="button"
                    key={d.iso}
                    className={selectedDate === d.iso ? "selected" : ""}
                    onClick={() => setSelectedDate(d.iso)}
                  >
                    <span>{d.day}</span>
                    <b>{d.num}</b>
                  </button>
                ))}
              </div>

              <label className="field-label">
                Available time slots
                <small>24h scheduled window</small>
              </label>
              <div className="slot-grid">
                {availableSlots.map((slot) => (
                  <button
                    type="button"
                    key={slot.value}
                    disabled={slot.disabled}
                    style={slot.disabled ? { opacity: 0.4, cursor: "not-allowed" } : undefined}
                    className={selectedTime === slot.value ? "selected" : ""}
                    onClick={() => setSelectedTime(slot.value)}
                  >
                    {slot.label}
                  </button>
                ))}
              </div>

              <label className="field-label" style={{ marginTop: "18px" }}>
                Payment method
              </label>
              <div className="segmented" style={{ marginBottom: "8px" }}>
                {(["upi", "card", "cash"] as const).map((method) => (
                  <button
                    type="button"
                    key={method}
                    className={paymentMethod === method ? "active" : ""}
                    onClick={() => setPaymentMethod(method)}
                  >
                    {method === "upi"
                      ? "UPI QR"
                      : method === "card"
                      ? "Card"
                      : "Pay Cash"}
                  </button>
                ))}
              </div>

              {paymentMethod === "upi" && (
                <div className="upi-qr-box">
                  <img src={upiQrUrl} alt="UPI QR Code for payment" loading="eager" />
                  <b>Pay ₹{selectedService?.price || 0} via UPI</b>
                  <small>UPI ID: {BUSINESS_CONFIG.upiId}</small>
                  <div style={{ marginTop: 8, display: "flex", justifyContent: "center", gap: 8 }}>
                    <button
                      type="button"
                      className={`secondary-pill-btn ${copiedUpi ? "copied" : ""}`}
                      onClick={() => {
                        navigator.clipboard?.writeText(BUSINESS_CONFIG.upiId);
                        setCopiedUpi(true);
                        onNotify?.(`UPI ID copied: ${BUSINESS_CONFIG.upiId}`);
                        window.setTimeout(() => setCopiedUpi(false), 2500);
                      }}
                    >
                      {copiedUpi ? "UPI ID copied ✓" : "Copy UPI ID"}
                    </button>
                  </div>
                  <label htmlFor="bs-upi-ref" style={{ marginTop: 12, textAlign: "left", display: "block" }}>
                    <span className="field-label">UPI Transaction ID / UTR (optional)</span>
                    <input
                      id="bs-upi-ref"
                      type="text"
                      maxLength={30}
                      placeholder={COPY.placeholders.upiReference}
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                    />
                    <small>{COPY.helpers.upiAfterBooking}</small>
                  </label>
                </div>
              )}

              <div className="price-box">
                <div>
                  <span>{selectedService?.name}</span>
                  <small>
                    {paymentMethod === "cash"
                      ? "Pay cash on visit after service completion"
                      : "Payment is confirmed by our team after verification"}
                  </small>
                </div>
                <b>₹{selectedService?.price || 0}</b>
              </div>
            </div>
          )}

          {error && (
            <div style={{ padding: "0 20px 10px" }}>
              <div className="auth-error-premium" role="alert">
                {error}
              </div>
            </div>
          )}

          <div className="sheet-footer">
            <div>
              <small>
                {step === 3 ? "TOTAL ESTIMATE" : "SELECTED SERVICE"}
              </small>
              <b>₹{selectedService?.price || 0}</b>
            </div>
            <button
              type="button"
              onClick={handleNext}
              disabled={submitting || !selectedService}
            >
              {submitting
                ? "Confirming..."
                : step === 3
                ? "Confirm booking"
                : "Continue"}{" "}
              <Icon name="arrow" size={17} />
            </button>
          </div>
        </div>
      )}
    </NativeDialog>
  );
}
