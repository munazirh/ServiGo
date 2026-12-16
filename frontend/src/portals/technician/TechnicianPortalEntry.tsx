import "../../styles/technician.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BUSINESS_CONFIG } from "../../config/business";
import { COPY } from "../../copy";
import { BrandLogo } from "../../components/BrandLogo";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { ConfirmDialog, EmptyState } from "../../components/ui";
import { useDocumentTitle } from "../../shared/hooks/useDocumentTitle";
import {
  fetchTechnicianCashSummary,
  markNotificationRead,
  updateTechnicianAvailability,
  updateTechnicianBookingAction,
  updateTechnicianSkills,
} from "../../shared/services/api";
import { PortalErrorBoundary } from "../../shared/components/PortalErrorBoundary";
import { useHashRoute } from "../../shared/hooks/useHashRoute";
import { TechnicianJobPaymentsPanel } from "./TechnicianJobPaymentsPanel";
import type {
  BookingItem,
  BookingPaymentSummary,
  NotificationItem,
  SessionState,
  TechnicianDashboardData,
} from "../../types";
import { formatBookingStatus, getInitials } from "../../utils/catalog";
import { formatDisplayDate } from "../../utils/date";

interface TechnicianPortalEntryProps {
  session: SessionState | null;
  techData: TechnicianDashboardData | null;
  loading: boolean;
  error: string;
  notifications: NotificationItem[];
  unreadNotifications: number;
  onNotificationsUpdated: (items: NotificationItem[]) => void;
  onRefresh: () => Promise<void> | void;
  onLogout: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type TechTab = "today" | "jobs" | "earnings" | "profile";

const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

const SPECIALTY_SUGGESTIONS = [
  "AC Repair",
  "AC Servicing",
  "Fridge Repair",
  "Washing Machine",
  "Geyser",
  "Microwave",
  "Television",
  "RO Purifier",
  "Kitchen Chimney",
];

const DECLINE_REASONS = [
  "Too far from current route",
  "Schedule conflict",
  "Required spare part unavailable",
  "Customer asked to reschedule",
  "Other",
];

function getTodayKey(): string {
  return new Date().toLocaleDateString("en-US", { weekday: "long" }).toLowerCase();
}

function screenToTab(screen: string): TechTab {
  switch (screen.toLowerCase()) {
    case "jobs":
      return "jobs";
    case "earnings":
      return "earnings";
    case "profile":
      return "profile";
    default:
      return "today";
  }
}

function paymentLabelForTech(job: BookingItem): string {
  if (job.paymentStatus === "paid") return "Paid";
  if (job.paymentMethod === "cash") return "Collect cash on visit";
  return "UPI / Online (pending)";
}

function detailedAddress(job: BookingItem): string {
  const a = job.address;
  if (!a) return job.location || BUSINESS_CONFIG.city;
  const parts = [
    a.addressLine1,
    a.addressLine2,
    a.landmark ? `Near ${a.landmark}` : "",
    a.city,
    a.state,
    a.pincode,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : job.location || BUSINESS_CONFIG.city;
}

function mapsHref(job: BookingItem): string {
  if (typeof job.address?.latitude === "number" && typeof job.address?.longitude === "number") {
    return `https://www.google.com/maps?q=${job.address.latitude},${job.address.longitude}`;
  }
  if (job.address?.googleMapsLink) return job.address.googleMapsLink;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(detailedAddress(job))}`;
}

function customerName(job: BookingItem): string {
  if (typeof job.user === "object" && job.user?.name) return job.user.name;
  return job.address?.fullName || "Customer";
}

function customerPhone(job: BookingItem): string {
  if (job.address?.phone) return job.address.phone;
  if (typeof job.user === "object" && job.user?.phone) return job.user.phone;
  return "";
}

export default function TechnicianPortalEntry({
  session,
  techData,
  loading,
  error,
  notifications,
  unreadNotifications,
  onNotificationsUpdated,
  onRefresh,
  onLogout,
  onNotify,
}: TechnicianPortalEntryProps) {
  useDocumentTitle("Technician · ServiGo", unreadNotifications);
  const { route, navigate } = useHashRoute("technician");
  const tab = useMemo(() => screenToTab(route.screen), [route.screen]);

  const [jobsSubTab, setJobsSubTab] = useState<"active" | "history" | "skills">("active");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [togglingAvail, setTogglingAvail] = useState(false);

  const [declineJob, setDeclineJob] = useState<BookingItem | null>(null);
  const [declineChip, setDeclineChip] = useState<string>(DECLINE_REASONS[0]);
  const [declineNote, setDeclineNote] = useState("");

  const [cashJob, setCashJob] = useState<BookingItem | null>(null);
  const [cashCollected, setCashCollected] = useState(true);

  const [notifOpen, setNotifOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const [skillsText, setSkillsText] = useState((techData?.profile?.skills || []).join(", "));
  const [availability, setAvailability] = useState<Record<string, boolean>>(
    techData?.profile?.availability || {}
  );
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [summaryByBookingId, setSummaryByBookingId] = useState<Record<string, BookingPaymentSummary>>({});
  const [cashSummary, setCashSummary] = useState<Awaited<ReturnType<typeof fetchTechnicianCashSummary>> | null>(null);

  const loadCashSummary = useCallback(async () => {
    try {
      const res = await fetchTechnicianCashSummary();
      setCashSummary(res);
    } catch {
      // ignore if offline
    }
  }, []);

  useEffect(() => {
    void loadCashSummary();
    const onSync = () => void loadCashSummary();
    window.addEventListener("servigo:payment-sync", onSync);
    return () => window.removeEventListener("servigo:payment-sync", onSync);
  }, [loadCashSummary]);

  const handleSummaryUpdate = useCallback((bookingId: string, summary: BookingPaymentSummary) => {
    setSummaryByBookingId((prev) => ({ ...prev, [bookingId]: summary }));
  }, []);

  useEffect(() => {
    setSkillsText((techData?.profile?.skills || []).join(", "));
    setAvailability(techData?.profile?.availability || {});
  }, [techData]);

  const activeJobs = useMemo(() => techData?.assignedJobs || [], [techData]);
  const historyJobs = useMemo(() => techData?.historyJobs || [], [techData]);
  const stats = techData?.stats || { activeJobs: 0, completedJobs: 0, totalEarnings: 0 };

  const todayKey = getTodayKey();
  const isOnlineToday = (techData?.profile?.availability || {})[todayKey] ?? true;

  const toggleTodayAvailability = async () => {
    try {
      setTogglingAvail(true);
      const next = { ...(techData?.profile?.availability || {}), [todayKey]: !isOnlineToday };
      await updateTechnicianAvailability(next);
      await onRefresh();
      onNotify(
        !isOnlineToday ? "You are now marked available today." : "Marked off duty for today."
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Unable to update availability", true);
    } finally {
      setTogglingAvail(false);
    }
  };

  const runJobAction = async (
    job: BookingItem,
    action: "accept" | "reject" | "complete",
    options?: { cashCollected?: boolean; declineReason?: string }
  ) => {
    const ledgerSummary = summaryByBookingId[job._id];
    const hasLedger = ledgerSummary ? !ledgerSummary.isLegacy : Boolean(job.charges && job.charges.length > 0);
    if (
      action === "complete" &&
      !hasLedger &&
      options?.cashCollected === undefined &&
      job.paymentMethod === "cash" &&
      job.paymentStatus !== "paid"
    ) {
      setCashCollected(true);
      setCashJob(job);
      return;
    }

    try {
      setBusyId(job._id);
      setCashJob(null);
      setDeclineJob(null);
      await updateTechnicianBookingAction(job._id, action, options);
      await onRefresh();
      onNotify(
        action === "complete"
          ? options?.cashCollected
            ? "Job completed & cash collected."
            : "Job marked completed."
          : action === "accept"
            ? "Job accepted."
            : "Job declined and returned to dispatch queue."
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not update job", true);
    } finally {
      setBusyId(null);
    }
  };

  const submitDecline = () => {
    if (!declineJob) return;
    const reason =
      declineChip === "Other"
        ? declineNote.trim() || "Declined by technician"
        : declineNote.trim()
          ? `${declineChip} — ${declineNote.trim()}`
          : declineChip;
    void runJobAction(declineJob, "reject", { declineReason: reason.slice(0, 240) });
  };

  const toggleSuggestedSkill = (skill: string) => {
    const list = skillsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = list.some((s) => s.toLowerCase() === skill.toLowerCase());
    const next = exists
      ? list.filter((s) => s.toLowerCase() !== skill.toLowerCase())
      : [...list, skill];
    setSkillsText(next.join(", "));
  };

  const savePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingPrefs(true);
      const skills = skillsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await Promise.all([
        updateTechnicianSkills(skills),
        updateTechnicianAvailability(availability),
      ]);
      await onRefresh();
      onNotify("Specialties & weekly schedule saved.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not save preferences", true);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleMarkNotifRead = async (id: string) => {
    try {
      await markNotificationRead(id);
      onNotificationsUpdated(
        notifications.map((n) => (n._id === id ? { ...n, isRead: true } : n))
      );
    } catch {
      // ignore non-critical
    }
  };

  const renderJobCard = (job: BookingItem, isPriority = false) => {
    const accepted = job.technicianAction === "accepted";
    const busy = busyId === job._id;
    const phone = customerPhone(job);
    const name = customerName(job);

    return (
      <article key={job._id} className={`tech-job-card ${isPriority ? "is-priority" : ""}`}>
        <div className="tech-job-head">
          <div className="tech-job-head-left">
            <span className="tech-job-icon">
              <Icon name="tools" size={20} />
            </span>
            <div className="tech-job-title">
              <b>{job.serviceName}</b>
              <small className="tnum">
                #{job._id.slice(-6).toUpperCase()} · {formatDisplayDate(job.date)} {job.time || ""}
              </small>
            </div>
          </div>
          <div className="tech-job-price">
            <b className="tnum">₹{Number(job.price || 0).toLocaleString("en-IN")}</b>
            <small>{paymentLabelForTech(job)}</small>
          </div>
        </div>

        <div>
          <span className={`tech-status-chip ${accepted ? "is-accepted" : "is-awaiting"}`}>
            {accepted ? "Accepted — ready for service" : "New assignment — awaiting confirmation"}
          </span>
        </div>

        <div className="tech-customer-box">
          <b>{name}</b>
          <span>{detailedAddress(job)}</span>
          {typeof job.address?.latitude === "number" &&
            typeof job.address?.longitude === "number" && (
              <span className="tech-coord-chip tnum">
                GPS Pin: {job.address.latitude.toFixed(5)}, {job.address.longitude.toFixed(5)}
              </span>
            )}
        </div>

        <div className="tech-util-row">
          {phone && (
            <a href={`tel:${phone}`} className="tech-util-btn" aria-label={`Call ${name}`}>
              <Icon name="phone" size={16} />
              <span>Call customer</span>
            </a>
          )}
          <a
            href={mapsHref(job)}
            target="_blank"
            rel="noopener noreferrer"
            className="tech-util-btn"
          >
            <Icon name="location" size={16} />
            <span>Open Maps</span>
          </a>
          <button
            type="button"
            className="tech-util-btn"
            onClick={() => {
              const coordSuffix =
                typeof job.address?.latitude === "number" &&
                typeof job.address?.longitude === "number"
                  ? ` (GPS: ${job.address.latitude.toFixed(5)}, ${job.address.longitude.toFixed(5)})`
                  : "";
              void navigator.clipboard?.writeText(`${detailedAddress(job)}${coordSuffix}`);
              onNotify("Detailed address copied.");
            }}
          >
            <span>Copy address</span>
          </button>
        </div>

        {accepted && (
          <TechnicianJobPaymentsPanel
            job={job}
            onNotify={onNotify}
            onRefreshJobs={onRefresh}
            onSummaryChange={handleSummaryUpdate}
          />
        )}

        <div className="tech-primary-row">
          {accepted ? (
            (() => {
              const sm = summaryByBookingId[job._id];
              const isLedger = sm ? !sm.isLegacy : Boolean(job.charges && job.charges.length > 0);
              const dueBlocked = isLedger && sm?.requirePaidBeforeComplete && (sm?.totals?.duePaise ?? 1) > 0;
              const finalBlocked = isLedger && sm?.requirePaidBeforeComplete && !sm?.finalAmountConfirmedAt;
              const completeDisabled = busy || dueBlocked || finalBlocked;
              return (
                <div className="tech-complete-wrap">
                  <button
                    type="button"
                    className="tech-btn-primary is-complete"
                    disabled={completeDisabled}
                    onClick={() => void runJobAction(job, "complete")}
                  >
                    <Icon name="check" size={18} />
                    <span>{busy ? "Completing..." : "Complete job"}</span>
                  </button>
                  {(dueBlocked || finalBlocked) && (
                    <small className="tech-complete-hint">
                      {dueBlocked
                        ? `Collect & verify ₹${((sm?.totals?.duePaise || 0) / 100).toLocaleString("en-IN")} due first`
                        : "Confirm final amount above before completing"}
                    </small>
                  )}
                </div>
              );
            })()
          ) : (
            <button
              type="button"
              className="tech-btn-primary"
              disabled={busy}
              onClick={() => void runJobAction(job, "accept")}
            >
              <Icon name="check" size={18} />
              <span>{busy ? "Accepting..." : "Accept job"}</span>
            </button>
          )}
          <button
            type="button"
            className="tech-btn-danger-outline"
            disabled={busy}
            onClick={() => {
              setDeclineChip(DECLINE_REASONS[0]);
              setDeclineNote("");
              setDeclineJob(job);
            }}
          >
            Decline
          </button>
        </div>
      </article>
    );
  };

  const completedJobs = useMemo(
    () => historyJobs.filter((j) => j.status === "completed"),
    [historyJobs]
  );
  const recentCompleted = useMemo(() => completedJobs.slice(0, 7).reverse(), [completedJobs]);
  const maxRecent = Math.max(1, ...recentCompleted.map((j) => Number(j.price || 0)));

  return (
    <PortalErrorBoundary portalName="Technician Portal" onReset={() => void onRefresh()}>
      <div className="tech-shell role-technician">
        <header className="tech-topbar">
          <div className="tech-topbar-inner">
            <div className="tech-brand">
              <span className="tech-brand-mark is-brand-logo">
                <BrandLogo variant="symbol" tone="dark" size="md" decorative />
              </span>
              <div className="tech-brand-copy">
                <b>{session?.user?.name || "Technician"}</b>
                <small>{techData?.profile?.city || BUSINESS_CONFIG.regionShort}</small>
              </div>
            </div>

            <nav className="tech-desktop-nav" aria-label="Technician sections">
              {(
                [
                  ["today", "Today", "home", 0],
                  ["jobs", "Jobs", "tools", activeJobs.length],
                  ["earnings", "Earnings", "wallet", 0],
                  ["profile", "Profile", "user", 0],
                ] as const
              ).map(([key, label, icon, badge]) => (
                <button
                  key={key}
                  type="button"
                  className={tab === key ? "is-active" : ""}
                  onClick={() => navigate(key)}
                >
                  <Icon name={icon} size={16} />
                  <span>{label}</span>
                  {badge > 0 && <span className="tech-nav-count tnum">{badge}</span>}
                </button>
              ))}
            </nav>

            <div className="tech-top-actions">
              <button
                type="button"
                className={`tech-duty-pill ${isOnlineToday ? "is-online" : ""}`}
                onClick={toggleTodayAvailability}
                disabled={togglingAvail}
                aria-pressed={isOnlineToday}
              >
                <span className="tech-duty-dot" aria-hidden="true" />
                <span>{isOnlineToday ? "Available" : "Off duty"}</span>
              </button>
              <button
                type="button"
                className="tech-icon-btn"
                aria-label="Notifications"
                onClick={() => setNotifOpen(true)}
              >
                <Icon name="bell" size={18} />
                {unreadNotifications > 0 && (
                  <span className="tech-icon-badge tnum">
                    {unreadNotifications > 9 ? "9+" : unreadNotifications}
                  </span>
                )}
              </button>
            </div>
          </div>
        </header>

        <main className="tech-main">
          {error && (
            <div className="tech-error-banner" role="alert">
              <span>{error}</span>
              <button type="button" className="tech-util-btn" onClick={() => void onRefresh()}>
                Retry
              </button>
            </div>
          )}

          {loading && !techData ? (
            <section className="tech-panel">
              <GearLoader size="lg" label="Loading your assigned jobs..." />
            </section>
          ) : tab === "today" ? (
            <>
              <section className="tech-hero-card">
                <div className="tech-hero-top">
                  <div>
                    <span className="tech-hero-kicker">
                      {isOnlineToday ? "ONLINE TODAY" : "OFF DUTY TODAY"}
                    </span>
                    <h1>
                      {stats.activeJobs} active {stats.activeJobs === 1 ? "job" : "jobs"}
                    </h1>
                    <p className="tech-hero-sub">
                      {techData?.profile?.city
                        ? `Serving ${techData.profile.city} · Accept, navigate & mark complete`
                        : "Review your assigned field visits below."}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={`tech-hero-toggle ${isOnlineToday ? "is-online" : ""}`}
                    onClick={toggleTodayAvailability}
                    disabled={togglingAvail}
                  >
                    {togglingAvail
                      ? "Updating..."
                      : isOnlineToday
                        ? "Online · Go off duty"
                        : "Off duty · Go online"}
                  </button>
                </div>
              </section>

              <section className="tech-metrics-row" aria-label="Technician summary stats">
                <div className="tech-metric-card">
                  <span>Active queue</span>
                  <b>{stats.activeJobs}</b>
                </div>
                <div className="tech-metric-card">
                  <span>Completed</span>
                  <b>{stats.completedJobs}</b>
                </div>
                <div className="tech-metric-card">
                  <span>Total earnings</span>
                  <b>₹{Number(stats.totalEarnings || 0).toLocaleString("en-IN")}</b>
                </div>
                <div className="tech-metric-card">
                  <span>Verified skills</span>
                  <b>{techData?.profile?.skills?.length || 0}</b>
                </div>
              </section>

              <div className="tech-section-head">
                <h2>{activeJobs.length > 0 ? "Assigned visits" : "Today's queue"}</h2>
                <small>{activeJobs.length} waiting</small>
              </div>

              {activeJobs.length === 0 ? (
                <EmptyState
                  icon="tools"
                  title="No assigned jobs right now"
                  description="When dispatch assigns an appliance visit to you, it appears here immediately."
                  action={
                    <button type="button" className="tech-btn-secondary" onClick={() => void onRefresh()}>
                      Refresh queue
                    </button>
                  }
                />
              ) : (
                <div className="tech-job-list">
                  {activeJobs.map((job, idx) => renderJobCard(job, idx === 0))}
                </div>
              )}
            </>
          ) : tab === "jobs" ? (
            <>
              <div className="tech-section-head">
                <h2>Jobs &amp; Schedule</h2>
                <small>{activeJobs.length} active · {historyJobs.length} past</small>
              </div>

              <div className="tech-segmented" role="tablist" aria-label="Jobs filter">
                <button
                  type="button"
                  role="tab"
                  aria-selected={jobsSubTab === "active"}
                  className={jobsSubTab === "active" ? "is-active" : ""}
                  onClick={() => setJobsSubTab("active")}
                >
                  Active ({activeJobs.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={jobsSubTab === "history"}
                  className={jobsSubTab === "history" ? "is-active" : ""}
                  onClick={() => setJobsSubTab("history")}
                >
                  History ({historyJobs.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={jobsSubTab === "skills"}
                  className={jobsSubTab === "skills" ? "is-active" : ""}
                  onClick={() => setJobsSubTab("skills")}
                >
                  Skills &amp; Days
                </button>
              </div>

              {jobsSubTab === "active" ? (
                activeJobs.length === 0 ? (
                  <EmptyState
                    icon="tools"
                    title="No active assigned jobs"
                    description="New bookings assigned by admin or support will show here."
                  />
                ) : (
                  <div className="tech-job-list">
                    {activeJobs.map((job) => renderJobCard(job))}
                  </div>
                )
              ) : jobsSubTab === "history" ? (
                historyJobs.length === 0 ? (
                  <EmptyState
                    icon="calendar"
                    title="No job history yet"
                    description="Completed and cancelled jobs appear here."
                  />
                ) : (
                  <div className="tech-tx-list">
                    {historyJobs.map((job) => (
                      <div key={job._id} className="tech-tx-row">
                        <div>
                          <b>
                            {job.serviceName} · {customerName(job)}
                          </b>
                          <small className="tnum">
                            #{job._id.slice(-6).toUpperCase()} · {formatDisplayDate(job.date)} · {job.location}
                          </small>
                          <div>
                            <span
                              className={`tech-status-chip ${
                                job.status === "completed" ? "is-completed" : "is-cancelled"
                              }`}
                            >
                              {formatBookingStatus(job.status)}
                            </span>
                          </div>
                        </div>
                        <span className="tech-tx-amt tnum">
                          ₹{Number(job.price || 0).toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <form className="tech-panel" onSubmit={savePreferences}>
                  <div className="tech-section-head">
                    <h2>Service specialties</h2>
                  </div>
                  <div className="tech-chip-grid" role="group" aria-label="Specialty quick toggles">
                    {SPECIALTY_SUGGESTIONS.map((item) => {
                      const active = skillsText
                        .split(",")
                        .map((s) => s.trim().toLowerCase())
                        .includes(item.toLowerCase());
                      return (
                        <button
                          key={item}
                          type="button"
                          className={`tech-chip ${active ? "is-active" : ""}`}
                          onClick={() => toggleSuggestedSkill(item)}
                        >
                          {active ? "✓ " : "+ "}
                          {item}
                        </button>
                      );
                    })}
                  </div>
                  <div className="tech-field">
                    <label htmlFor="tech-skills-csv">Custom specialties (comma separated)</label>
                    <input
                      id="tech-skills-csv"
                      value={skillsText}
                      onChange={(e) => setSkillsText(e.target.value)}
                      placeholder={COPY.placeholders.skillsCsv}
                    />
                  </div>

                  <div className="tech-section-head">
                    <h2>Weekly availability</h2>
                  </div>
                  <div className="tech-chip-grid" role="group" aria-label="Weekly availability">
                    {WEEKDAYS.map((day) => {
                      const on = Boolean(availability[day]);
                      return (
                        <button
                          key={day}
                          type="button"
                          className={`tech-chip ${on ? "is-active" : ""}`}
                          onClick={() =>
                            setAvailability((prev) => ({ ...prev, [day]: !prev[day] }))
                          }
                        >
                          {day.slice(0, 3).toUpperCase()} · {on ? "Open" : "Off"}
                        </button>
                      );
                    })}
                  </div>

                  <button type="submit" className="tech-btn-primary" disabled={savingPrefs}>
                    {savingPrefs ? "Saving preferences..." : "Save skills & schedule"}
                  </button>
                </form>
              )}
            </>
          ) : tab === "earnings" ? (
            <>
              <section className="tech-hero-card">
                <span className="tech-hero-kicker">COMPLETED PAYOUTS</span>
                <h1>₹{Number(stats.totalEarnings || 0).toLocaleString("en-IN")}</h1>
                <p className="tech-hero-sub">
                  Across {completedJobs.length} completed{" "}
                  {completedJobs.length === 1 ? "visit" : "visits"}
                </p>
              </section>

              {cashSummary && (
                <section className="tech-panel tech-cash-ledger-card" aria-label="Cash in hand and settlements">
                  <div className="tech-section-head">
                    <h2>Cash in hand &amp; settlements</h2>
                    <strong className="tnum">
                      ₹{(cashSummary.cashInHandPaise / 100).toLocaleString("en-IN")}
                    </strong>
                  </div>
                  <div className="tech-metrics-row">
                    <div className="tech-metric-card">
                      <span>Collected cash</span>
                      <b className="tnum">
                        ₹{(cashSummary.collectedPaise / 100).toLocaleString("en-IN")}
                      </b>
                    </div>
                    <div className="tech-metric-card">
                      <span>Settled</span>
                      <b className="tnum">
                        ₹{(cashSummary.settledPaise / 100).toLocaleString("en-IN")}
                      </b>
                    </div>
                  </div>
                  {cashSummary.settlements.length > 0 && (
                    <div className="tech-tx-list">
                      {cashSummary.settlements.slice(0, 5).map((s) => (
                        <div key={s.id} className="tech-tx-row">
                          <div>
                            <b>Settlement recorded ({s.recordedByName})</b>
                            <small className="tnum">
                              {formatDisplayDate(s.date.slice(0, 10))} &middot; {s.note}
                            </small>
                          </div>
                          <span className="tech-tx-amt tnum">
                            - ₹{(s.amountPaise / 100).toLocaleString("en-IN")}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {recentCompleted.length > 0 && (
                <section className="tech-chart-box" aria-label="Recent job earnings bars">
                  <div className="tech-section-head">
                    <h2>Recent completed payouts</h2>
                    <small>Last {recentCompleted.length} visits</small>
                  </div>
                  <svg
                    className="tech-chart-svg"
                    viewBox="0 0 320 120"
                    role="img"
                    aria-label="Recent payout bars"
                  >
                    {recentCompleted.map((job, idx) => {
                      const barW = 28;
                      const gap = 14;
                      const x = 14 + idx * (barW + gap);
                      const h = Math.max(18, Math.round((Number(job.price || 0) / maxRecent) * 86));
                      const y = 104 - h;
                      return (
                        <rect
                          key={job._id}
                          x={x}
                          y={y}
                          width={barW}
                          height={h}
                          rx={6}
                          fill="#0a6c5b"
                        />
                      );
                    })}
                  </svg>
                </section>
              )}

              <div className="tech-section-head">
                <h2>Completed transactions</h2>
                <small>{completedJobs.length} total</small>
              </div>

              {completedJobs.length === 0 ? (
                <EmptyState
                  icon="wallet"
                  title="No completed job payouts yet"
                  description="Completed visits and payment settlements show here."
                />
              ) : (
                <div className="tech-tx-list">
                  {completedJobs.map((job) => (
                    <div key={job._id} className="tech-tx-row">
                      <div>
                        <b>{job.serviceName}</b>
                        <small className="tnum">
                          {formatDisplayDate(job.date)} · {job.paymentMethod.toUpperCase()} ·{" "}
                          {job.paymentStatus === "paid" ? "Settled" : "Pending check"}
                        </small>
                      </div>
                      <span className="tech-tx-amt tnum">
                        + ₹{Number(job.price || 0).toLocaleString("en-IN")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <section className="tech-panel">
                <div className="tech-job-head">
                  <div className="tech-job-head-left">
                    <span className="tech-brand-mark">
                      {getInitials(session?.user?.name || "TN")}
                    </span>
                    <div className="tech-job-title">
                      <b>{session?.user?.name || "Technician"}</b>
                      <small>{session?.user?.email}</small>
                    </div>
                  </div>
                  <span className="tech-status-chip is-accepted">Verified tech</span>
                </div>

                <div>
                  <div className="tech-profile-row">
                    <span>Mobile</span>
                    <b className="tnum">{session?.user?.phone || "Not set"}</b>
                  </div>
                  <div className="tech-profile-row">
                    <span>Service city</span>
                    <b>{techData?.profile?.city || BUSINESS_CONFIG.city}</b>
                  </div>
                  <div className="tech-profile-row">
                    <span>Skills</span>
                    <b>{(techData?.profile?.skills || []).join(", ") || "Update in Jobs tab"}</b>
                  </div>
                </div>

                <div className="tech-util-row">
                  <button
                    type="button"
                    className="tech-util-btn"
                    onClick={() => {
                      navigate("jobs");
                      setJobsSubTab("skills");
                    }}
                  >
                    <Icon name="tools" size={16} />
                    <span>Edit skills &amp; schedule</span>
                  </button>
                  <button
                    type="button"
                    className="tech-util-btn"
                    onClick={() => setNotifOpen(true)}
                  >
                    <Icon name="bell" size={16} />
                    <span>Notifications ({unreadNotifications})</span>
                  </button>
                  <a href={`tel:${BUSINESS_CONFIG.helplineTel}`} className="tech-util-btn">
                    <Icon name="phone" size={16} />
                    <span>Dispatch desk: {BUSINESS_CONFIG.helplineDisplay}</span>
                  </a>
                </div>

                <button
                  type="button"
                  className="tech-btn-danger-outline"
                  onClick={() => setConfirmSignOut(true)}
                >
                  Sign out
                </button>
              </section>
            </>
          )}
        </main>

        <nav className="tech-bottom-nav" aria-label="Technician bottom navigation">
          <button
            type="button"
            className={tab === "today" ? "is-active" : ""}
            onClick={() => navigate("today")}
          >
            <Icon name="home" size={20} />
            <span>Today</span>
          </button>
          <button
            type="button"
            className={tab === "jobs" ? "is-active" : ""}
            onClick={() => navigate("jobs")}
          >
            <Icon name="tools" size={20} />
            <span>Jobs</span>
            {activeJobs.length > 0 && (
              <em className="tech-bottom-dot tnum">{activeJobs.length}</em>
            )}
          </button>
          <button
            type="button"
            className={tab === "earnings" ? "is-active" : ""}
            onClick={() => navigate("earnings")}
          >
            <Icon name="wallet" size={20} />
            <span>Earnings</span>
          </button>
          <button
            type="button"
            className={tab === "profile" ? "is-active" : ""}
            onClick={() => navigate("profile")}
          >
            <Icon name="user" size={20} />
            <span>Profile</span>
          </button>
        </nav>

        {/* Decline job reason sheet */}
        {declineJob && (
          <div
            className="tech-sheet-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setDeclineJob(null);
            }}
          >
            <div className="tech-sheet-card" role="dialog" aria-modal="true" aria-label="Decline job">
              <div className="tech-sheet-head">
                <h3>Decline {declineJob.serviceName}?</h3>
                <button
                  type="button"
                  className="tech-icon-btn"
                  aria-label="Close"
                  onClick={() => setDeclineJob(null)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="tech-chip-grid" role="radiogroup" aria-label="Decline reason">
                {DECLINE_REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    className={`tech-chip ${declineChip === reason ? "is-active" : ""}`}
                    onClick={() => setDeclineChip(reason)}
                  >
                    {reason}
                  </button>
                ))}
              </div>
              <div className="tech-field">
                <label htmlFor="tech-decline-note">Note for dispatch (optional)</label>
                <textarea
                  id="tech-decline-note"
                  maxLength={200}
                  value={declineNote}
                  onChange={(e) => setDeclineNote(e.target.value)}
                  placeholder="Optional note so support can reassign smoothly..."
                />
              </div>
              <div className="tech-primary-row">
                <button
                  type="button"
                  className="tech-btn-secondary"
                  onClick={() => setDeclineJob(null)}
                >
                  Keep job
                </button>
                <button
                  type="button"
                  className="tech-btn-danger-outline"
                  disabled={busyId === declineJob._id}
                  onClick={submitDecline}
                >
                  {busyId === declineJob._id ? "Returning..." : "Decline & return to queue"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Cash Collection Confirmation Dialog */}
        {cashJob && (
          <div
            className="tech-sheet-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setCashJob(null);
            }}
          >
            <div
              className="tech-sheet-card"
              role="dialog"
              aria-modal="true"
              aria-label="Confirm cash collection"
            >
              <div className="tech-sheet-head">
                <h3>Complete {cashJob.serviceName}</h3>
                <button
                  type="button"
                  className="tech-icon-btn"
                  aria-label="Close"
                  onClick={() => setCashJob(null)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <label className="tech-checkbox-row">
                <input
                  type="checkbox"
                  checked={cashCollected}
                  onChange={(e) => setCashCollected(e.target.checked)}
                />
                <span>
                  Cash collected from customer (₹{Number(cashJob.price || 0).toLocaleString("en-IN")})
                </span>
              </label>
              <div className="tech-primary-row">
                <button
                  type="button"
                  className="tech-btn-secondary"
                  onClick={() => setCashJob(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="tech-btn-primary is-complete"
                  disabled={busyId === cashJob._id}
                  onClick={() =>
                    void runJobAction(cashJob, "complete", { cashCollected })
                  }
                >
                  {cashCollected ? "Complete & mark cash paid" : "Complete (cash pending)"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Notifications Sheet */}
        {notifOpen && (
          <div
            className="tech-sheet-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setNotifOpen(false);
            }}
          >
            <div
              className="tech-sheet-card"
              role="dialog"
              aria-modal="true"
              aria-label="Technician notifications"
            >
              <div className="tech-sheet-head">
                <h3>Notifications</h3>
                <button
                  type="button"
                  className="tech-icon-btn"
                  aria-label="Close notifications"
                  onClick={() => setNotifOpen(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              {notifications.length === 0 ? (
                <EmptyState
                  icon="bell"
                  title="No notifications yet"
                  description="New job assignments and updates appear here."
                />
              ) : (
                <div className="tech-notif-list">
                  {notifications.map((n) => (
                    <div
                      key={n._id}
                      className={`tech-notif-item ${n.isRead ? "" : "is-unread"}`}
                    >
                      <b>{n.title}</b>
                      <p>{n.message}</p>
                      {!n.isRead && (
                        <button
                          type="button"
                          className="tech-util-btn"
                          onClick={() => void handleMarkNotifRead(n._id)}
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <ConfirmDialog
          open={confirmSignOut}
          title="Sign out of Technician Portal?"
          message="You will need to sign in again to manage field visits."
          confirmLabel="Sign out"
          danger
          onCancel={() => setConfirmSignOut(false)}
          onConfirm={() => {
            setConfirmSignOut(false);
            onLogout();
          }}
        />
      </div>
    </PortalErrorBoundary>
  );
}
