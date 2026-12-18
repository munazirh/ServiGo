import { useId } from "react";
import { Icon, type IconName } from "../Icons";
import { GearLoader } from "../loading";
import { NativeDialog } from "../NativeDialog";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "lime";
export type ButtonSize = "sm" | "md" | "lg";

export function Button({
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

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

export function Badge({
  tone = "neutral",
  className = "",
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  return <span className={`ui-badge ui-badge-${tone} ${className}`}>{children}</span>;
}

export function Card({
  interactive = false,
  className = "",
  children,
}: {
  interactive?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`ui-card ${interactive ? "is-interactive" : ""} ${className}`}>
      {children}
    </div>
  );
}

export function Input({
  label,
  error,
  id,
  className = "",
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  error?: string;
}) {
  const autoId = useId();
  const fieldId = id || autoId;
  return (
    <div className={`ui-field ${className}`}>
      {label && (
        <label className="ui-field-label" htmlFor={fieldId}>
          {label}
        </label>
      )}
      <input id={fieldId} className="ui-input" {...rest} />
      {error && <span className="ui-field-error">{error}</span>}
    </div>
  );
}

export function Select({
  label,
  error,
  id,
  className = "",
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement> & {
  label?: string;
  error?: string;
}) {
  const autoId = useId();
  const fieldId = id || autoId;
  return (
    <div className={`ui-field ${className}`}>
      {label && (
        <label className="ui-field-label" htmlFor={fieldId}>
          {label}
        </label>
      )}
      <select id={fieldId} className="ui-select" {...rest}>
        {children}
      </select>
      {error && <span className="ui-field-error">{error}</span>}
    </div>
  );
}

export function Textarea({
  label,
  error,
  id,
  className = "",
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label?: string;
  error?: string;
}) {
  const autoId = useId();
  const fieldId = id || autoId;
  return (
    <div className={`ui-field ${className}`}>
      {label && (
        <label className="ui-field-label" htmlFor={fieldId}>
          {label}
        </label>
      )}
      <textarea id={fieldId} className="ui-textarea" {...rest} />
      {error && <span className="ui-field-error">{error}</span>}
    </div>
  );
}

export function Tabs({
  items,
  activeKey,
  onChange,
  ariaLabel = "View switcher",
}: {
  items: { key: string; label: string; count?: number }[];
  activeKey: string;
  onChange: (key: string) => void;
  ariaLabel?: string;
}) {
  return (
    <div className="ui-tabs" role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <button
            type="button"
            role="tab"
            aria-selected={active}
            key={item.key}
            className={`ui-tab-btn ${active ? "is-active" : ""}`}
            onClick={() => onChange(item.key)}
          >
            <span>{item.label}</span>
            {typeof item.count === "number" && item.count > 0 && (
              <Badge tone={active ? "accent" : "neutral"}>{item.count}</Badge>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface TableColumn<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  mobileCard,
  empty,
}: {
  rows: T[];
  columns: TableColumn<T>[];
  rowKey: (row: T) => string;
  mobileCard?: (row: T) => React.ReactNode;
  empty?: React.ReactNode;
}) {
  if (rows.length === 0) {
    return <>{empty || null}</>;
  }
  return (
    <>
      <div className={`ui-table-wrap ${mobileCard ? "has-mobile-cards" : ""}`}>
        <table className="ui-table">
          <thead>
            <tr>
              {columns.map((col) => (
                <th key={col.key}>{col.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((col) => (
                  <td key={col.key}>{col.render(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {mobileCard && (
        <div className="ui-table-mobile-cards">
          {rows.map((row) => (
            <div key={rowKey(row)}>{mobileCard(row)}</div>
          ))}
        </div>
      )}
    </>
  );
}

export function PageHeader({
  kicker,
  title,
  subtitle,
  action,
  breadcrumbs,
}: {
  kicker?: string;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  breadcrumbs?: { label: string; onClick?: () => void }[];
}) {
  return (
    <div className="ui-page-header">
      <div className="ui-page-header-copy">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav className="ui-breadcrumbs" aria-label="Breadcrumb">
            {breadcrumbs.map((b, idx) => (
              <span key={b.label} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                {idx > 0 && <span aria-hidden="true">/</span>}
                {b.onClick ? (
                  <button type="button" onClick={b.onClick}>
                    {b.label}
                  </button>
                ) : (
                  <span>{b.label}</span>
                )}
              </span>
            ))}
          </nav>
        )}
        {kicker && <span className="kicker">{kicker}</span>}
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action && <div>{action}</div>}
    </div>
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

export function ErrorState({
  title = "Something went wrong",
  description,
  onRetry,
}: {
  title?: string;
  description: string;
  onRetry?: () => void;
}) {
  return (
    <div className="ui-state-box is-error" role="alert">
      <div className="ui-state-icon" aria-hidden="true">
        <Icon name="shield" size={22} />
      </div>
      <h4>{title}</h4>
      <p>{description}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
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
