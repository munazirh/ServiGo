import { useId, useState } from "react";
import {
  updateTechnicianAvailability,
  updateTechnicianSkills,
} from "../services/api";
import type { AuthUser, Role, SavedAddress, TechnicianDashboardData } from "../types";
import { getInitials } from "../utils/catalog";
import { getSavedAddresses, saveAddressesList } from "../utils/session";
import { Icon, StatusPill } from "./Icons";
import { NativeDialog } from "./NativeDialog";
import { ConfirmDialog, EmptyState } from "./ui";

type AccountPanel =
  | "personal"
  | "work"
  | "payments"
  | "notifications"
  | "help";

function AccountDetailSheet({
  panel,
  role,
  user,
  techData,
  onRefreshTech,
  onOpenNotifications,
  onOpenSupport,
  onClose,
  onNotify,
}: {
  panel: AccountPanel;
  role: Role;
  user: AuthUser | null;
  techData?: TechnicianDashboardData | null;
  onRefreshTech?: () => Promise<void> | void;
  onOpenNotifications: () => void;
  onOpenSupport: () => void;
  onClose: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const titleId = useId();
  const [addresses, setAddresses] = useState<SavedAddress[]>(() =>
    getSavedAddresses()
  );
  const [newAddr, setNewAddr] = useState({
    label: "Home",
    fullName: user?.name || "",
    phone: "",
    addressLine1: "",
    city: "Godda",
    state: "Jharkhand",
    pincode: "814133",
  });
  const [showAddAddr, setShowAddAddr] = useState(false);
  const [confirmDeleteAddrId, setConfirmDeleteAddrId] = useState<string | null>(null);

  const [skillsText, setSkillsText] = useState(
    (techData?.profile?.skills || []).join(", ")
  );
  const [saving, setSaving] = useState(false);

  const title = {
    personal: "Account information",
    work: role === "technician" ? "Skills & profile" : "Saved addresses",
    payments: "Billing & payments",
    notifications: "Notification center",
    help: "Help center",
  }[panel];

  const handleAddAddress = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = newAddr.phone.replace(/\D/g, "").slice(-10);
    if (!newAddr.addressLine1.trim() || digits.length !== 10) {
      onNotify("Address line and 10-digit phone are required.", true);
      return;
    }
    const next: SavedAddress[] = [
      ...addresses,
      {
        id: String(Date.now()),
        label: newAddr.label,
        fullName: newAddr.fullName || user?.name || "Customer",
        phone: `+91${digits}`,
        addressLine1: newAddr.addressLine1.trim(),
        city: newAddr.city.trim(),
        state: newAddr.state.trim(),
        pincode: newAddr.pincode.trim(),
        isDefault: addresses.length === 0,
      },
    ];
    setAddresses(next);
    saveAddressesList(next);
    setShowAddAddr(false);
    setNewAddr({
      label: "Home",
      fullName: user?.name || "",
      phone: "",
      addressLine1: "",
      city: "Godda",
      state: "Jharkhand",
      pincode: "814133",
    });
    onNotify("Address saved!");
  };

  const handleSaveTechSkills = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const skills = skillsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await updateTechnicianSkills(skills);
      await onRefreshTech?.();
      onNotify("Skills updated!");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not update skills",
        true
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <NativeDialog open onClose={onClose} labelledBy={titleId}>
      <div className="sheet account-detail-sheet">
        <div className="sheet-handle" />
        <div className="account-sheet-head">
          <button type="button" onClick={onClose} aria-label="Back">
            <Icon name="back" />
          </button>
          <div>
            <span className="kicker">ACCOUNT SETTINGS</span>
            <h2 id={titleId}>{title}</h2>
          </div>
          <span className="secure-mark">
            <Icon name="shield" size={16} />
          </span>
        </div>

        <div className="account-sheet-body">
          {panel === "personal" && (
            <>
              <div className="profile-photo-edit">
                <div className="large-avatar">
                  {getInitials(user?.name || role)}
                </div>
                <div>
                  <b>{user?.name || "ServiGo User"}</b>
                  <small>{user?.email}</small>
                  <small>Role: {role.toUpperCase()}</small>
                </div>
              </div>
              <div className="settings-form">
                <label>
                  Full name
                  <input value={user?.name || ""} readOnly />
                </label>
                <label>
                  Email address
                  <input value={user?.email || ""} readOnly />
                </label>
                {(user?.phone || techData?.profile?.phone) && (
                  <label>
                    Registered phone
                    <input
                      value={user?.phone || techData?.profile?.phone || ""}
                      readOnly
                    />
                  </label>
                )}
              </div>
            </>
          )}

          {panel === "work" && role === "technician" && (
            <>
              <div className="verification-banner">
                <Icon name="shield" />
                <div>
                  <b>Profile verified</b>
                  <small>
                    City: {techData?.profile?.city || "Not set"} ·{" "}
                    {techData?.profile?.skills?.length || 0} active skills
                  </small>
                </div>
              </div>

              <form
                className="inline-form-card"
                style={{ marginTop: 14 }}
                onSubmit={handleSaveTechSkills}
              >
                <h4>Update your skills</h4>
                <input
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                  placeholder="AC Repair, Fridge, Geyser"
                />
                <button
                  type="submit"
                  className="primary-pill-btn"
                  disabled={saving}
                >
                  {saving ? "Saving..." : "Save skills"}
                </button>
              </form>
            </>
          )}

          {panel === "work" && role !== "technician" && (
            <>
              <div className="settings-title">
                <div>
                  <span className="kicker">SERVICE LOCATIONS</span>
                  <h3>Your saved addresses</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddAddr(!showAddAddr)}
                >
                  {showAddAddr ? "Cancel" : "+ Add new"}
                </button>
              </div>

              {showAddAddr && (
                <form className="inline-form-card" onSubmit={handleAddAddress}>
                  <div className="inline-form-grid">
                    <label>
                      Label
                      <select
                        value={newAddr.label}
                        onChange={(e) =>
                          setNewAddr((p) => ({ ...p, label: e.target.value }))
                        }
                      >
                        <option value="Home">Home</option>
                        <option value="Office">Office</option>
                        <option value="Other">Other</option>
                      </select>
                    </label>
                    <label>
                      10-digit phone *
                      <input
                        value={newAddr.phone}
                        onChange={(e) =>
                          setNewAddr((p) => ({
                            ...p,
                            phone: e.target.value.replace(/\D/g, "").slice(0, 10),
                          }))
                        }
                        required
                      />
                    </label>
                  </div>
                  <label>
                    Street / House / Colony *
                    <input
                      value={newAddr.addressLine1}
                      onChange={(e) =>
                        setNewAddr((p) => ({ ...p, addressLine1: e.target.value }))
                      }
                      required
                    />
                  </label>
                  <div className="inline-form-grid">
                    <label>
                      City
                      <input
                        value={newAddr.city}
                        onChange={(e) =>
                          setNewAddr((p) => ({ ...p, city: e.target.value }))
                        }
                      />
                    </label>
                    <label>
                      Pincode
                      <input
                        value={newAddr.pincode}
                        onChange={(e) =>
                          setNewAddr((p) => ({ ...p, pincode: e.target.value }))
                        }
                      />
                    </label>
                  </div>
                  <button type="submit" className="primary-pill-btn">
                    Save address
                  </button>
                </form>
              )}

              {addresses.length === 0 ? (
                <EmptyState
                  icon="location"
                  title="No saved addresses yet"
                  description="Add one for faster one-tap booking."
                  action={
                    <button
                      type="button"
                      className="primary-pill-btn"
                      onClick={() => setShowAddAddr(true)}
                    >
                      + Add address
                    </button>
                  }
                />
              ) : (
                addresses.map((addr) => (
                  <div
                    className={`address-card ${addr.isDefault ? "primary" : ""}`}
                    key={addr.id}
                  >
                    <span>
                      <Icon name="home" />
                    </span>
                    <div>
                      <div>
                        <b>{addr.label}</b>
                        {addr.isDefault && <em>DEFAULT</em>}
                      </div>
                      <p>
                        {addr.addressLine1}, {addr.city}, {addr.state}{" "}
                        {addr.pincode}
                      </p>
                      <small>
                        {addr.fullName} · {addr.phone}
                      </small>
                      <div>
                        {!addr.isDefault && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = addresses.map((a) => ({
                                ...a,
                                isDefault: a.id === addr.id,
                              }));
                              setAddresses(next);
                              saveAddressesList(next);
                            }}
                          >
                            Make default
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAddrId(addr.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {panel === "payments" && (
            <>
              <div className="saved-payment primary">
                <span className="upi-mark">UPI</span>
                <div>
                  <b>ServiGo UPI Checkout</b>
                  <small>7970503756@upi · Instant QR supported</small>
                </div>
                <StatusPill>Active</StatusPill>
              </div>
              <div className="saved-payment">
                <span className="card-mark">CASH</span>
                <div>
                  <b>Pay After Service</b>
                  <small>Pay technician upon completion</small>
                </div>
                <StatusPill tone="blue">Enabled</StatusPill>
              </div>
            </>
          )}

          {panel === "notifications" && (
            <div className="empty-mini">
              <p>View and manage all booking & job alerts from the notifications sheet.</p>
              <button
                type="button"
                className="primary-pill-btn"
                onClick={() => {
                  onClose();
                  onOpenNotifications();
                }}
              >
                Open notifications
              </button>
            </div>
          )}

          {panel === "help" && (
            <div className="help-hero">
              <span>
                <Icon name="headset" />
              </span>
              <h3>How can we help?</h3>
              <p>Our care team is available Monday–Saturday, 9 AM–8 PM.</p>
              <div>
                <a
                  href="tel:+917970503756"
                  className="secondary-pill-btn"
                  style={{ textDecoration: "none" }}
                >
                  <Icon name="phone" size={14} /> Call support
                </a>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSupport();
                  }}
                >
                  <Icon name="ticket" size={14} /> Raise ticket
                </button>
              </div>
            </div>
          )}

          {confirmDeleteAddrId && (
            <ConfirmDialog
              open={true}
              title="Delete saved address?"
              message="This address will be removed from your saved booking locations."
              confirmLabel="Delete address"
              danger
              onCancel={() => setConfirmDeleteAddrId(null)}
              onConfirm={() => {
                const next = addresses.filter((a) => a.id !== confirmDeleteAddrId);
                setAddresses(next);
                saveAddressesList(next);
                setConfirmDeleteAddrId(null);
              }}
            />
          )}
        </div>
      </div>
    </NativeDialog>
  );
}

export default function ProfilePage({
  role,
  user,
  techData,
  onRefreshTech,
  onOpenNotifications,
  onOpenSupport,
  onLogout,
  onNotify,
}: {
  role: Role;
  user: AuthUser | null;
  techData?: TechnicianDashboardData | null;
  onRefreshTech?: () => Promise<void> | void;
  onOpenNotifications: () => void;
  onOpenSupport: () => void;
  onLogout: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const [panel, setPanel] = useState<AccountPanel | null>(null);
  const [toggling, setToggling] = useState(false);

  const todayKey = new Date()
    .toLocaleDateString("en-US", { weekday: "long" })
    .toLowerCase();
  const availability = techData?.profile?.availability || {};
  const isAvailable = availability[todayKey] ?? true;

  const toggleAvailability = async () => {
    try {
      setToggling(true);
      await updateTechnicianAvailability({
        ...availability,
        [todayKey]: !isAvailable,
      });
      await onRefreshTech?.();
      onNotify("Availability updated.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Could not update availability",
        true
      );
    } finally {
      setToggling(false);
    }
  };

  return (
    <section className="page-section profile-page">
      <div className="profile-identity">
        <div className="large-avatar">
          {getInitials(user?.name || role)}
          <span>
            <Icon name="check" size={11} />
          </span>
        </div>
        <h2>{user?.name || "ServiGo Member"}</h2>
        <p>
          {role.charAt(0).toUpperCase() + role.slice(1)} account · {user?.email}
        </p>
        <button type="button" onClick={() => setPanel("personal")}>
          View profile
        </button>
      </div>

      {role === "technician" && (
        <div className="availability-row">
          <div>
            <b>Accepting new jobs today</b>
            <small>Toggle your dispatch visibility for {todayKey}</small>
          </div>
          <button
            type="button"
            aria-label="Toggle availability"
            className={isAvailable ? "on" : ""}
            disabled={toggling}
            onClick={toggleAvailability}
          >
            <i />
          </button>
        </div>
      )}

      <div className="profile-menu">
        {(
          role === "admin"
            ? ([
                ["personal", "Personal information", "Name, email and account details", "user"],
                ["notifications", "Notifications", "Booking, ticket and alert updates", "bell"],
                ["help", "Operations helpline", "Support phone and escalation tickets", "headset"],
              ] as const)
            : ([
                ["personal", "Personal information", "Name, email and role details", "user"],
                [
                  "work",
                  role === "technician" ? "Skills & profile" : "Saved addresses",
                  role === "technician"
                    ? "Manage your service skills"
                    : "Home, office and booking addresses",
                  role === "technician" ? "shield" : "location",
                ],
                [
                  "payments",
                  "Payments & billing",
                  "UPI QR and cash payment options",
                  "wallet",
                ],
                [
                  "notifications",
                  "Notifications",
                  "Booking, job and status updates",
                  "bell",
                ],
                [
                  "help",
                  "Help center",
                  "Call helpline or raise support ticket",
                  "headset",
                ],
              ] as const)
        ).map(([key, title, detail, icon]) => (
          <button type="button" key={key} onClick={() => setPanel(key)}>
            <span>
              <Icon name={icon} />
            </span>
            <div>
              <b>{title}</b>
              <small>{detail}</small>
            </div>
            <Icon name="chevron" size={16} />
          </button>
        ))}
      </div>

      <button type="button" className="logout-button" onClick={onLogout}>
        Sign out of ServiGo
      </button>
      <p className="version">ServiGo · Verified Home Care</p>

      {panel && (
        <AccountDetailSheet
          panel={panel}
          role={role}
          user={user}
          techData={techData}
          onRefreshTech={onRefreshTech}
          onOpenNotifications={onOpenNotifications}
          onOpenSupport={onOpenSupport}
          onClose={() => setPanel(null)}
          onNotify={onNotify}
        />
      )}
    </section>
  );
}
