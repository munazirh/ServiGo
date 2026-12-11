import { useMemo } from "react";
import { Icon } from "../../components/Icons";
import { EmptyState } from "../../components/ui";
import type { NotificationItem } from "../../types";

interface CustomerNotificationsPanelProps {
  open: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
  onMarkRead: (id: string) => Promise<void> | void;
  onMarkAllRead: () => Promise<void> | void;
  onOpenDeepLink: (item: NotificationItem) => void;
}

function isSameLocalDay(iso: string, ref: Date): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === ref.getFullYear() &&
    d.getMonth() === ref.getMonth() &&
    d.getDate() === ref.getDate()
  );
}

export function CustomerNotificationsPanel({
  open,
  notifications,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onOpenDeepLink,
}: CustomerNotificationsPanelProps) {
  const { today, earlier, unreadCount } = useMemo(() => {
    const now = new Date();
    const t: NotificationItem[] = [];
    const e: NotificationItem[] = [];
    let unread = 0;
    for (const item of notifications) {
      if (!item.isRead) unread += 1;
      if (isSameLocalDay(item.createdAt, now)) t.push(item);
      else e.push(item);
    }
    return { today: t, earlier: e, unreadCount: unread };
  }, [notifications]);

  if (!open) return null;

  const renderGroup = (heading: string, items: NotificationItem[]) => {
    if (items.length === 0) return null;
    return (
      <div className="cust-form-grid">
        <small>{heading}</small>
        {items.map((item) => (
          <article
            key={item._id}
            className={`cust-card ${item.isRead ? "" : "is-unread"}`}
          >
            <div className="cust-section-head">
              <div>
                <b>{item.title}</b>
                <p>{item.message}</p>
                <small className="cust-tnum">
                  {new Date(item.createdAt).toLocaleString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </small>
              </div>
              <div className="cust-chip-row">
                {!item.isRead && (
                  <button
                    type="button"
                    className="cust-btn cust-btn-secondary"
                    onClick={() => void onMarkRead(item._id)}
                  >
                    Mark read
                  </button>
                )}
                <button
                  type="button"
                  className="cust-btn cust-btn-ghost"
                  onClick={() => {
                    if (!item.isRead) void onMarkRead(item._id);
                    onOpenDeepLink(item);
                    onClose();
                  }}
                >
                  Open →
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    );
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
        aria-label="Notifications"
      >
        <div className="cust-wizard-head">
          <h2>Notifications {unreadCount > 0 ? `(${unreadCount})` : ""}</h2>
          <div className="cust-chip-row">
            {unreadCount > 0 && (
              <button
                type="button"
                className="cust-btn cust-btn-secondary"
                onClick={() => void onMarkAllRead()}
              >
                Mark all read
              </button>
            )}
            <button
              type="button"
              className="cust-icon-btn"
              aria-label="Close notifications"
              onClick={onClose}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        </div>

        <div className="cust-wizard-body">
          {notifications.length === 0 ? (
            <EmptyState
              icon="bell"
              title="All caught up"
              description="Booking confirmations, technician assignments & ticket updates appear live here."
            />
          ) : (
            <>
              {renderGroup("Today", today)}
              {renderGroup("Earlier", earlier)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
