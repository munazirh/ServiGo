import { useEffect, useState } from "react";
import { Icon } from "../../components/Icons";
import { PhoneInput } from "../../components/PhoneInput";
import { ConfirmDialog, EmptyState } from "../../components/ui";
import { BUSINESS_CONFIG } from "../../config/business";
import { updateCurrentUserProfile } from "../../shared/services/api";
import type { AuthUser, SavedAddress } from "../../types";
import { getInitials } from "../../utils/catalog";
import { getSavedAddresses, saveAddressesList } from "../../utils/session";

const SOUND_PREF_KEY = "servigo-notif-sound";

interface CustomerAccountProps {
  user: AuthUser;
  onUserUpdated?: (user: AuthUser) => void;
  onOpenSupport: () => void;
  onLogout: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function CustomerAccount({
  user,
  onUserUpdated,
  onOpenSupport,
  onLogout,
  onNotify,
}: CustomerAccountProps) {
  const [addresses, setAddresses] = useState<SavedAddress[]>(() => getSavedAddresses());
  const [addingAddr, setAddingAddr] = useState(false);
  const [editingAddrId, setEditingAddrId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(
    () => localStorage.getItem(SOUND_PREF_KEY) === "true"
  );

  // Profile editor state
  const [editingProfile, setEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileName, setProfileName] = useState(user.name || "");
  const [profileEmail, setProfileEmail] = useState(user.email || "");
  const [profilePhone, setProfilePhone] = useState((user.phone || "").replace(/\D/g, "").slice(-10));
  const [profileErr, setProfileErr] = useState("");

  useEffect(() => {
    setProfileName(user.name || "");
    setProfileEmail(user.email || "");
    setProfilePhone((user.phone || "").replace(/\D/g, "").slice(-10));
  }, [user]);

  // Saved address form state
  const [label, setLabel] = useState("Home");
  const [line1, setLine1] = useState("");
  const [city, setCity] = useState(BUSINESS_CONFIG.city);
  const [stateName, setStateName] = useState(BUSINESS_CONFIG.state);
  const [pincode, setPincode] = useState(BUSINESS_CONFIG.defaultPincode);

  const persistAddrs = (next: SavedAddress[]) => {
    saveAddressesList(next);
    setAddresses(next);
  };

  const resetAddrForm = () => {
    setLabel("Home");
    setLine1("");
    setCity(BUSINESS_CONFIG.city);
    setStateName(BUSINESS_CONFIG.state);
    setPincode(BUSINESS_CONFIG.defaultPincode);
    setEditingAddrId(null);
    setAddingAddr(false);
  };

  const startEditAddress = (addr: SavedAddress) => {
    setEditingAddrId(addr.id);
    setLabel(addr.label);
    setLine1(addr.addressLine1);
    setCity(addr.city);
    setStateName(addr.state);
    setPincode(addr.pincode);
    setAddingAddr(true);
  };

  const handleSaveAddress = (e: React.FormEvent) => {
    e.preventDefault();
    if (!line1.trim() || !/^\d{6}$/.test(pincode.trim())) {
      onNotify("Enter a valid street address and 6-digit pincode.", true);
      return;
    }
    if (editingAddrId) {
      const updated = addresses.map((a) =>
        a.id === editingAddrId
          ? {
              ...a,
              label: label.trim() || "Home",
              fullName: user.name,
              phone: user.phone || "",
              addressLine1: line1.trim(),
              city: city.trim() || BUSINESS_CONFIG.city,
              state: stateName.trim() || BUSINESS_CONFIG.state,
              pincode: pincode.trim(),
            }
          : a
      );
      persistAddrs(updated);
      resetAddrForm();
      onNotify("Address updated.");
      return;
    }
    const created: SavedAddress = {
      id: `addr-${Date.now()}`,
      label: label.trim() || "Home",
      fullName: user.name,
      phone: user.phone || "",
      addressLine1: line1.trim(),
      city: city.trim() || BUSINESS_CONFIG.city,
      state: stateName.trim() || BUSINESS_CONFIG.state,
      pincode: pincode.trim(),
      isDefault: addresses.length === 0,
    };
    persistAddrs([created, ...addresses]);
    resetAddrForm();
    onNotify("Address saved.");
  };

  const handleSetDefault = (id: string) => {
    persistAddrs(addresses.map((a) => ({ ...a, isDefault: a.id === id })));
    onNotify("Default address updated.");
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileErr("");
    const cleanName = profileName.trim();
    const cleanEmail = profileEmail.trim().toLowerCase();
    const cleanPhone = profilePhone.replace(/\D/g, "").slice(-10);

    if (cleanName.length < 2) {
      setProfileErr("Enter your full name (at least 2 characters).");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setProfileErr("Enter a valid email address.");
      return;
    }
    if (cleanPhone.length !== 10) {
      setProfileErr("Enter a valid 10-digit mobile number.");
      return;
    }

    try {
      setSavingProfile(true);
      const res = await updateCurrentUserProfile({
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
      });
      onUserUpdated?.(res.user);
      setEditingProfile(false);
      onNotify("Profile updated.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not update profile.";
      setProfileErr(msg);
      onNotify(msg, true);
    } finally {
      setSavingProfile(false);
    }
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    localStorage.setItem(SOUND_PREF_KEY, next ? "true" : "false");
    onNotify(next ? "Soft alert sound enabled." : "Alert sound muted.");
  };

  return (
    <section aria-label="Customer account">
      {/* Attractive Consumer Profile Hero */}
      <article className="cust-account-hero">
        <div className="cust-account-hero-main">
          <span className="cust-account-avatar">{getInitials(user.name)}</span>
          <div className="cust-account-identity">
            <div className="cust-account-name-row">
              <h2>{user.name}</h2>
              <span className="cust-account-badge">Verified member</span>
            </div>
            <div className="cust-account-meta cust-tnum">
              <span>{user.email}</span>
              {user.phone && <span>· {user.phone}</span>}
            </div>
          </div>
        </div>
        <button
          type="button"
          className="cust-btn cust-btn-lime"
          onClick={() => {
            setProfileErr("");
            setEditingProfile((v) => !v);
          }}
        >
          {editingProfile ? "Close editor" : "Edit profile"}
        </button>
      </article>

      {/* Personal Information Editor */}
      {editingProfile && (
        <article className="cust-card cust-section">
          <div className="cust-section-head">
            <div>
              <h3>Update personal details</h3>
              <p>Keep your name, contact number, and booking receipt email up to date</p>
            </div>
          </div>
          <form className="cust-form-grid" onSubmit={(e) => void handleSaveProfile(e)}>
            <div className="cust-form-grid cust-form-grid-2">
              <div className="cust-field">
                <label htmlFor="ca-prof-name">Full name</label>
                <input
                  id="ca-prof-name"
                  className="cust-input"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  required
                />
              </div>
              <div className="cust-field">
                <label htmlFor="ca-prof-email">Email address</label>
                <input
                  id="ca-prof-email"
                  type="email"
                  className="cust-input"
                  value={profileEmail}
                  onChange={(e) => setProfileEmail(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="cust-field">
              <PhoneInput
                id="ca-prof-phone"
                label="Mobile number"
                value={profilePhone}
                onChange={setProfilePhone}
                required
              />
            </div>
            {profileErr && (
              <p className="cust-inline-err" role="alert">
                {profileErr}
              </p>
            )}
            <div className="cust-chip-row">
              <button
                type="submit"
                className="cust-btn cust-btn-primary"
                disabled={savingProfile}
              >
                {savingProfile ? "Saving..." : "Save changes"}
              </button>
              <button
                type="button"
                className="cust-btn cust-btn-secondary"
                onClick={() => setEditingProfile(false)}
                disabled={savingProfile}
              >
                Cancel
              </button>
            </div>
          </form>
        </article>
      )}

      <div className="cust-section cust-grid-2">
        {/* Saved Addresses */}
        <article className="cust-card">
          <div className="cust-section-head">
            <div>
              <h3>Saved addresses</h3>
              <p>Manage Home, Office, or family visit addresses</p>
            </div>
            <button
              type="button"
              className="cust-btn cust-btn-secondary"
              onClick={() => {
                if (addingAddr) {
                  resetAddrForm();
                } else {
                  setEditingAddrId(null);
                  setAddingAddr(true);
                }
              }}
            >
              {addingAddr ? "Cancel" : "+ Add address"}
            </button>
          </div>

          {addingAddr && (
            <form className="cust-form-grid" onSubmit={handleSaveAddress}>
              <div className="cust-form-grid cust-form-grid-2">
                <div className="cust-field">
                  <label htmlFor="ca-lbl">Label</label>
                  <input
                    id="ca-lbl"
                    className="cust-input"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                  />
                </div>
                <div className="cust-field">
                  <label htmlFor="ca-pin">Pincode</label>
                  <input
                    id="ca-pin"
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
              <div className="cust-field">
                <label htmlFor="ca-l1">House / Street / Locality</label>
                <input
                  id="ca-l1"
                  className="cust-input"
                  value={line1}
                  onChange={(e) => setLine1(e.target.value)}
                />
              </div>
              <div className="cust-form-grid cust-form-grid-2">
                <div className="cust-field">
                  <label htmlFor="ca-city">City</label>
                  <input
                    id="ca-city"
                    className="cust-input"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                  />
                </div>
                <div className="cust-field">
                  <label htmlFor="ca-state">State</label>
                  <input
                    id="ca-state"
                    className="cust-input"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                  />
                </div>
              </div>
              <button type="submit" className="cust-btn cust-btn-primary">
                {editingAddrId ? "Update address" : "Save address"}
              </button>
            </form>
          )}

          {addresses.length === 0 ? (
            <EmptyState
              icon="location"
              title="No saved addresses yet"
              description="Save Home or Office once for faster one-tap checkouts."
            />
          ) : (
            <div className="cust-form-grid">
              {addresses.map((addr) => (
                <div className="cust-addr-item" key={addr.id}>
                  <div className="cust-section-head">
                    <b>
                      {addr.label}{" "}
                      {addr.isDefault && <span className="cust-default-pill">Default</span>}
                    </b>
                    <div className="cust-chip-row">
                      <button
                        type="button"
                        className="cust-link-btn"
                        onClick={() => startEditAddress(addr)}
                      >
                        Edit
                      </button>
                      {!addr.isDefault && (
                        <button
                          type="button"
                          className="cust-link-btn"
                          onClick={() => handleSetDefault(addr.id)}
                        >
                          Make default
                        </button>
                      )}
                      <button
                        type="button"
                        className="cust-link-btn"
                        onClick={() => setDeleteId(addr.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <p>
                    {addr.addressLine1}, {addr.city}, {addr.state} -{" "}
                    <span className="cust-tnum">{addr.pincode}</span>
                  </p>
                </div>
              ))}
            </div>
          )}
        </article>

        {/* Preferences & Account Actions */}
        <article className="cust-card">
          <h3>Account details &amp; preferences</h3>
          <div className="cust-summary-card">
            <div className="cust-summary-row">
              <span>Name</span>
              <b>{user.name}</b>
            </div>
            <div className="cust-summary-row">
              <span>Email</span>
              <b className="cust-tnum">{user.email}</b>
            </div>
            <div className="cust-summary-row">
              <span>Phone</span>
              <b className="cust-tnum">{user.phone || "Not added"}</b>
            </div>
            <div className="cust-summary-row">
              <span>Service city</span>
              <b>
                {BUSINESS_CONFIG.city}, {BUSINESS_CONFIG.state}
              </b>
            </div>
          </div>

          <div className="cust-addr-item">
            <div className="cust-section-head">
              <div>
                <b>Live update chime</b>
                <p>Soft sound for incoming technician alerts</p>
              </div>
              <button
                type="button"
                className={`cust-btn ${
                  soundEnabled ? "cust-btn-primary" : "cust-btn-secondary"
                }`}
                onClick={toggleSound}
              >
                {soundEnabled ? "On" : "Off"}
              </button>
            </div>
          </div>

          <div className="cust-chip-row">
            <button
              type="button"
              className="cust-btn cust-btn-secondary"
              onClick={onOpenSupport}
            >
              <Icon name="headset" size={16} /> Help center
            </button>
            <button
              type="button"
              className="cust-btn cust-btn-danger"
              onClick={() => setConfirmLogout(true)}
            >
              Sign out
            </button>
          </div>
        </article>
      </div>

      {deleteId && (
        <ConfirmDialog
          open={Boolean(deleteId)}
          title="Remove saved address?"
          confirmLabel="Remove"
          danger
          onCancel={() => setDeleteId(null)}
          onConfirm={() => {
            persistAddrs(addresses.filter((a) => a.id !== deleteId));
            setDeleteId(null);
            onNotify("Address removed.");
          }}
        />
      )}

      {confirmLogout && (
        <ConfirmDialog
          open={confirmLogout}
          title="Sign out of ServiGo?"
          confirmLabel="Sign out"
          danger
          onCancel={() => setConfirmLogout(false)}
          onConfirm={() => {
            setConfirmLogout(false);
            onLogout();
          }}
        />
      )}
    </section>
  );
}
