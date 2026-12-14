import { useState } from "react";
import { Icon } from "../../components/Icons";
import { ConfirmDialog } from "../../components/ui";
import type { AuthUser } from "../../types";
import { getInitials } from "../../utils/catalog";
import { BUSINESS_CONFIG } from "../../config/business";
import { AdminPageHeader } from "../components/AdminShell";
import type { AdminRoute } from "../types";

interface AccountScreenProps {
  user: AuthUser | null;
  roleLabel?: string;
  accessLabel?: string;
  portalLabel?: string;
  unreadNotifications: number;
  onOpenNotifications: () => void;
  onNavigate: (route: AdminRoute) => void;
  onLogout: () => void;
}

const PREF_KEY = "servigo_admin_notif_prefs";

export function AccountScreen({
  user,
  roleLabel = "Administrator",
  accessLabel = "Full Operations Admin",
  portalLabel = "Admin Workspace",
  unreadNotifications,
  onOpenNotifications,
  onNavigate,
  onLogout,
}: AccountScreenProps) {
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [prefs, setPrefs] = useState<{ bookings: boolean; tickets: boolean; sound: boolean }>(() => {
    try {
      const raw = localStorage.getItem(PREF_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // default below
    }
    return { bookings: true, tickets: true, sound: false };
  });

  const togglePref = (key: "bookings" | "tickets" | "sound") => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div className="adm-screen">
      <AdminPageHeader
        title="Account & Settings"
        description={`${roleLabel} identity, alert preferences, operations helpline, and session controls.`}
      />

      <div className="adm-grid-2">
        <section className="adm-panel-card">
          <div className="adm-tech-card-head">
            <span className="adm-user-avatar">{getInitials(user?.name || roleLabel)}</span>
            <div className="adm-tech-card-copy">
              <h4>{user?.name || roleLabel}</h4>
              <small>{user?.email || "No email set"}</small>
            </div>
            <span className="adm-status-pill st-completed">{roleLabel}</span>
          </div>

          <div className="adm-kv-list">
            <div className="adm-kv-row">
              <span>Role access</span>
              <b>{accessLabel}</b>
            </div>
            <div className="adm-kv-row">
              <span>Phone</span>
              <span className="tnum">{user?.phone || "—"}</span>
            </div>
          </div>

          <div className="adm-form-actions">
            <button
              type="button"
              className="adm-danger-btn"
              onClick={() => setConfirmSignOut(true)}
            >
              Sign out of ServiGo
            </button>
          </div>
        </section>

        <section className="adm-panel-card">
          <div className="adm-panel-head">
            <div>
              <h3>Notifications &amp; alerts</h3>
              <p>Unread operational notifications: {unreadNotifications}</p>
            </div>
            <button
              type="button"
              className="adm-secondary-btn"
              onClick={onOpenNotifications}
            >
              Open inbox
            </button>
          </div>

          <div className="adm-pref-list">
            <label className="adm-pref-row">
              <span>New booking alerts</span>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.bookings}
                className={`adm-switch ${prefs.bookings ? "is-on" : ""}`}
                onClick={() => togglePref("bookings")}
              >
                <span />
              </button>
            </label>
            <label className="adm-pref-row">
              <span>Urgent support ticket alerts</span>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.tickets}
                className={`adm-switch ${prefs.tickets ? "is-on" : ""}`}
                onClick={() => togglePref("tickets")}
              >
                <span />
              </button>
            </label>
            <label className="adm-pref-row">
              <span>Desktop sound cues</span>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.sound}
                className={`adm-switch ${prefs.sound ? "is-on" : ""}`}
                onClick={() => togglePref("sound")}
              >
                <span />
              </button>
            </label>
          </div>
          <small className="adm-muted-sm">
            Notification sound &amp; alert toggles are saved on this browser.
          </small>
        </section>

        <section className="adm-panel-card">
          <div className="adm-panel-head">
            <div>
              <h3>Operations helpline</h3>
              <p>Direct escalation desk for dispatch &amp; field technicians</p>
            </div>
          </div>
          <div className="adm-cat-actions">
            <a href={`tel:${BUSINESS_CONFIG.helplineTel}`} className="adm-secondary-btn">
              <Icon name="phone" size={15} />
              <span>Call {BUSINESS_CONFIG.helplineDisplay}</span>
            </a>
            <button
              type="button"
              className="adm-primary-btn"
              onClick={() => onNavigate("tickets")}
            >
              <Icon name="ticket" size={15} />
              <span>Go to Support Tickets</span>
            </button>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirmSignOut}
        title={`Sign out of ${portalLabel}?`}
        message="You will return to the portal login screen."
        confirmLabel="Sign out"
        danger
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={() => {
          setConfirmSignOut(false);
          onLogout();
        }}
      />
    </div>
  );
}
