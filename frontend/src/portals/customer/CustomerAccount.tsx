import { useState } from "react";
import { Icon } from "../../components/Icons";
import { ConfirmDialog, EmptyState } from "../../components/ui";
import type { AuthUser, SavedAddress } from "../../types";
import { getInitials } from "../../utils/catalog";
import { getSavedAddresses, saveAddressesList } from "../../utils/session";

const SOUND_PREF_KEY = "servigo-notif-sound";

interface CustomerAccountProps {
  user: AuthUser;
  unreadNotifications: number;
  onOpenNotifications: () => void;
  onOpenSupport: () => void;
  onLogout: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function CustomerAccount({
  user,
  unreadNotifications,
  onOpenNotifications,
  onOpenSupport,
  onLogout,
  onNotify,
}: CustomerAccountProps) {
  const [addresses, setAddresses] = useState<SavedAddress[]>(() => getSavedAddresses());
  const [addingAddr, setAddingAddr] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(
    () => localStorage.getItem(SOUND_PREF_KEY) === "true"
  );

  const [label, setLabel] = useState("Home");
  const [fullName, setFullName] = useState(user.name || "");
  const [phone, setPhone] = useState(user.phone || "");
  const [line1, setLine1] = useState("");
  const [city, setCity] = useState("Godda");
  const [stateName, setStateName] = useState("Jharkhand");
  const [pincode, setPincode] = useState("814133");

  const persistAddrs = (next: SavedAddress[]) => {
    saveAddressesList(next);
    setAddresses(next);
  };

  const handleAddAddress = (e: React.FormEvent) => {
    e.preventDefault();
    if (!line1.trim() || !/^\d{6}$/.test(pincode.trim())) {
      onNotify("Enter a valid street address and 6-digit pincode.", true);
      return;
    }
    const created: SavedAddress = {
      id: `addr-${Date.now()}`,
      label: label.trim() || "Home",
      fullName: fullName.trim() || user.name,
      phone: phone.trim() || user.phone || "",
      addressLine1: line1.trim(),
      city: city.trim() || "Godda",
      state: stateName.trim() || "Jharkhand",
      pincode: pincode.trim(),
      isDefault: addresses.length === 0,
    };
    persistAddrs([created, ...addresses]);
    setLine1("");
    setAddingAddr(false);
    onNotify("Address saved.");
  };

  const handleSetDefault = (id: string) => {
    persistAddrs(addresses.map((a) => ({ ...a, isDefault: a.id === id })));
    onNotify("Default address updated.");
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    localStorage.setItem(SOUND_PREF_KEY, next ? "true" : "false");
    onNotify(next ? "Soft alert sound enabled." : "Alert sound muted.");
  };

  return (
    <section aria-label="Customer account">
      {/* Profile Hero Card */}
      <article className="cust-card">
        <div className="cust-section-head">
          <div className="cust-top-actions">
            <span className="cust-brand-mark">{getInitials(user.name)}</span>
            <div>
              <h2>{user.name}</h2>
              <small className="cust-tnum">
                {user.email} {user.phone ? `· ${user.phone}` : ""}
              </small>
            </div>
          </div>
          <button
            type="button"
            className="cust-btn cust-btn-secondary"
            onClick={onOpenNotifications}
          >
            <Icon name="bell" size={16} /> Notifications ({unreadNotifications})
          </button>
        </div>
      </article>

      <div className="cust-section cust-grid-2">
        {/* Saved Addresses */}
        <article className="cust-card">
          <div className="cust-section-head">
            <div>
              <h3>Saved addresses</h3>
              <p>Pre-filled automatically when you book a technician</p>
            </div>
            <button
              type="button"
              className="cust-btn cust-btn-secondary"
              onClick={() => setAddingAddr((v) => !v)}
            >
              {addingAddr ? "Cancel" : "+ Add"}
            </button>
          </div>

          {addingAddr && (
            <form className="cust-form-grid" onSubmit={handleAddAddress}>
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
                Save address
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
                <div className="cust-card" key={addr.id}>
                  <div className="cust-section-head">
                    <b>
                      {addr.label} {addr.isDefault ? "· Default" : ""}
                    </b>
                    <div className="cust-chip-row">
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

        {/* Preferences & Session */}
        <article className="cust-card">
          <h3>Preferences &amp; safety</h3>
          <div className="cust-card">
            <div className="cust-section-head">
              <div>
                <b>Live update alert tone</b>
                <p>Soft sound chime on incoming booking updates (off by default)</p>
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

          <div className="cust-card">
            <b>Payments</b>
            <p>UPI Instant Pay, Card, and Cash on Visit are supported at checkout.</p>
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
          message="You can add it back anytime."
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
          message="Your saved booking drafts and addresses stay ready on this device."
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
