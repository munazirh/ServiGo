import { useId } from "react";
import { Icon, type IconName } from "../Icons";
import { GearLoader } from "../loading";
import { NativeDialog } from "../NativeDialog";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "lime";
type ButtonSize = "sm" | "md" | "lg";

function Button({
  variant = "primary",
  size = "md",
  loading = false,
  block = false,
  className = "",
  children,
  disabled,
  type = "button",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  block?: boolean;
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`ui-btn ui-btn-${variant} ui-btn-${size} ${block ? "ui-btn-block" : ""} ${className}`}
      {...rest}
    >
      {loading && (
        <GearLoader
          size="sm"
          inline
          tone={variant === "primary" || variant === "danger" ? "dark" : "auto"}
        />
      )}
      {children}
    </button>
  );
}

export function EmptyState({
  icon = "tools",
  title,
  description,
  action,
}: {
  icon?: IconName;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="ui-state-box">
      <div className="ui-state-icon" aria-hidden="true">
        <Icon name={icon} size={22} />
      </div>
      <h4>{title}</h4>
      <p>{description}</p>
      {action && <div style={{ marginTop: 6 }}>{action}</div>}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  const titleId = useId();
  return (
    <NativeDialog open={open} onClose={onCancel} labelledBy={titleId} className="center-modal">
      <div className="ui-confirm-sheet">
        <h3 id={titleId}>{title}</h3>
        {message && <p>{message}</p>}
        {children}
        <div className="ui-confirm-actions">
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            loading={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </NativeDialog>
  );
}
