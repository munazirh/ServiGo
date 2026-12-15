import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icons";
import { GearLoader } from "../../components/loading";
import { ConfirmDialog } from "../../components/ui";
import {
  createAdminProvider,
  fetchProviderDocumentUrl,
  updateProviderApproval,
  updateUserBlockStatus,
  uploadAdminPrivateDocument,
} from "../../shared/services/api";
import type { AuthUser, BookingItem } from "../../types";
import { CATEGORY_PRESETS, getInitials } from "../../utils/catalog";
import { AdminPageHeader } from "../components/AdminShell";
import { Drawer } from "../components/Drawer";
import { PhoneInput } from "../../components/PhoneInput";
import { BUSINESS_CONFIG } from "../../config/business";
import { COPY } from "../../copy";
import { validateStrongPasswordClient } from "../../utils/passwordPolicy";
import {
  NumberInput,
  SearchField,
  TextInput,
} from "../components/FormControls";
import type { AdminNavParams } from "../types";
import { copyTextToClipboard, formatINRFull } from "../utils/format";

interface TechniciansScreenProps {
  providers: AuthUser[];
  bookings: BookingItem[];
  params: AdminNavParams;
  actionSeq?: number;
  onConsumeAction?: () => void;
  readOnly?: boolean;
  onRefresh: () => Promise<void> | void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type TechTab = "all" | "approved" | "pending" | "suspended";

function getTechId(t: AuthUser): string {
  return t._id || t.id || t.email;
}

function getTechStatus(t: AuthUser): Exclude<TechTab, "all"> {
  if (t.isBlocked) return "suspended";
  if (t.isApproved === false) return "pending";
  return "approved";
}

function maskId(val?: string): string {
  if (!val) return "Not uploaded";
  const clean = val.replace(/\s+/g, "");
  if (clean.length <= 4) return "••••";
  return `•••• •••• ${clean.slice(-4)}`;
}

export function TechniciansScreen({
  providers,
  bookings,
  params,
  actionSeq = 0,
  onConsumeAction,
  readOnly = false,
  onRefresh,
  onNotify,
}: TechniciansScreenProps) {
  const [tab, setTab] = useState<TechTab>(
    (params.status as TechTab) || "all"
  );
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [search, setSearch] = useState(params.search || "");
  const [selectedTechId, setSelectedTechId] = useState<string | null>(
    params.id || null
  );
  const [wizardOpen, setWizardOpen] = useState(params.action === "new");
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [busy, setBusy] = useState(false);

  const [confirmAction, setConfirmAction] = useState<{
    tech: AuthUser;
    kind: "pause" | "suspend" | "reactivate";
  } | null>(null);

  // Multi-step verify & add form state
  const [wName, setWName] = useState("");
  const [wPhone, setWPhone] = useState("");
  const [wEmail, setWEmail] = useState("");
  const [wPassword, setWPassword] = useState("");
  const [wCity, setWCity] = useState(BUSINESS_CONFIG.city);
  const [wExp, setWExp] = useState("2");
  const [wSkills, setWSkills] = useState<string[]>(["ac"]);
  const [wAadhaar, setWAadhaar] = useState("");
  const [wPan, setWPan] = useState("");
  const [wIdUrl, setWIdUrl] = useState("");
  const [wCertUrl, setWCertUrl] = useState("");
  const [wIdPublicId, setWIdPublicId] = useState("");
  const [wCertPublicId, setWCertPublicId] = useState("");
  const [uploadingDoc, setUploadingDoc] = useState<"id_proof" | "certificate" | null>(null);
  const [wNotes, setWNotes] = useState("");
  const [wVerified, setWVerified] = useState(true);
  const [wizardError, setWizardError] = useState("");

  useEffect(() => {
    if (params.status && ["all", "approved", "pending", "suspended"].includes(params.status)) {
      setTab(params.status as TechTab);
    }
  }, [params.status]);

  useEffect(() => {
    if (params.id) setSelectedTechId(params.id);
  }, [params.id]);

  useEffect(() => {
    if (params.search !== undefined) setSearch(params.search);
  }, [params.search]);

  useEffect(() => {
    if (params.action === "new" && !readOnly) {
      openWizard();
      onConsumeAction?.();
    }
  }, [params.action, actionSeq, readOnly, onConsumeAction]);

  // Compute live performance stats per technician
  const techStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { jobsDone: number; activeJobs: number; earnings: number; ratings: number[] }
    >();
    bookings.forEach((b) => {
      const tid = b.technician?._id;
      if (!tid) return;
      const cur = map.get(tid) || {
        jobsDone: 0,
        activeJobs: 0,
        earnings: 0,
        ratings: [],
      };
      if (b.status === "completed") {
        cur.jobsDone += 1;
        cur.earnings += Number(b.price || 0);
      } else if (b.status === "assigned") {
        cur.activeJobs += 1;
      }
      if (typeof b.rating === "number" && b.rating > 0) {
        cur.ratings.push(b.rating);
      }
      map.set(tid, cur);
    });
    return map;
  }, [bookings]);

  const counts = useMemo(
    () => ({
      all: providers.length,
      approved: providers.filter((p) => getTechStatus(p) === "approved").length,
      pending: providers.filter((p) => getTechStatus(p) === "pending").length,
      suspended: providers.filter((p) => getTechStatus(p) === "suspended").length,
    }),
    [providers]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return providers.filter((t) => {
      if (tab !== "all" && getTechStatus(t) !== tab) return false;
      if (!q) return true;
      const hay = [
        t.name,
        t.phone || "",
        t.email,
        t.technicianProfile?.city || "",
        (t.technicianProfile?.skills || []).join(" "),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [providers, tab, search]);

  const drawerTech = useMemo(
    () => providers.find((p) => getTechId(p) === selectedTechId) || null,
    [providers, selectedTechId]
  );

  function openWizard() {
    setWizardStep(1);
    setWName("");
    setWPhone("");
    setWEmail("");
    setWPassword("");
    setWCity("Godda");
    setWExp("2");
    setWSkills(["ac"]);
    setWAadhaar("");
    setWPan("");
    setWIdUrl("");
    setWCertUrl("");
    setWIdPublicId("");
    setWCertPublicId("");
    setWNotes("");
    setWVerified(true);
    setWizardError("");
    setWizardOpen(true);
  }

  const validateStep = (step: 1 | 2 | 3): boolean => {
    setWizardError("");
    if (step === 1) {
      if (!wName.trim() || !wPhone.trim() || !wEmail.trim()) {
        setWizardError("Name, phone, and email are required.");
        return false;
      }
      const pwError = validateStrongPasswordClient(wPassword, {
        email: wEmail,
        phone: wPhone,
      });
      if (pwError) {
        setWizardError(pwError);
        return false;
      }
    } else if (step === 2) {
      if (!wCity.trim() || wSkills.length === 0) {
        setWizardError("Select a service city and at least one skill.");
        return false;
      }
    } else if (step === 3) {
      if (wAadhaar.replace(/\s+/g, "").length < 8) {
        setWizardError("Enter valid government ID / Aadhaar reference.");
        return false;
      }
    }
    return true;
  };

  const handleCreateTech = async () => {
    setBusy(true);
    setWizardError("");
    try {
      await createAdminProvider({
        name: wName.trim(),
        email: wEmail.trim(),
        phone: wPhone.trim(),
        password: wPassword,
        skills: wSkills,
        city: wCity.trim(),
        experienceYears: Number(wExp) || 1,
        aadhaarNumber: wAadhaar.trim(),
        panNumber: wPan.trim() || undefined,
        idProofPublicId: wIdPublicId || undefined,
        skillCertificatePublicId: wCertPublicId || undefined,
        idProofUrl: wIdUrl.trim() || undefined,
        skillCertificateUrl: wCertUrl.trim() || undefined,
        documentsVerified: wVerified,
        verificationNotes: wNotes.trim() || undefined,
      });
      onNotify("Verified technician onboarded successfully.");
      setWizardOpen(false);
      await onRefresh();
    } catch (err) {
      setWizardError(
        err instanceof Error ? err.message : "Failed to onboard technician"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (tech: AuthUser) => {
    setBusy(true);
    try {
      await updateProviderApproval(getTechId(tech), true);
      onNotify(`Approved ${tech.name}.`);
      await onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Approval failed",
        true
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmExec = async () => {
    if (!confirmAction) return;
    const { tech, kind } = confirmAction;
    const tid = getTechId(tech);
    setBusy(true);
    try {
      if (kind === "pause") {
        await updateProviderApproval(tid, false);
        onNotify(`Moved ${tech.name} to pending approval.`);
      } else if (kind === "suspend") {
        await updateUserBlockStatus(tid, true);
        onNotify(`Suspended technician ${tech.name}.`);
      } else {
        await updateUserBlockStatus(tid, false);
        onNotify(`Reactivated technician ${tech.name}.`);
      }
      setConfirmAction(null);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Action failed", true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Technicians Roster"
        description={
          readOnly
            ? "Inspect technician skills, availability, city coverage, and job load."
            : "Verify documents, inspect live job workload & earnings, or onboard certified technicians."
        }
        actions={
          !readOnly ? (
            <button type="button" className="adm-primary-btn" onClick={openWizard}>
              <Icon name="plus" size={15} />
              <span>Verify &amp; add technician</span>
            </button>
          ) : undefined
        }
      />

      <section className="adm-toolbar-card">
        <div className="adm-view-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "cards"}
            className={viewMode === "cards" ? "is-active" : ""}
            onClick={() => setViewMode("cards")}
          >
            Cards
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "table"}
            className={viewMode === "table" ? "is-active" : ""}
            onClick={() => setViewMode("table")}
          >
            Table
          </button>
        </div>

        <div className="adm-toolbar-filters">
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Search name, city, skill, phone..."
            ariaLabel="Search technicians"
          />
        </div>

        <div className="adm-status-chips">
          {(["all", "approved", "pending", "suspended"] as TechTab[]).map((t) => (
            <button
              key={t}
              type="button"
              className={`adm-filter-chip ${tab === t ? "is-active" : ""}`}
              onClick={() => setTab(t)}
            >
              <span>
                {t === "all"
                  ? "All"
                  : t === "approved"
                    ? "Approved"
                    : t === "pending"
                      ? "Pending"
                      : "Suspended"}
              </span>
              <strong className="tnum">{counts[t]}</strong>
            </button>
          ))}
        </div>
      </section>

      {filtered.length === 0 ? (
        <section className="adm-panel-card">
          <div className="adm-panel-empty">
            No technicians match this filter.
          </div>
        </section>
      ) : viewMode === "cards" ? (
        <div className="adm-tech-grid">
          {filtered.map((tech) => {
            const tid = getTechId(tech);
            const st = getTechStatus(tech);
            const stats = techStatsMap.get(tid) || {
              jobsDone: 0,
              activeJobs: 0,
              earnings: 0,
              ratings: [],
            };
            const avgRating = stats.ratings.length
              ? (
                  stats.ratings.reduce((a, b) => a + b, 0) / stats.ratings.length
                ).toFixed(1)
              : "New";
            return (
              <article className="adm-panel-card" key={tid}>
                <div className="adm-tech-card-head">
                  <span className="adm-user-avatar">{getInitials(tech.name)}</span>
                  <div className="adm-tech-card-copy">
                    <h4>{tech.name}</h4>
                    <small>
                      {tech.technicianProfile?.city || "City unset"} ·{" "}
                      {tech.technicianProfile?.experienceYears || 1} yrs exp
                    </small>
                  </div>
                  <span className={`adm-status-pill st-${st === "approved" ? "completed" : st === "pending" ? "pending" : "cancelled"}`}>
                    {st}
                  </span>
                </div>

                <div className="adm-skill-pills">
                  {(tech.technicianProfile?.skills || ["General"]).slice(0, 4).map((sk) => (
                    <span key={sk} className="adm-chip-subtle">
                      {sk}
                    </span>
                  ))}
                </div>

                <div className="adm-tech-metrics tnum">
                  <div>
                    <small>Jobs done</small>
                    <b>{stats.jobsDone}</b>
                  </div>
                  <div>
                    <small>Rating</small>
                    <b>{avgRating}</b>
                  </div>
                  <div>
                    <small>Earnings</small>
                    <b>{formatINRFull(stats.earnings)}</b>
                  </div>
                </div>

                <div className="adm-cat-actions">
                  <button
                    type="button"
                    className="adm-secondary-btn"
                    onClick={() => setSelectedTechId(tid)}
                  >
                    Open profile &amp; docs
                  </button>
                  {st === "pending" && (
                    <button
                      type="button"
                      className="adm-primary-btn"
                      disabled={busy}
                      onClick={() => handleApprove(tech)}
                    >
                      Approve
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <section className="adm-table-card has-mobile-cards">
          <div className="adm-table-scroll">
            <table className="adm-data-table tnum">
              <thead>
                <tr>
                  <th>Technician</th>
                  <th>City &amp; Exp</th>
                  <th>Skills</th>
                  <th>Jobs</th>
                  <th>Earnings</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((tech) => {
                  const tid = getTechId(tech);
                  const st = getTechStatus(tech);
                  const stats = techStatsMap.get(tid) || {
                    jobsDone: 0,
                    activeJobs: 0,
                    earnings: 0,
                    ratings: [],
                  };
                  return (
                    <tr key={tid} onClick={() => setSelectedTechId(tid)}>
                      <td>
                        <div className="adm-cell-main">
                          <b>{tech.name}</b>
                          <small className="tnum">{tech.phone || tech.email}</small>
                        </div>
                      </td>
                      <td>
                        {tech.technicianProfile?.city || "—"} (
                        {tech.technicianProfile?.experienceYears || 1}y)
                      </td>
                      <td>{(tech.technicianProfile?.skills || []).join(", ") || "—"}</td>
                      <td>{stats.jobsDone}</td>
                      <td>{formatINRFull(stats.earnings)}</td>
                      <td>
                        <span
                          className={`adm-status-pill st-${
                            st === "approved"
                              ? "completed"
                              : st === "pending"
                                ? "pending"
                                : "cancelled"
                          }`}
                        >
                          {st}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="adm-mobile-cards">
            {filtered.map((tech) => {
              const tid = getTechId(tech);
              const st = getTechStatus(tech);
              const stats = techStatsMap.get(tid) || {
                jobsDone: 0,
                activeJobs: 0,
                earnings: 0,
                ratings: [],
              };
              return (
                <article
                  key={tid}
                  className="adm-mobile-card"
                  onClick={() => setSelectedTechId(tid)}
                >
                  <div className="adm-mc-top">
                    <b>{tech.name}</b>
                    <span
                      className={`adm-status-pill st-${
                        st === "approved"
                          ? "completed"
                          : st === "pending"
                            ? "pending"
                            : "cancelled"
                      }`}
                    >
                      {st}
                    </span>
                  </div>
                  <div className="adm-mc-meta tnum">
                    <span>{tech.phone || tech.email}</span>
                    <span>
                      {tech.technicianProfile?.city || "—"} ({tech.technicianProfile?.experienceYears || 1}y)
                    </span>
                  </div>
                  <div className="adm-mc-foot tnum">
                    <span>
                      {stats.jobsDone} jobs · {formatINRFull(stats.earnings)}
                    </span>
                    <button
                      type="button"
                      className="adm-mini-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTechId(tid);
                      }}
                    >
                      Inspect
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Technician Profile Drawer */}
      <Drawer
        open={Boolean(drawerTech)}
        onClose={() => setSelectedTechId(null)}
        title={drawerTech?.name || "Technician profile"}
        subtitle={drawerTech?.technicianProfile?.city || "Service provider"}
        size="lg"
        footer={
          drawerTech && !readOnly && (
            <>
              {getTechStatus(drawerTech) === "pending" && (
                <button
                  type="button"
                  className="adm-primary-btn"
                  disabled={busy}
                  onClick={() => handleApprove(drawerTech)}
                >
                  Approve technician
                </button>
              )}
              {getTechStatus(drawerTech) === "approved" && (
                <button
                  type="button"
                  className="adm-secondary-btn"
                  onClick={() =>
                    setConfirmAction({ tech: drawerTech, kind: "pause" })
                  }
                >
                  Pause approval
                </button>
              )}
              {drawerTech.isBlocked ? (
                <button
                  type="button"
                  className="adm-primary-btn"
                  onClick={() =>
                    setConfirmAction({ tech: drawerTech, kind: "reactivate" })
                  }
                >
                  Reactivate
                </button>
              ) : (
                <button
                  type="button"
                  className="adm-danger-btn"
                  onClick={() =>
                    setConfirmAction({ tech: drawerTech, kind: "suspend" })
                  }
                >
                  Suspend
                </button>
              )}
            </>
          )
        }
      >
        {drawerTech && (() => {
          const tid = getTechId(drawerTech);
          const stats = techStatsMap.get(tid) || {
            jobsDone: 0,
            activeJobs: 0,
            earnings: 0,
            ratings: [],
          };
          const avgRating = stats.ratings.length
            ? (
                stats.ratings.reduce((a, b) => a + b, 0) / stats.ratings.length
              ).toFixed(1)
            : "No ratings yet";
          const tp = drawerTech.technicianProfile;
          return (
            <div className="adm-drawer-stack">
              <div className="adm-detail-block">
                <h4>Contact &amp; roster performance</h4>
                <div className="adm-kv-list">
                  <div className="adm-kv-row">
                    <span>Phone</span>
                    <div className="adm-copy-row">
                      <span className="tnum">
                        {drawerTech.phone || "No phone"}
                      </span>
                      {drawerTech.phone && (
                        <button
                          type="button"
                          className="adm-mini-btn"
                          onClick={async () => {
                            await copyTextToClipboard(drawerTech.phone || "");
                            onNotify("Phone copied.");
                          }}
                        >
                          Copy
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="adm-kv-row">
                    <span>Email</span>
                    <span>{drawerTech.email}</span>
                  </div>
                  <div className="adm-kv-row">
                    <span>Experience</span>
                    <span>{tp?.experienceYears || 1} years</span>
                  </div>
                  <div className="adm-kv-row">
                    <span>Jobs &amp; earnings</span>
                    <span className="tnum">
                      {stats.jobsDone} done · {stats.activeJobs} active ·{" "}
                      {formatINRFull(stats.earnings)}
                    </span>
                  </div>
                  <div className="adm-kv-row">
                    <span>Rating</span>
                    <span>{avgRating}</span>
                  </div>
                </div>
              </div>

              <div className="adm-detail-block">
                <h4>Skills &amp; availability</h4>
                <div className="adm-skill-pills">
                  {(tp?.skills || ["General"]).map((sk) => (
                    <span key={sk} className="adm-chip-subtle">
                      {sk}
                    </span>
                  ))}
                </div>
                <div className="adm-avail-list">
                  {Object.entries(tp?.availability || {}).length === 0 ? (
                    <small className="adm-muted-sm">
                      Standard weekly availability active.
                    </small>
                  ) : (
                    Object.entries(tp?.availability || {}).map(([day, on]) => (
                      <span
                        key={day}
                        className={`adm-status-pill ${on ? "st-completed" : "st-pending"}`}
                      >
                        {day}: {on ? "Open" : "Off"}
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div className="adm-detail-block">
                <h4>KYC &amp; verification documents</h4>
                <div className="adm-kv-list">
                  <div className="adm-kv-row">
                    <span>ID Reference</span>
                    <span className="tnum">{maskId(tp?.aadhaarNumber)}</span>
                  </div>
                  <div className="adm-kv-row">
                    <span>Secondary ID</span>
                    <span className="tnum">{maskId(tp?.panNumber)}</span>
                  </div>
                  <div className="adm-kv-row">
                    <span>Document check</span>
                    <span>
                      {tp?.documentsVerified ? "Verified" : "Pending review"}
                    </span>
                  </div>
                  {tp?.verificationNotes && (
                    <div className="adm-kv-row">
                      <span>Notes</span>
                      <span>{tp.verificationNotes}</span>
                    </div>
                  )}
                </div>

                <div className="adm-doc-previews">
                  {!readOnly ? (
                    <>
                      {tp?.hasIdProof || tp?.idProofUrl ? (
                        <button
                          type="button"
                          className="adm-secondary-btn"
                          onClick={async () => {
                            try {
                              const { url } = await fetchProviderDocumentUrl(tid, "idProof");
                              window.open(url, "_blank", "noopener,noreferrer");
                            } catch (err) {
                              onNotify(
                                err instanceof Error ? err.message : "Could not load ID proof link",
                                true
                              );
                            }
                          }}
                        >
                          View ID proof (signed)
                        </button>
                      ) : (
                        <div className="adm-doc-missing">No ID proof uploaded</div>
                      )}
                      {tp?.hasSkillCertificate || tp?.skillCertificateUrl ? (
                        <button
                          type="button"
                          className="adm-secondary-btn"
                          onClick={async () => {
                            try {
                              const { url } = await fetchProviderDocumentUrl(tid, "certificate");
                              window.open(url, "_blank", "noopener,noreferrer");
                            } catch (err) {
                              onNotify(
                                err instanceof Error ? err.message : "Could not load certificate link",
                                true
                              );
                            }
                          }}
                        >
                          View skill certificate (signed)
                        </button>
                      ) : (
                        <div className="adm-doc-missing">No skill certificate uploaded</div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="adm-doc-missing">
                        {tp?.hasIdProof || tp?.idProofUrl
                          ? "ID proof uploaded (admin-only signed view)"
                          : "No ID proof uploaded"}
                      </div>
                      <div className="adm-doc-missing">
                        {tp?.hasSkillCertificate || tp?.skillCertificateUrl
                          ? "Skill certificate uploaded (admin-only signed view)"
                          : "No skill certificate uploaded"}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </Drawer>

      {/* Multi-Step Verify & Add Technician Drawer */}
      <Drawer
        open={wizardOpen}
        dirty={Boolean(wName || wPhone || wEmail || wPassword || wAadhaar)}
        onClose={() => setWizardOpen(false)}
        title="Verify & add technician"
        subtitle={`Step ${wizardStep} of 4`}
        footer={
          <>
            {wizardStep > 1 && (
              <button
                type="button"
                className="adm-secondary-btn"
                onClick={() =>
                  setWizardStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4)
                }
              >
                Back
              </button>
            )}
            <button
              type="button"
              className="adm-secondary-btn"
              onClick={() => setWizardOpen(false)}
            >
              Cancel
            </button>
            {wizardStep < 4 ? (
              <button
                type="button"
                className="adm-primary-btn"
                onClick={() => {
                  if (validateStep(wizardStep as 1 | 2 | 3)) {
                    setWizardStep((s) => (s + 1) as 1 | 2 | 3 | 4);
                  }
                }}
              >
                Continue
              </button>
            ) : (
              <button
                type="button"
                className="adm-primary-btn"
                disabled={busy}
                onClick={handleCreateTech}
              >
                {busy ? (
                  <>
                    <GearLoader size="sm" />
                    <span>Onboarding...</span>
                  </>
                ) : (
                  "Create verified technician"
                )}
              </button>
            )}
          </>
        }
      >
        <div className="adm-wizard-steps" aria-label="Onboarding steps">
          {["1. Basics", "2. Skills", "3. Documents", "4. Review"].map(
            (lbl, idx) => (
              <span
                key={lbl}
                className={`adm-wiz-pill ${
                  wizardStep === idx + 1
                    ? "is-active"
                    : wizardStep > idx + 1
                      ? "is-done"
                      : ""
                }`}
              >
                {lbl}
              </span>
            )
          )}
        </div>

        <div className="adm-form-stack">
          {wizardStep === 1 && (
            <>
              <TextInput
                label="Full name"
                required
                autoComplete="name"
                value={wName}
                onChange={(e) => setWName(e.target.value)}
                placeholder="Technician full name"
              />
              <PhoneInput
                label="Phone number"
                required
                value={wPhone}
                onChange={setWPhone}
              />
              <TextInput
                label="Email address"
                required
                type="email"
                autoComplete="email"
                value={wEmail}
                onChange={(e) => setWEmail(e.target.value)}
                placeholder={COPY.placeholders.techEmailSample}
              />
              <TextInput
                label="Initial login password"
                required
                type="password"
                minLength={8}
                autoComplete="new-password"
                value={wPassword}
                onChange={(e) => setWPassword(e.target.value)}
                placeholder={COPY.placeholders.passwordMin8}
                helperText={COPY.helpers.passwordPolicy}
              />
            </>
          )}

          {wizardStep === 2 && (
            <>
              <div className="adm-form-grid-2">
                <TextInput
                  label="Primary city"
                  required
                  value={wCity}
                  onChange={(e) => setWCity(e.target.value)}
                />
                <NumberInput
                  label="Years of experience"
                  min={0}
                  value={wExp}
                  onChange={(e) => setWExp(e.target.value)}
                />
              </div>
              <div className="adm-ctrl-field">
                <span className="adm-ctrl-label">Assigned service skills *</span>
                <div className="adm-skill-checks">
                  {CATEGORY_PRESETS.map((cat) => {
                    const checked = wSkills.includes(cat.id);
                    return (
                      <label key={cat.id} className="adm-check-pill">
                        <input
                          type="checkbox"
                          className="adm-checkbox"
                          checked={checked}
                          onChange={() =>
                            setWSkills((prev) =>
                              checked
                                ? prev.filter((x) => x !== cat.id)
                                : [...prev, cat.id]
                            )
                          }
                        />
                        <span>{cat.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {wizardStep === 3 && (
            <>
              <div className="adm-form-grid-2">
                <TextInput
                  label="Aadhaar / Gov ID number"
                  required
                  value={wAadhaar}
                  onChange={(e) => setWAadhaar(e.target.value)}
                  placeholder="ID reference"
                />
                <TextInput
                  label="PAN / Secondary ID"
                  value={wPan}
                  onChange={(e) => setWPan(e.target.value)}
                />
              </div>
              <div className="adm-ctrl-field">
                <span className="adm-ctrl-label">ID proof document (private authenticated upload)</span>
                <div className="adm-row-inline">
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    disabled={uploadingDoc !== null}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setUploadingDoc("id_proof");
                      try {
                        const res = await uploadAdminPrivateDocument(f, "id_proof");
                        setWIdPublicId(res.publicId);
                        onNotify("ID proof uploaded privately.");
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : "Upload failed", true);
                      } finally {
                        setUploadingDoc(null);
                      }
                    }}
                  />
                  {wIdPublicId && <span className="adm-chip-subtle">Private doc ready</span>}
                </div>
              </div>
              <div className="adm-ctrl-field">
                <span className="adm-ctrl-label">Skill certificate (private authenticated upload)</span>
                <div className="adm-row-inline">
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    disabled={uploadingDoc !== null}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setUploadingDoc("certificate");
                      try {
                        const res = await uploadAdminPrivateDocument(f, "certificate");
                        setWCertPublicId(res.publicId);
                        onNotify("Certificate uploaded privately.");
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : "Upload failed", true);
                      } finally {
                        setUploadingDoc(null);
                      }
                    }}
                  />
                  {wCertPublicId && <span className="adm-chip-subtle">Private doc ready</span>}
                </div>
              </div>
              <TextInput
                label="Verification notes"
                value={wNotes}
                onChange={(e) => setWNotes(e.target.value)}
                placeholder="In-person inspection verified"
              />
              <label className="adm-check-inline">
                <input
                  type="checkbox"
                  className="adm-checkbox"
                  checked={wVerified}
                  onChange={(e) => setWVerified(e.target.checked)}
                />
                <span>Mark documents verified &amp; approve account immediately</span>
              </label>
            </>
          )}

          {wizardStep === 4 && (
            <div className="adm-detail-block">
              <h4>Review before creation</h4>
              <div className="adm-kv-list">
                <div className="adm-kv-row">
                  <span>Name</span>
                  <b>{wName}</b>
                </div>
                <div className="adm-kv-row">
                  <span>Phone / Email</span>
                  <span>
                    {wPhone} · {wEmail}
                  </span>
                </div>
                <div className="adm-kv-row">
                  <span>City &amp; Exp</span>
                  <span>
                    {wCity} · {wExp} yrs
                  </span>
                </div>
                <div className="adm-kv-row">
                  <span>Skills</span>
                  <span>{wSkills.join(", ")}</span>
                </div>
                <div className="adm-kv-row">
                  <span>Immediate approval</span>
                  <span>{wVerified ? "Yes (Approved)" : "Pending review"}</span>
                </div>
              </div>
            </div>
          )}

          {wizardError && (
            <div className="adm-form-error" role="alert">
              {wizardError}
            </div>
          )}
        </div>
      </Drawer>

      {confirmAction && (
        <ConfirmDialog
          open={true}
          title={
            confirmAction.kind === "suspend"
              ? `Suspend ${confirmAction.tech.name}?`
              : confirmAction.kind === "pause"
                ? `Pause approval for ${confirmAction.tech.name}?`
                : `Reactivate ${confirmAction.tech.name}?`
          }
          message="This immediately updates the technician's dispatch eligibility and portal access."
          confirmLabel="Confirm"
          danger={confirmAction.kind !== "reactivate"}
          busy={busy}
          onCancel={() => setConfirmAction(null)}
          onConfirm={handleConfirmExec}
        />
      )}
    </div>
  );
}
