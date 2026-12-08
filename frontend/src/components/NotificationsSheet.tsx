import { useId } from "react";
import { markNotificationRead } from "../services/api";
import type { NotificationItem } from "../types";
import { Icon } from "./Icons";
import { NativeDialog } from "./NativeDialog";

interface NotificationsSheetProps {
  open: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
  onUpdated: (items: NotificationItem[]) => void;
  onNotify?: (msg: string, isError?: boolean) => void;
}

export default function NotificationsSheet({
  open,
  notifications,
  onClose,
  onUpdated,
  onNotify,
}: NotificationsSheetProps) {
  const titleId = useId();

  const handleMarkRead = async (id: string) => {
    try {
      await markNotificationRead(id);
      onUpdated(
        notifications.map((n) => (n._id === id ? { ...n, isRead: true } : n))
      );
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : "Could not update notification",
        true
      );
    }
  };

  return (
    <NativeDialog open={open} onClose={onClose} labelledBy={titleId}>
      <div className="sheet account-detail-sheet">
        <div className="sheet-handle" />
        <div className="account-sheet-head">
          <button type="button" onClick={onClose} aria-label="Close notifications">
            <Icon name="back" />
          </button>
          <div>
            <span className="kicker">LIVE UPDATES</span>
            <h2 id={titleId}>Notifications</h2>
          </div>
          <span className="secure-mark">
            <Icon name="bell" size={16} />
          </span>
        </div>
        <div className="account-sheet-body">
          {notifications.length === 0 ? (
            <div className="empty-mini">
              No notifications yet. Booking & assignment updates appear here.
            </div>
          ) : (
            notifications.map((item) => (
              <article
                key={item._id}
                className={`notification-sheet-item ${item.isRead ? "" : "unread"}`}
              >
                <span className="appliance-icon" style={{ width: 34, height: 34 }}>
                  <Icon name={item.type === "job" ? "tools" : "bell"} size={16} />
                </span>
                <div>
                  <b>{item.title}</b>
                  <p>{item.message}</p>
                  <small>
                    {new Date(item.createdAt).toLocaleString()}
                  </small>
                </div>
                {!item.isRead && (
                  <button
                    type="button"
                    className="secondary-pill-btn"
                    onClick={() => handleMarkRead(item._id)}
                  >
                    Mark read
                  </button>
                )}
              </article>
            ))
          )}
        </div>
      </div>
    </NativeDialog>
  );
}
