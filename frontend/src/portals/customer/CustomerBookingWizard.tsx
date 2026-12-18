import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { PhoneInput } from "../../components/PhoneInput";
import { ThemedSelect } from "../../components/ThemedSelect";
import { BUSINESS_CONFIG, isServiceableLocation } from "../../config/business";
import {
  abandonRazorpayPayment,
  createBooking,
  createBookingOnlinePayment,
  failLedgerPayment,
  fetchPaymentsConfig,
  verifyLedgerPayment,
} from "../../shared/services/api";
import { openRazorpayCheckoutSheet } from "../../shared/services/razorpayCheckout";
import { formatINR } from "../../shared/utils/media";
import type { AuthUser, BookingItem, SavedAddress, ServiceItem } from "../../types";
import {
  CATEGORY_PRESETS,
  getCategoryPreset,
} from "../../utils/catalog";
import { formatDisplayDate as formatSharedDisplayDate } from "../../utils/date";
import {
  extract10Digits,
  getSavedAddresses,
  saveAddressesList,
} from "../../utils/session";
import {
  buildGoogleMapsLink,
  LocationMapModal,
  type ReverseGeocodedAddress,
  reverseGeocodePin,
  sampleHighAccuracyLocation,
} from "./LocationMapModal";

const DRAFT_KEY_PREFIX = "servigo-booking-draft";
const WORK_START_MINUTES = 9 * 60; // 09:00 AM
const WORK_END_MINUTES = 20 * 60; // 08:00 PM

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
  latitude?: number | null;
  longitude?: number | null;
  selectedDate: string;
  selectedTime: string;
  paymentMethod: "upi" | "card" | "cash";
}

interface ScheduleValidationResult {
  valid: boolean;
  title?: string;
  message?: string;
}

function formatLocalIsoDate(d: Date): string {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${yr}-${mo}-${day}`;
}

function getMaxOneMonthDate(base = new Date()): string {
  const targetMonth = (base.getMonth() + 1) % 12;
  const max = new Date(base.getFullYear(), base.getMonth() + 1, base.getDate());
  if (max.getMonth() !== targetMonth) {
    max.setDate(0);
  }
  return formatLocalIsoDate(max);
}

function formatDisplayDate(iso: string): string {
  return formatSharedDisplayDate(iso);
}

function formatTime12h(hhmm: string): string {
  const parts = hhmm.split(":");
  if (parts.length !== 2) return hhmm;
  const hh = Number(parts[0]);
  const mm = Number(parts[1]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return hhmm;
  const period = hh >= 12 ? "PM" : "AM";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm).padStart(2, "0")} ${period}`;
}

function parseTimeMinutes(hhmm: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function validateScheduleCriteria(
  dateIso: string,
  timeHHmm: string,
  todayIso: string,
  maxMonthIso: string,
  nowMs: number
): ScheduleValidationResult {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso || "")) {
    return {
      valid: false,
      title: "Select a valid date",
      message: "Please pick a valid visit date from today up to 1 month ahead.",
    };
  }
  if (dateIso < todayIso) {
    return {
      valid: false,
      title: "Previous date not allowed",
      message:
        "You cannot book a past date. Please choose today (" +
        formatDisplayDate(todayIso) +
        ") or an upcoming date.",
    };
  }
  if (dateIso > maxMonthIso) {
    return {
      valid: false,
      title: "1 Month Maximum Limit",
      message:
        "Bookings are open for up to 1 month ahead (latest allowed: " +
        formatDisplayDate(maxMonthIso) +
        "). Please choose an earlier date.",
    };
  }

  const mins = parseTimeMinutes(timeHHmm);
  if (mins === null) {
    return {
      valid: false,
      title: "Select a valid visit time",
      message: "Please choose a visit time between 9:00 AM and 8:00 PM.",
    };
  }
  if (mins < WORK_START_MINUTES || mins > WORK_END_MINUTES) {
    return {
      valid: false,
      title: "Outside Working Hours (9 AM – 8 PM)",
      message:
        "Technicians operate strictly between 9:00 AM and 8:00 PM. Please select a visit time inside working hours.",
    };
  }

  const dt = new Date(`${dateIso}T${timeHHmm}:00`);
  if (!Number.isNaN(dt.getTime()) && dateIso === todayIso && dt.getTime() <= nowMs + 15 * 60_000) {
    return {
      valid: false,
      title: "Selected time has passed",
      message:
        "That slot has already passed or is too close for dispatch. Pick a later time (at least 15 mins ahead) within 9:00 AM – 8:00 PM.",
    };
  }

  return { valid: true };
}

function getCalendarCells(monthAnchor: Date): Array<{ iso: string; dayNum: number; inMonth: boolean }> {
  const year = monthAnchor.getFullYear();
  const month = monthAnchor.getMonth();
  const firstDay = new Date(year, month, 1);
  const startOffset = firstDay.getDay(); // 0=Sun
  const gridStart = new Date(year, month, 1 - startOffset);
  const cells: Array<{ iso: string; dayNum: number; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const cur = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    cells.push({
      iso: formatLocalIsoDate(cur),
      dayNum: cur.getDate(),
      inMonth: cur.getMonth() === month,
    });
  }
  return cells;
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
      sub: `${day}-${mo}-${yr}`,
      iso: `${yr}-${mo}-${day}`,
    });
  }
  return out;
}

function isSlotDisabled(dateIso: string, slotHHmm: string, nowMs: number): boolean {
  const dt = new Date(`${dateIso}T${slotHHmm}:00`);
  if (Number.isNaN(dt.getTime())) return false;
  return dt.getTime() <= nowMs + 15 * 60_000;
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
  const [todayIso] = useState(() => formatLocalIsoDate(new Date()));
  const [maxMonthIso] = useState(() => getMaxOneMonthDate(new Date()));
  const [nowMs, setNowMs] = useState(() => Date.now());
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
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [useCurrentGps, setUseCurrentGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<"idle" | "locating" | "locked" | "unavailable">("idle");
  const [gpsStatusText, setGpsStatusText] = useState("");
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [saveAddressForFuture, setSaveAddressForFuture] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);

  const [selectedDate, setSelectedDate] = useState(days[1]?.iso || days[0].iso);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const base = new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });
  const [selectedTime, setSelectedTime] = useState("10:00");
  const [schedulePopup, setSchedulePopup] = useState<{ title: string; message: string } | null>(
    null
  );
  const [paymentMethod, setPaymentMethod] = useState<"upi" | "card" | "cash">("cash");
  const [onlinePaymentAvailable, setOnlinePaymentAvailable] = useState(true);
  const [furthestStep, setFurthestStep] = useState(1);

  useEffect(() => {
    if (!open || !user) return;
    let active = true;
    void fetchPaymentsConfig()
      .then((cfg) => {
        if (!active) return;
        const available = Boolean(cfg?.configured ?? cfg?.enabled);
        setOnlinePaymentAvailable(available);
        if (!available) setPaymentMethod("cash");
      })
      .catch(() => {
        // leave online choice optimistic on transient network lag
      });
    return () => {
      active = false;
    };
  }, [open, user]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmedBooking, setConfirmedBooking] = useState<BookingItem | null>(null);
  const autoGeoTriedRef = useRef(false);
  const [attemptKey, setAttemptKey] = useState<string>(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `bk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  // Restore draft or preselect service when opened
  useEffect(() => {
    if (!open) return;
    setError("");
    setSchedulePopup(null);
    setConfirmedBooking(null);
    setNowMs(Date.now());
    autoGeoTriedRef.current = false;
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
    const restoredLat = typeof restored?.latitude === "number" ? restored.latitude : null;
    const restoredLng = typeof restored?.longitude === "number" ? restored.longitude : null;
    setLatitude(restoredLat);
    setLongitude(restoredLng);
    setGpsStatus(restoredLat !== null && restoredLng !== null ? "locked" : "idle");
    setGpsStatusText(
      restoredLat !== null && restoredLng !== null ? "Location captured ✓" : ""
    );
    setUseCurrentGps(restoredLat !== null && restoredLng !== null);
    setIssueNotes(restored?.issueNotes || "");
    if (restored?.selectedDate && restored.selectedDate >= todayIso && restored.selectedDate <= maxMonthIso) {
      setSelectedDate(restored.selectedDate);
      const dt = new Date(`${restored.selectedDate}T00:00:00`);
      if (!Number.isNaN(dt.getTime())) {
        setCalendarMonth(new Date(dt.getFullYear(), dt.getMonth(), 1));
      }
    }
    if (restored?.selectedTime) setSelectedTime(restored.selectedTime);
    setPaymentMethod("cash");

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
      setFurthestStep(1);
    } else {
      setServiceId(restored?.serviceId || services[0]?._id || "");
      const restoredStep =
        restored?.step && restored.step >= 1 && restored.step <= 4 ? restored.step : 1;
      setStep(restoredStep);
      setFurthestStep(restoredStep);
    }
  }, [open, initialCategoryOrServiceId, services, user, draftKey, days, todayIso, maxMonthIso]);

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
        latitude,
        longitude,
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
    latitude,
    longitude,
    selectedDate,
    selectedTime,
    paymentMethod,
  ]);

  const applyReverseAddressToForm = useCallback(
    (rev: ReverseGeocodedAddress, forceOverwrite: boolean) => {
      if (rev.addressLine1) {
        setAddressLine1((prev) => (forceOverwrite || !prev.trim() ? rev.addressLine1 || "" : prev));
      }
      if (rev.landmark) {
        setLandmark((prev) => (forceOverwrite || !prev.trim() ? rev.landmark || "" : prev));
      }
      if (rev.city) {
        setCity((prev) => (forceOverwrite || !prev.trim() || prev === "Godda" ? rev.city || prev : prev));
      }
      if (rev.state) {
        setStateName((prev) =>
          forceOverwrite || !prev.trim() || prev === "Jharkhand" ? rev.state || prev : prev
        );
      }
      if (rev.pincode && /^\d{6}$/.test(rev.pincode)) {
        setPincode((prev) =>
          forceOverwrite || !prev.trim() || prev === "814133" ? rev.pincode || prev : prev
        );
      }
      const haystack = `${rev.addressLine2 || ""} ${rev.displayName || ""}`.toLowerCase();
      const matchedSubcity = BUSINESS_CONFIG.subcities.find((area) =>
        haystack.includes(area.toLowerCase())
      );
      if (matchedSubcity) {
        setSubcity(matchedSubcity);
      }
    },
    []
  );

  const detectGpsLocation = useCallback(
    async (silentIfDenied: boolean) => {
      setGeoBusy(true);
      setGpsStatus("locating");
      setGpsStatusText("Detecting location...");
      try {
        const fix = await sampleHighAccuracyLocation({
          timeoutMs: silentIfDenied ? 4000 : 7000,
          targetAccuracyMeters: 25,
        });
        setLatitude(fix.latitude);
        setLongitude(fix.longitude);
        setGpsAccuracy(fix.accuracyMeters);
        setGoogleMapsLink(buildGoogleMapsLink(fix.latitude, fix.longitude));
        setGpsStatus("locked");
        setGpsStatusText("Location captured ✓");

        const rev = await reverseGeocodePin(fix.latitude, fix.longitude);
        if (rev) {
          applyReverseAddressToForm(rev, !silentIfDenied);
        }
        const areaCheck = isServiceableLocation({
          latitude: fix.latitude,
          longitude: fix.longitude,
          city: rev?.city,
          pincode: rev?.pincode,
        });
        if (!areaCheck.ok) {
          setError(areaCheck.reason || "Sorry, we are not available here.");
          if (!silentIfDenied) {
            onNotify?.(areaCheck.reason || "Sorry, we are not available here.", true);
          }
        } else if (!silentIfDenied) {
          onNotify?.(rev?.addressLine1 ? "Location and address updated." : "Current location attached.");
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Location unavailable. Use Open Map to set your pin.";
        setGpsStatus("unavailable");
        setGpsStatusText("Tap Open Map to set pin");
        if (!silentIfDenied) {
          onNotify?.(msg, true);
        }
      } finally {
        setGeoBusy(false);
      }
    },
    [applyReverseAddressToForm, onNotify]
  );

  // Auto-detect GPS when entering Step 2 with Use Current GPS enabled by default
  useEffect(() => {
    if (!open || step !== 2 || !useCurrentGps || confirmedBooking) return;
    if (latitude !== null && longitude !== null) return;
    if (autoGeoTriedRef.current) return;
    autoGeoTriedRef.current = true;
    void detectGpsLocation(true);
  }, [open, step, useCurrentGps, confirmedBooking, latitude, longitude, detectGpsLocation]);

  const filteredServices = useMemo(() => {
    if (catFilter === "all") return services;
    return services.filter((s) => s.category.toLowerCase() === catFilter);
  }, [services, catFilter]);

  const activeService = useMemo(
    () => services.find((s) => s._id === serviceId) || filteredServices[0] || services[0] || null,
    [services, filteredServices, serviceId]
  );

  const scheduleValidation = useMemo(
    () => validateScheduleCriteria(selectedDate, selectedTime, todayIso, maxMonthIso, nowMs),
    [selectedDate, selectedTime, todayIso, maxMonthIso, nowMs]
  );

  const serviceabilityCheck = useMemo(
    () =>
      isServiceableLocation({
        city,
        pincode,
        latitude,
        longitude,
      }),
    [city, pincode, latitude, longitude]
  );

  const calendarCells = useMemo(() => getCalendarCells(calendarMonth), [calendarMonth]);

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

  const triggerScheduleRejection = (res: ScheduleValidationResult) => {
    const title = res.title || "Schedule criteria not met";
    const msg = res.message || "Please choose a valid date (up to 1 month ahead) and time (9:00 AM – 8:00 PM).";
    setError(msg);
    setSchedulePopup({ title, message: msg });
    onNotify?.(msg, true);
  };

  const handleDateSelect = (nextIso: string) => {
    setError("");
    const currentMs = new Date().getTime();
    setNowMs(currentMs);
    setSelectedDate(nextIso);
    const dt = new Date(`${nextIso}T00:00:00`);
    if (!Number.isNaN(dt.getTime())) {
      setCalendarMonth(new Date(dt.getFullYear(), dt.getMonth(), 1));
    }
    let nextTime = selectedTime;
    if (
      nextIso >= todayIso &&
      nextIso <= maxMonthIso &&
      isSlotDisabled(nextIso, selectedTime, currentMs)
    ) {
      for (let h = 9; h <= 20; h++) {
        const candidate = `${String(h).padStart(2, "0")}:00`;
        if (!isSlotDisabled(nextIso, candidate, currentMs)) {
          nextTime = candidate;
          setSelectedTime(candidate);
          break;
        }
      }
    }
    const check = validateScheduleCriteria(nextIso, nextTime, todayIso, maxMonthIso, currentMs);
    if (!check.valid) {
      triggerScheduleRejection(check);
    }
  };

  const handleTimeSelect = (nextTime: string) => {
    setError("");
    const currentMs = new Date().getTime();
    setNowMs(currentMs);
    setSelectedTime(nextTime);
    const check = validateScheduleCriteria(selectedDate, nextTime, todayIso, maxMonthIso, currentMs);
    if (!check.valid) {
      triggerScheduleRejection(check);
    }
  };

  const validateStepAndShowError = (stepNum: number): boolean => {
    if (stepNum === 1 && !activeService) {
      setError("Please pick a service to continue.");
      return false;
    }
    if (stepNum === 2) {
      if (fullName.trim().length < 2) {
        setError("Please enter contact full name.");
        return false;
      }
      if (!/^\d{10}$/.test(phoneDigits)) {
        setError("Please enter a valid 10-digit mobile number.");
        return false;
      }
      if (addressLine1.trim().length < 4) {
        setError("Please enter house / flat / street address.");
        return false;
      }
      if (!city.trim()) {
        setError("Please enter your city.");
        return false;
      }
      if (!/^\d{6}$/.test(pincode.trim())) {
        setError("Please enter a valid 6-digit pincode.");
        return false;
      }
      const areaCheck = isServiceableLocation({
        city,
        pincode,
        latitude,
        longitude,
      });
      if (!areaCheck.ok) {
        setError(areaCheck.reason || "Sorry, we are not available here.");
        return false;
      }
    }
    if (stepNum === 3) {
      const check = validateScheduleCriteria(
        selectedDate,
        selectedTime,
        todayIso,
        maxMonthIso,
        new Date().getTime()
      );
      if (!check.valid) {
        triggerScheduleRejection(check);
        return false;
      }
    }
    return true;
  };

  const navigateToStep = (targetStep: number) => {
    if (targetStep === step || targetStep < 1 || targetStep > furthestStep) return;
    setError("");
    if (targetStep < step) {
      setStep(targetStep);
      return;
    }
    for (let s = 1; s < targetStep; s += 1) {
      if (!validateStepAndShowError(s)) {
        setStep(s);
        return;
      }
    }
    setStep(targetStep);
  };

  const goNext = () => {
    setError("");
    if (!validateStepAndShowError(step)) return;
    const next = Math.min(4, step + 1);
    setFurthestStep((prev) => Math.max(prev, next));
    setStep(next);
  };

  const handleConfirmBooking = async () => {
    if (!activeService || submitting) return;
    setError("");
    const areaCheck = isServiceableLocation({
      city,
      pincode,
      latitude,
      longitude,
    });
    if (!areaCheck.ok) {
      setError(areaCheck.reason || "Sorry, we are not available here.");
      setStep(2);
      return;
    }
    const scheduleCheck = validateScheduleCriteria(
      selectedDate,
      selectedTime,
      todayIso,
      maxMonthIso,
      new Date().getTime()
    );
    if (!scheduleCheck.valid) {
      triggerScheduleRejection(scheduleCheck);
      setStep(3);
      return;
    }
    let createdOnlineBookingId: string | null = null;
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

      const resolvedMapsLink =
        googleMapsLink ||
        (latitude !== null && longitude !== null
          ? buildGoogleMapsLink(latitude, longitude)
          : undefined);

      const locationParts = [
        addressLine1.trim(),
        city.toLowerCase().includes("godda") ? subcity : "",
        city.trim(),
      ].filter(Boolean);

      const created = await createBooking({
        serviceId: activeService._id,
        date: selectedDate,
        time: selectedTime,
        paymentMethod,
        idempotencyKey: attemptKey,
        location: locationParts.join(", "),
        address: {
          fullName: fullName.trim(),
          phone: formattedPhone,
          addressLine1: addressLine1.trim(),
          addressLine2: line2Combined || undefined,
          landmark: landmark.trim() || undefined,
          city: city.trim(),
          state: stateName.trim(),
          pincode: pincode.trim(),
          googleMapsLink: resolvedMapsLink,
          latitude: latitude ?? undefined,
          longitude: longitude ?? undefined,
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

      let completedBooking = created;
      let onlineVerifyingPending = false;
      if (paymentMethod !== "cash") {
        createdOnlineBookingId = created._id;
        const order = await createBookingOnlinePayment(created._id, {
          purpose: "prepaid",
          method: paymentMethod === "card" ? "online_other" : "online_upi",
        });
        const outcome = await openRazorpayCheckoutSheet({
          keyId: order.keyId,
          orderId: order.orderId,
          amountPaise: order.amountPaise,
          description: `${activeService.name} booking`,
          prefill: {
            name: fullName.trim(),
            email: user?.email || "",
            contact: formattedPhone,
          },
        });
        if ("cancelled" in outcome) {
          await failLedgerPayment(order.payment.id, outcome.reason).catch(() => {});
          throw new Error(outcome.reason || "Online checkout was cancelled.");
        }
        const verified = await verifyLedgerPayment(order.payment.id, outcome);
        if (verified.booking) {
          completedBooking = verified.booking;
        }
        onlineVerifyingPending = verified.state === "verifying" || verified.state === "on_hold";
      }

      try {
        localStorage.removeItem(draftKey);
      } catch {
        // ignore
      }
      setConfirmedBooking(completedBooking);
      onBooked(completedBooking);
      onNotify?.(
        paymentMethod === "cash"
          ? "Booking confirmed. Pay cash on visit."
          : onlineVerifyingPending
            ? "Booking confirmed — confirming online payment with Razorpay."
            : "Payment verified and booking confirmed!"
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not place booking. Please try again.";
      if (createdOnlineBookingId) {
        await abandonRazorpayPayment(createdOnlineBookingId, msg).catch(() => {});
        setAttemptKey(
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `bk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
        );
        setError(
          "Payment was not completed, so your order was cancelled. Retry UPI or switch to Cash on Visit."
        );
      } else {
        setError(msg);
      }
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
          <div className="cust-wizard-head-main">
            <h2 id={titleId}>
              {confirmedBooking ? "Booking Confirmed!" : "Schedule Doorstep Visit"}
            </h2>
            {!confirmedBooking && activeService && (
              <div
                className="cust-head-service-pill"
                title={`${activeService.name} — ${formatINR(activeService.price)}`}
              >
                <span className="cust-head-srv-cat">
                  {getCategoryPreset(activeService.category).name}
                </span>
                <span className="cust-head-srv-sep" aria-hidden="true">
                  ·
                </span>
                <span className="cust-head-srv-name">{activeService.name}</span>
                <strong className="cust-head-srv-price cust-tnum">
                  {formatINR(activeService.price)}
                </strong>
              </div>
            )}
          </div>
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
              const locked = num > furthestStep;
              return (
                <button
                  type="button"
                  key={lbl}
                  disabled={locked}
                  aria-current={step === num ? "step" : undefined}
                  className={`cust-step-pill ${
                    step === num ? "is-active" : num <= furthestStep ? "is-done" : ""
                  }`}
                  onClick={() => navigateToStep(num)}
                >
                  {lbl}
                </button>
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
                  {formatDisplayDate(confirmedBooking.date)} · {confirmedBooking.time}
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
              {step === 1 && (
                <div className="cust-step-card">
                  <div className="cust-form-grid cust-form-grid-2">
                    <div className="cust-field">
                      <label htmlFor="bw-cat">Appliance category</label>
                      <ThemedSelect
                        id="bw-cat"
                        label="Appliance category"
                        value={catFilter}
                        options={[
                          { value: "all", label: "All appliances" },
                          ...CATEGORY_PRESETS.map((c) => ({
                            value: c.id,
                            label: c.name,
                          })),
                        ]}
                        onChange={(nextCat) => {
                          setCatFilter(nextCat);
                          const match = services.find(
                            (s) => nextCat === "all" || s.category.toLowerCase() === nextCat
                          );
                          if (match) setServiceId(match._id);
                        }}
                      />
                    </div>

                    <div className="cust-field">
                      <label htmlFor="bw-srv">Select service</label>
                      <ThemedSelect
                        id="bw-srv"
                        label="Select service"
                        value={activeService?._id || ""}
                        options={filteredServices.map((s) => ({
                          value: s._id,
                          label: s.name,
                          meta: formatINR(s.price),
                        }))}
                        onChange={(val) => setServiceId(val)}
                      />
                    </div>
                  </div>

                  {activeService && (
                    <div className="cust-srv-preview">
                      <div>
                        <b>{activeService.name}</b>
                        <small>
                          {getCategoryPreset(activeService.category).name}
                          {activeService.etaMinutes
                            ? ` · ~${activeService.etaMinutes} min visit`
                            : ""}
                        </small>
                      </div>
                      <strong className="cust-srv-preview-price cust-tnum">
                        {formatINR(activeService.price)}
                      </strong>
                    </div>
                  )}

                  <div className="cust-field">
                    <div className="cust-field-label-row">
                      <label htmlFor="bw-notes">Issue description (optional)</label>
                      <small className="cust-tnum">{issueNotes.length}/140</small>
                    </div>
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
                    <div className="cust-saved-bar">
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

                  <div className="cust-step-card">
                    <div className="cust-form-grid cust-form-grid-2">
                      <div className="cust-field">
                        <label htmlFor="bw-name">Full name</label>
                        <input
                          id="bw-name"
                          type="text"
                          className="cust-input"
                          autoComplete="name"
                          placeholder="Customer name"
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
                  </div>

                  <div className="cust-step-card">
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
                        <ThemedSelect
                          id="bw-subcity"
                          label="Service area"
                          value={subcity}
                          options={BUSINESS_CONFIG.subcities.map((area) => ({
                            value: area,
                            label: area,
                          }))}
                          onChange={(val) => setSubcity(val)}
                        />
                      </div>
                      <div className="cust-field">
                        <label htmlFor="bw-city">City</label>
                        <input
                          id="bw-city"
                          type="text"
                          className="cust-input"
                          placeholder="Godda"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="cust-form-grid cust-form-grid-2">
                      <div className="cust-field">
                        <label htmlFor="bw-pin">Pincode</label>
                        <input
                          id="bw-pin"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          className="cust-input cust-tnum"
                          placeholder="814133"
                          value={pincode}
                          onChange={(e) =>
                            setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))
                          }
                        />
                      </div>
                      <div className="cust-field">
                        <label htmlFor="bw-landmark">Landmark (optional)</label>
                        <input
                          id="bw-landmark"
                          type="text"
                          className="cust-input"
                          placeholder="Near school, temple, main chowk..."
                          value={landmark}
                          onChange={(e) => setLandmark(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="cust-gps-panel">
                    <div className="cust-gps-left">
                      <label className="cust-gps-check-inline" htmlFor="bw-use-gps">
                        <input
                          id="bw-use-gps"
                          type="checkbox"
                          checked={useCurrentGps}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setUseCurrentGps(checked);
                            if (checked) {
                              void detectGpsLocation(false);
                            } else {
                              setLatitude(null);
                              setLongitude(null);
                              setGpsAccuracy(null);
                              setGoogleMapsLink("");
                              setGpsStatus("idle");
                              setGpsStatusText("");
                            }
                          }}
                        />
                        <span>Use current GPS location (optional)</span>
                      </label>
                      {(geoBusy || gpsStatusText) && (
                        <span
                          className={`cust-gps-status ${
                            gpsStatus === "locked"
                              ? "is-locked"
                              : gpsStatus === "unavailable"
                                ? "is-warn"
                                : ""
                          }`}
                        >
                          {geoBusy ? (
                            <>
                              <GearLoader size="sm" inline /> Detecting...
                            </>
                          ) : (
                            gpsStatusText
                          )}
                        </span>
                      )}
                    </div>

                    <div className="cust-gps-actions">
                      <button
                        type="button"
                        className="cust-btn cust-btn-secondary cust-gps-action-btn"
                        disabled={geoBusy}
                        onClick={() => void detectGpsLocation(false)}
                      >
                        Refresh GPS
                      </button>
                      <button
                        type="button"
                        className="cust-btn cust-btn-soft cust-gps-action-btn"
                        onClick={() => setMapModalOpen(true)}
                      >
                        <Icon name="location" size={16} />
                        {latitude !== null && longitude !== null
                          ? "Adjust Map Pin"
                          : "Open Map & Pin"}
                      </button>
                    </div>
                  </div>

                  {!serviceabilityCheck.ok && (
                    <div className="cust-err-banner" role="alert">
                      {serviceabilityCheck.reason}
                    </div>
                  )}

                  <label className="cust-save-addr-row" htmlFor="bw-save-addr">
                    <input
                      id="bw-save-addr"
                      type="checkbox"
                      checked={saveAddressForFuture}
                      onChange={(e) => setSaveAddressForFuture(e.target.checked)}
                    />
                    <span>Save address for future bookings</span>
                  </label>
                </div>
              )}

              {step === 3 && (
                <div className="cust-form-grid">
                  <div className="cust-slot-split">
                    <div className="cust-calendar-card">
                      <div className="cust-quick-days-row">
                        {days.slice(0, 4).map((d) => (
                          <button
                            type="button"
                            key={d.iso}
                            className={`cust-quick-day-pill ${
                              selectedDate === d.iso ? "is-active" : ""
                            }`}
                            onClick={() => handleDateSelect(d.iso)}
                          >
                            <span>{d.label}</span>
                            <small className="cust-tnum">{d.sub}</small>
                          </button>
                        ))}
                      </div>

                      <div className="cust-calendar-head">
                        <b>
                          <Icon name="calendar" size={16} />{" "}
                          {calendarMonth.toLocaleDateString("en-IN", {
                            month: "long",
                            year: "numeric",
                          })}
                        </b>
                        <div className="cust-cal-nav">
                          <button
                            type="button"
                            className="cust-icon-btn"
                            aria-label="Previous calendar month"
                            onClick={() =>
                              setCalendarMonth(
                                (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1)
                              )
                            }
                          >
                            <Icon name="back" size={15} />
                          </button>
                          <button
                            type="button"
                            className="cust-icon-btn"
                            aria-label="Next calendar month"
                            onClick={() =>
                              setCalendarMonth(
                                (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1)
                              )
                            }
                          >
                            <Icon name="arrow" size={15} />
                          </button>
                        </div>
                      </div>

                      <div className="cust-cal-weekdays" aria-hidden="true">
                        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((w) => (
                          <span key={w}>{w}</span>
                        ))}
                      </div>

                      <div className="cust-cal-days" role="grid" aria-label="Visit calendar">
                        {calendarCells.map((cell) => {
                          const isOut = cell.iso < todayIso || cell.iso > maxMonthIso;
                          const isSelected = cell.iso === selectedDate;
                          const isToday = cell.iso === todayIso;
                          return (
                            <button
                              type="button"
                              key={cell.iso}
                              aria-label={`Select ${formatDisplayDate(cell.iso)}`}
                              aria-pressed={isSelected}
                              className={`cust-cal-day cust-tnum ${
                                !cell.inMonth ? "is-dim" : ""
                              } ${isSelected ? "is-active" : ""} ${
                                isToday ? "is-today" : ""
                              } ${isOut ? "is-out-range" : ""}`}
                              onClick={() => handleDateSelect(cell.iso)}
                            >
                              {cell.dayNum}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="cust-time-card">
                      <div className="cust-time-card-head">
                        <b>
                          <Icon name="clock" size={16} /> Visit time
                        </b>
                        <span className="cust-hours-badge cust-tnum">9:00 AM – 8:00 PM</span>
                      </div>

                      <div className="cust-field">
                        <label htmlFor="bw-time-picker">Choose arrival time</label>
                        <input
                          id="bw-time-picker"
                          type="time"
                          className="cust-input cust-tnum"
                          value={selectedTime}
                          onChange={(e) => handleTimeSelect(e.target.value)}
                        />
                      </div>

                      <div className="cust-slot-preview-box">
                        <small>Selected appointment</small>
                        <strong className="cust-tnum">
                          {formatDisplayDate(selectedDate)} · {formatTime12h(selectedTime)}
                        </strong>
                        <span className="cust-slot-limit-note cust-tnum">
                          Bookable up to {formatDisplayDate(maxMonthIso)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {!scheduleValidation.valid && (
                    <div className="cust-err-banner" role="alert">
                      <strong>{scheduleValidation.title}:</strong> {scheduleValidation.message}
                    </div>
                  )}
                </div>
              )}

              {step === 4 && (
                <div className="cust-form-grid">
                  <div className="cust-summary-card">
                    <div className="cust-summary-row">
                      <span>Service</span>
                      <b>{activeService?.name}</b>
                    </div>
                    <div className="cust-summary-row">
                      <span>Address</span>
                      <b>
                        {[
                          addressLine1,
                          city.toLowerCase().includes("godda") ? subcity : "",
                          city,
                        ]
                          .filter(Boolean)
                          .join(", ")}{" "}
                        - {pincode}
                      </b>
                    </div>
                    <div className="cust-summary-row">
                      <span>Visit Slot</span>
                      <b className="cust-tnum">
                        {formatDisplayDate(selectedDate)} · {formatTime12h(selectedTime)}
                      </b>
                    </div>
                  </div>

                  <div className="cust-field">
                    <label>Select payment mode</label>
                    <div className="cust-chip-row">
                      {(
                        [
                          { mode: "cash", label: "Cash on Visit", disabled: false },
                          { mode: "upi", label: "UPI / Online", disabled: !onlinePaymentAvailable },
                        ] as const
                      ).map(({ mode, label, disabled }) => (
                        <button
                          type="button"
                          key={mode}
                          disabled={disabled}
                          aria-pressed={paymentMethod === mode}
                          className={`cust-btn cust-pay-choice-btn ${
                            paymentMethod === mode ? "cust-btn-primary" : "cust-btn-secondary"
                          }`}
                          onClick={() => !disabled && setPaymentMethod(mode)}
                        >
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                    {!onlinePaymentAvailable && (
                      <small className="cust-helper-copy">
                        Online payment is currently unavailable. Cash on visit is active.
                      </small>
                    )}
                  </div>

                  {paymentMethod === "cash" && (
                    <div className="cust-pay-note-card">
                      <b>Cash on Visit</b>
                      <p>
                        Pay <strong className="cust-tnum">{formatINR(activeService?.price || 0)}</strong> after your technician completes the job.
                      </p>
                    </div>
                  )}

                  {paymentMethod === "upi" && (
                    <div className="cust-pay-note-card">
                      <b>Pay via UPI</b>
                      <p>
                        Secure UPI checkout opens automatically on confirmation. Amount:{" "}
                        <strong className="cust-tnum">{formatINR(activeService?.price || 0)}</strong>
                      </p>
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
              <button
                type="button"
                className="cust-btn cust-btn-primary"
                onClick={goNext}
              >
                Continue <Icon name="arrow" size={16} />
              </button>
            ) : (
              <button
                type="button"
                className="cust-btn cust-btn-primary"
                disabled={submitting || !scheduleValidation.valid}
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

      {schedulePopup && (
        <div
          className="cust-modal-backdrop cust-schedule-popup-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="bw-schedule-alert-title"
          onClick={() => setSchedulePopup(null)}
        >
          <div className="cust-schedule-popup" onClick={(e) => e.stopPropagation()}>
            <div className="cust-schedule-popup-icon" aria-hidden="true">
              <Icon name="clock" size={22} />
            </div>
            <h3 id="bw-schedule-alert-title">{schedulePopup.title}</h3>
            <p>{schedulePopup.message}</p>
            <button
              type="button"
              className="cust-btn cust-btn-primary"
              onClick={() => setSchedulePopup(null)}
            >
              Got it, choose valid date &amp; time
            </button>
          </div>
        </div>
      )}

      <LocationMapModal
        open={mapModalOpen}
        initialLat={latitude}
        initialLng={longitude}
        initialAccuracy={gpsAccuracy}
        onClose={() => setMapModalOpen(false)}
        onConfirm={(res) => {
          setLatitude(res.latitude);
          setLongitude(res.longitude);
          setGpsAccuracy(res.accuracyMeters);
          setGoogleMapsLink(res.googleMapsLink);
          setUseCurrentGps(true);
          setGpsStatus("locked");
          setGpsStatusText("Location captured ✓");
          setMapModalOpen(false);
          const applyAndCheck = (rev?: ReverseGeocodedAddress | null) => {
            if (rev && res.applyAddress) {
              applyReverseAddressToForm(rev, true);
            }
            const areaCheck = isServiceableLocation({
              latitude: res.latitude,
              longitude: res.longitude,
              city: rev?.city || city,
              pincode: rev?.pincode || pincode,
            });
            if (!areaCheck.ok) {
              const reason = areaCheck.reason || "Sorry, we are not available here.";
              setError(reason);
              onNotify?.(reason, true);
              return;
            }
            onNotify?.(rev && res.applyAddress ? "Map pin and address updated." : "Doorstep pin saved.");
          };
          if (res.reverseAddress) {
            applyAndCheck(res.reverseAddress);
          } else {
            void reverseGeocodePin(res.latitude, res.longitude).then(applyAndCheck);
          }
        }}
      />
    </div>
  );
}
