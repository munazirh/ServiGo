import { useEffect, useState } from "react";
import {
  updateTechnicianAvailability,
  updateTechnicianBookingAction,
  updateTechnicianSkills,
} from "../services/api";
import type { BookingItem, TechnicianDashboardData } from "../types";
import {
  formatBookingStatus,
  getInitials,
  statusToTone,
} from "../utils/catalog";
import { Icon, InlineSpinner, PortalLoader, StatusPill } from "./Icons";
import { EmptyState } from "./ui";

const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

function getTodayKey() {
  return new Date()
    .toLocaleDateString("en-US", { weekday: "long" })
    .toLowerCase();
}

function Metric({
  value,
  label,
  change,
  icon,
}: {
  value: string;
  label: string;
  change: string;
  icon: "wallet" | "tools" | "check" | "star";
}) {
  return (
    <div className="metric">
      <span>
        <Icon name={icon} />
      </span>
      <b>{value}</b>
      <small>{label}</small>
      <em>{change}</em>
    </div>
  );
}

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

function JobActionButtons({
  job,
  busyId,
  confirmRejectId,
  onAskReject,
  onCancelReject,
  onAction,
}: {
  job: BookingItem;
  busyId: string | null;
  confirmRejectId: string | null;
  onAskReject: (bookingId: string) => void;
  onCancelReject: () => void;
  onAction: (bookingId: string, action: "accept" | "reject" | "complete") => void;
}) {
  const isBusy = busyId === job._id;
  const isAccepted = job.technicianAction === "accepted";

  if (confirmRejectId === job._id) {
    return (
      <div className="confirm-reject-bar" role="alert">
        <span>Decline this job and return it to the queue?</span>
        <div>
          <button
            type="button"
            className="secondary-pill-btn"
            disabled={isBusy}
            onClick={onCancelReject}
          >
            Keep job
          </button>
          <button
            type="button"
            className="danger-pill-btn"
            disabled={isBusy}
            onClick={() => onAction(job._id, "reject")}
          >
            {isBusy ? <InlineSpinner size={12} /> : "Yes, decline"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="tech-job-actions-grid">
      <button
        type="button"
        className="accept"
        disabled={isBusy || isAccepted}
        onClick={() => onAction(job._id, "accept")}
      >
        {isAccepted ? "Accepted ✓" : "Accept job"}
      </button>
      <button
        type="button"
        className="reject"
        disabled={isBusy}
        onClick={() => onAskReject(job._id)}
      >
        Decline
      </button>
      <button
        type="button"
        className="complete"
        disabled={isBusy || !isAccepted}
        title={!isAccepted ? "Accept the job before marking it complete" : "Mark job complete"}
        onClick={() => onAction(job._id, "complete")}
      >
        {isBusy ? <InlineSpinner size={12} /> : isAccepted ? "Mark complete" : "Accept first"}
      </button>
    </div>
  );
}

function CashCollectionDialog({
  job,
  checked,
  busy,
  onToggle,
  onConfirm,
  onCancel,
}: {
  job: BookingItem | null;
  checked: boolean;
  busy: boolean;
  onToggle: (next: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!job) return null;
  return (
    <div className="confirm-reject-bar" role="dialog" aria-label="Confirm cash collection">
      <div style={{ display: "grid", gap: 6 }}>
        <span>
          Complete cash job ({job.serviceName} · ₹{job.price})
        </span>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => onToggle(e.target.checked)}
          />
          <span>Cash collected from customer (₹{job.price})</span>
        </label>
      </div>
      <div>
        <button
          type="button"
          className="secondary-pill-btn"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          className="primary-pill-btn"
          disabled={busy}
          onClick={onConfirm}
        >
          {checked ? "Complete & mark cash paid" : "Complete (cash pending)"}
        </button>
      </div>
    </div>
  );
}

export function TechnicianPortal({
  data,
  loading,
  error,
  onRefresh,
  onNotify,
}: {
  data: TechnicianDashboardData | null;
  loading: boolean;
  error: string;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRejectId, setConfirmRejectId] = useState<string | null>(null);
  const [confirmCashJob, setConfirmCashJob] = useState<BookingItem | null>(null);
  const [cashCollectedCheck, setCashCollectedCheck] = useState(true);
  const [togglingAvail, setTogglingAvail] = useState(false);

  const activeJobs = data?.assignedJobs || [];
  const stats = data?.stats || {
    activeJobs: 0,
    completedJobs: 0,
    totalEarnings: 0,
  };
  const availability = data?.profile?.availability || {};
  const todayKey = getTodayKey();
  const isOnlineToday = availability[todayKey] ?? true;

  const handleAction = async (
    bookingId: string,
    action: "accept" | "reject" | "complete",
    cashCollected?: boolean
  ) => {
    if (action === "complete" && cashCollected === undefined) {
      const targetJob = activeJobs.find((j) => j._id === bookingId);
      if (targetJob && targetJob.paymentMethod === "cash" && targetJob.paymentStatus !== "paid") {
        setCashCollectedCheck(true);
        setConfirmCashJob(targetJob);
        return;
      }
    }
    try {
      setBusyId(bookingId);
      setConfirmRejectId(null);
      setConfirmCashJob(null);
      await updateTechnicianBookingAction(bookingId, action, cashCollected);
      await onRefresh();
      onNotify(
        action === "complete"
          ? cashCollected
            ? "Job marked completed & cash collected!"
            : "Job marked completed!"
          : action === "accept"
          ? "Job accepted!"
          : "Job declined and returned to queue."
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not update job",
        true
      );
    } finally {
      setBusyId(null);
    }
  };

  const toggleTodayAvailability = async () => {
    try {
      setTogglingAvail(true);
      const next = { ...availability, [todayKey]: !isOnlineToday };
      await updateTechnicianAvailability(next);
      await onRefresh();
      onNotify(
        !isOnlineToday
          ? "You are now marked available today."
          : "Marked off duty for today."
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Unable to update availability",
        true
      );
    } finally {
      setTogglingAvail(false);
    }
  };

  if (loading && !data) {
    return (
      <section className="page-section">
        <PortalLoader label="Loading your jobs..." compact />
      </section>
    );
  }

  const nextJob = activeJobs[0];

  return (
    <>
      {error && (
        <div style={{ padding: "0 14px 10px" }}>
          <div className="auth-error-premium" role="alert">
            {error}
          </div>
        </div>
      )}

      <CashCollectionDialog
        job={confirmCashJob}
        checked={cashCollectedCheck}
        busy={Boolean(confirmCashJob && busyId === confirmCashJob._id)}
        onToggle={setCashCollectedCheck}
        onConfirm={() => {
          if (confirmCashJob) {
            void handleAction(confirmCashJob._id, "complete", cashCollectedCheck);
          }
        }}
        onCancel={() => setConfirmCashJob(null)}
      />

      <section className="role-hero technician-hero">
        <div>
          <span>{isOnlineToday ? "ONLINE TODAY" : "OFF DUTY"}</span>
          <h2>
            {stats.activeJobs}{" "}
            {stats.activeJobs === 1 ? "job" : "jobs"} assigned
          </h2>
          <p>
            {data?.profile?.city
              ? `Serving ${data.profile.city}`
              : "Manage your assigned visits"}
          </p>
        </div>
        <button
          type="button"
          onClick={toggleTodayAvailability}
          disabled={togglingAvail}
        >
          <i
            style={{
              background: isOnlineToday ? "var(--lime)" : "#ff8d7a",
            }}
          />{" "}
          {isOnlineToday ? "Available" : "Off duty"}
        </button>
      </section>

      <section className="metric-grid">
        <Metric
          value={`₹${stats.totalEarnings}`}
          label="Total earnings"
          change="Completed"
          icon="wallet"
        />
        <Metric
          value={String(stats.activeJobs)}
          label="Active jobs"
          change="In queue"
          icon="tools"
        />
        <Metric
          value={String(stats.completedJobs)}
          label="Completed"
          change="All time"
          icon="check"
        />
        <Metric
          value={String(data?.profile?.skills?.length || 0)}
          label="Skills"
          change="Verified"
          icon="star"
        />
      </section>

      <section className="section">
        <div className="section-title">
          <div>
            <span className="kicker">UP NEXT</span>
            <h3>
              {nextJob
                ? `${nextJob.date} · ${nextJob.time || "Scheduled"}`
                : "No active jobs"}
            </h3>
          </div>
          {nextJob && (
            <span className="distance">₹{nextJob.price}</span>
          )}
        </div>

        {nextJob ? (
          <article className="job-card">
            <div className="job-map">
              <div className="route-line" />
              <span className="pin one" />
              <span className="pin two" />
              <div className="map-label">
                {nextJob.technicianAction === "accepted"
                  ? "Accepted"
                  : "Action needed"}
              </div>
            </div>
            <div className="job-content">
              <div className="booking-top">
                <div className="appliance-icon">
                  <Icon name="tools" />
                </div>
                <div>
                  <b>{nextJob.serviceName}</b>
                  <small>
                    #{nextJob._id.slice(-6).toUpperCase()} · ₹{nextJob.price} ·{" "}
                    {nextJob.paymentMethod.toUpperCase()}
                  </small>
                </div>
                <StatusPill tone={statusToTone(nextJob.status)}>
                  {formatBookingStatus(nextJob.status)}
                </StatusPill>
              </div>

              <div className="customer-address">
                <div className="tech-avatar">
                  {getInitials(
                    typeof nextJob.user === "object" ? nextJob.user?.name : "CU"
                  )}
                </div>
                <div>
                  <b>
                    {typeof nextJob.user === "object"
                      ? nextJob.user?.name || "Customer"
                      : "Customer"}
                  </b>
                  <small>{nextJob.location}</small>
                </div>
                {typeof nextJob.user === "object" && nextJob.user?.phone && (
                  <a
                    href={`tel:${nextJob.user.phone}`}
                    aria-label="Call customer"
                    className="round-call-link"
                  >
                    <Icon name="phone" size={18} />
                  </a>
                )}
              </div>

              <div className="action-row-inline" style={{ marginBottom: 10 }}>
                {nextJob.address?.googleMapsLink && (
                  <a
                    href={nextJob.address.googleMapsLink}
                    target="_blank"
                    rel="noreferrer"
                    className="secondary-pill-btn"
                  >
                    <Icon name="location" size={14} /> Open in Maps
                  </a>
                )}
                <button
                  type="button"
                  className="secondary-pill-btn"
                  onClick={() => {
                    navigator.clipboard?.writeText(nextJob.location);
                    onNotify("Customer address copied!");
                  }}
                >
                  Copy address
                </button>
              </div>

              <JobActionButtons
                job={nextJob}
                busyId={busyId}
                confirmRejectId={confirmRejectId}
                onAskReject={setConfirmRejectId}
                onCancelReject={() => setConfirmRejectId(null)}
                onAction={handleAction}
              />
            </div>
          </article>
        ) : (
          <div className="empty-mini">
            You have no pending or assigned jobs right now.
          </div>
        )}
      </section>

      {activeJobs.length > 1 && (
        <section className="section">
          <div className="section-title">
            <div>
              <span className="kicker">QUEUE</span>
              <h3>More assigned jobs</h3>
            </div>
          </div>
          {activeJobs.slice(1).map((job) => (
            <article
              key={job._id}
              className="booking-card"
              style={{ padding: 13 }}
            >
              <div className="booking-top">
                <div className="appliance-icon">
                  <Icon name="tools" />
                </div>
                <div>
                  <b>{job.serviceName}</b>
                  <small>
                    {job.date} {job.time || ""} · {job.location}
                  </small>
                </div>
                <StatusPill tone={statusToTone(job.status)}>
                  {formatBookingStatus(job.status)}
                </StatusPill>
              </div>
              <JobActionButtons
                job={job}
                busyId={busyId}
                confirmRejectId={confirmRejectId}
                onAskReject={setConfirmRejectId}
                onCancelReject={() => setConfirmRejectId(null)}
                onAction={handleAction}
              />
            </article>
          ))}
        </section>
      )}
    </>
  );
}

export function TechnicianJobsWorkspace({
  data,
  onRefresh,
  onNotify,
}: {
  data: TechnicianDashboardData | null;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [subTab, setSubTab] = useState<"active" | "history" | "skills">("active");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRejectId, setConfirmRejectId] = useState<string | null>(null);
  const [confirmCashJob, setConfirmCashJob] = useState<BookingItem | null>(null);
  const [cashCollectedCheck, setCashCollectedCheck] = useState(true);
  const [skillsText, setSkillsText] = useState(
    (data?.profile?.skills || []).join(", ")
  );
  const [availability, setAvailability] = useState<Record<string, boolean>>(
    data?.profile?.availability || {}
  );
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    setSkillsText((data?.profile?.skills || []).join(", "));
    setAvailability(data?.profile?.availability || {});
  }, [data]);

  const activeJobs = data?.assignedJobs || [];
  const historyJobs = data?.historyJobs || [];

  const handleAction = async (
    bookingId: string,
    action: "accept" | "reject" | "complete",
    cashCollected?: boolean
  ) => {
    if (action === "complete" && cashCollected === undefined) {
      const targetJob = activeJobs.find((j) => j._id === bookingId);
      if (targetJob && targetJob.paymentMethod === "cash" && targetJob.paymentStatus !== "paid") {
        setCashCollectedCheck(true);
        setConfirmCashJob(targetJob);
        return;
      }
    }
    try {
      setBusyId(bookingId);
      setConfirmRejectId(null);
      setConfirmCashJob(null);
      await updateTechnicianBookingAction(bookingId, action, cashCollected);
      await onRefresh();
      onNotify(
        action === "complete"
          ? cashCollected
            ? "Job marked completed & cash collected!"
            : "Job marked completed!"
          : action === "accept"
          ? "Job accepted!"
          : "Job declined and returned to queue."
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not update this job.",
        true
      );
    } finally {
      setBusyId(null);
    }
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
      onNotify("Specialties and weekly schedule saved!");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not save preferences.",
        true
      );
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <section className="page-section workspace-page">
      <div className="page-heading">
        <span className="kicker">TECHNICIAN WORKSPACE</span>
        <h2>Jobs & schedule.</h2>
        <p>Accept or complete bookings, review history, and manage your availability.</p>
      </div>

      <CashCollectionDialog
        job={confirmCashJob}
        checked={cashCollectedCheck}
        busy={Boolean(confirmCashJob && busyId === confirmCashJob._id)}
        onToggle={setCashCollectedCheck}
        onConfirm={() => {
          if (confirmCashJob) {
            void handleAction(confirmCashJob._id, "complete", cashCollectedCheck);
          }
        }}
        onCancel={() => setConfirmCashJob(null)}
      />

      <div className="segmented">
        <button
          type="button"
          className={subTab === "active" ? "active" : ""}
          onClick={() => setSubTab("active")}
        >
          Active ({activeJobs.length})
        </button>
        <button
          type="button"
          className={subTab === "history" ? "active" : ""}
          onClick={() => setSubTab("history")}
        >
          History ({historyJobs.length})
        </button>
        <button
          type="button"
          className={subTab === "skills" ? "active" : ""}
          onClick={() => setSubTab("skills")}
        >
          Skills & Days
        </button>
      </div>

      {subTab === "active" &&
        (activeJobs.length === 0 ? (
          <EmptyState
            icon="tools"
            title="No active assigned jobs"
            description="New bookings assigned to you by dispatch will appear here."
          />
        ) : (
          activeJobs.map((job) => (
            <article
              className="booking-card"
              style={{ padding: 13 }}
              key={job._id}
            >
              <div className="booking-top">
                <div className="appliance-icon">
                  <Icon name="tools" />
                </div>
                <div>
                  <b>{job.serviceName}</b>
                  <small>
                    {typeof job.user === "object" ? job.user?.name : "Customer"} ·{" "}
                    {job.date} {job.time || ""}
                  </small>
                  <small>{job.location}</small>
                </div>
                <StatusPill tone={statusToTone(job.status)}>
                  {formatBookingStatus(job.status)}
                </StatusPill>
              </div>
              <JobActionButtons
                job={job}
                busyId={busyId}
                confirmRejectId={confirmRejectId}
                onAskReject={setConfirmRejectId}
                onCancelReject={() => setConfirmRejectId(null)}
                onAction={handleAction}
              />
            </article>
          ))
        ))}

      {subTab === "history" &&
        (historyJobs.length === 0 ? (
          <EmptyState
            icon="calendar"
            title="No job history yet"
            description="Completed or cancelled technician visits will be archived here."
          />
        ) : (
          <div className="data-list">
            {historyJobs.map((job) => (
              <div className="data-row" key={job._id}>
                <div>
                  <small>
                    #{job._id.slice(-6).toUpperCase()} · {job.date}
                  </small>
                  <b>
                    {job.serviceName} ·{" "}
                    {typeof job.user === "object" ? job.user?.name : ""}
                  </b>
                  <span>{job.location}</span>
                </div>
                <StatusPill tone={statusToTone(job.status)}>
                  {formatBookingStatus(job.status)}
                </StatusPill>
                <strong style={{ fontSize: 12 }}>₹{job.price}</strong>
              </div>
            ))}
          </div>
        ))}

      {subTab === "skills" && (
        <form className="inline-form-card" onSubmit={savePreferences}>
          <h3>Service specialties</h3>
          <div className="skill-chip-grid" role="group" aria-label="Quick specialty toggles">
            {SPECIALTY_SUGGESTIONS.map((item) => {
              const active = skillsText
                .split(",")
                .map((s) => s.trim().toLowerCase())
                .includes(item.toLowerCase());
              return (
                <button
                  type="button"
                  key={item}
                  className={active ? "active" : ""}
                  onClick={() => toggleSuggestedSkill(item)}
                >
                  {active ? "✓ " : "+ "}
                  {item}
                </button>
              );
            })}
          </div>
          <label htmlFor="tech-skills-input">
            Your service specialties (separated by commas)
            <input
              id="tech-skills-input"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="e.g. AC Repair, Fridge, Geyser"
            />
          </label>

          <h3 style={{ marginTop: 8 }}>Weekly availability</h3>
          <div className="filter-chips" style={{ flexWrap: "wrap" }}>
            {WEEKDAYS.map((day) => {
              const active = Boolean(availability[day]);
              return (
                <button
                  type="button"
                  key={day}
                  className={active ? "active" : ""}
                  onClick={() =>
                    setAvailability((prev) => ({
                      ...prev,
                      [day]: !prev[day],
                    }))
                  }
                >
                  {day.slice(0, 3).toUpperCase()} · {active ? "On" : "Off"}
                </button>
              );
            })}
          </div>
          <button
            type="submit"
            className="primary-pill-btn"
            disabled={savingPrefs}
          >
            {savingPrefs ? "Saving preferences..." : "Save specialties & schedule"}
          </button>
        </form>
      )}
    </section>
  );
}

export function TechnicianEarningsPage({
  data,
}: {
  data: TechnicianDashboardData | null;
}) {
  const completedJobs = (data?.historyJobs || []).filter(
    (j) => j.status === "completed"
  );
  const total = data?.stats?.totalEarnings || 0;
  const recentJobs = completedJobs.slice(0, 7).reverse();
  const maxEarned = Math.max(1, ...recentJobs.map((j) => j.price || 0));
  const chartHeights =
    recentJobs.length > 0
      ? recentJobs.map((j) =>
          Math.max(18, Math.round(((j.price || 0) / maxEarned) * 100))
        )
      : [14, 14, 14, 14, 14, 14, 14];

  return (
    <section className="page-section finance-page">
      <div className="page-heading">
        <span className="kicker">YOUR MONEY</span>
        <h2>Earnings &amp; payouts.</h2>
        <p>Summary of your completed ServiGo visits.</p>
      </div>

      <article className="earnings-card">
        <span>TOTAL COMPLETED EARNINGS</span>
        <h3>₹{total.toLocaleString("en-IN")}</h3>
        <p>{completedJobs.length} completed services</p>
        <div className="mini-bars" aria-hidden="true">
          {chartHeights.map((height, index) => (
            <i key={index} style={{ height: `${height}%` }} />
          ))}
        </div>
      </article>

      <div className="payout-stats">
        <div>
          <span>₹{total.toLocaleString("en-IN")}</span>
          <small>Gross earnings</small>
        </div>
        <div>
          <span>{completedJobs.length}</span>
          <small>Completed jobs</small>
        </div>
        <div>
          <span>{data?.stats?.activeJobs || 0}</span>
          <small>Upcoming jobs</small>
        </div>
      </div>

      <div className="section-title workspace-title">
        <div>
          <span className="kicker">TRANSACTIONS</span>
          <h3>Completed jobs</h3>
        </div>
      </div>

      {completedJobs.length === 0 ? (
        <EmptyState
          icon="wallet"
          title="No completed job payouts yet"
          description="Finish assigned visits to see earnings and payment methods here."
        />
      ) : (
        <div className="data-list">
          {completedJobs.map((job) => (
            <div className="transaction-row" key={job._id}>
              <span className="credit">
                <Icon name="tools" size={17} />
              </span>
              <div>
                <b>{job.serviceName}</b>
                <small>
                  {job.date} · {job.paymentMethod.toUpperCase()}
                </small>
              </div>
              <strong className="positive">+ ₹{job.price}</strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
