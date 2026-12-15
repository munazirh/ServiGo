import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icons";

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: "md" | "lg";
  dirty?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  size = "md",
  dirty = false,
  children,
  footer,
}: DrawerProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const dragStartYRef = useRef<number | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const dirtyRef = useRef(dirty);
  const confirmDiscardRef = useRef(confirmDiscard);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    dirtyRef.current = dirty;
    confirmDiscardRef.current = confirmDiscard;
    onCloseRef.current = onClose;
  });

  const attemptClose = useCallback(() => {
    if (dirtyRef.current && !confirmDiscardRef.current) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onCloseRef.current();
  }, []);

  useEffect(() => {
    if (!open) {
      setConfirmDiscard(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const panel = panelRef.current;
    const focusFirst = window.requestAnimationFrame(() => {
      if (!panel) return;
      const focusables = panel.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        panel.focus();
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        attemptClose();
        return;
      }
      if (e.key === "Tab" && panel) {
        const focusables = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      window.cancelAnimationFrame(focusFirst);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevOverflow;
      if (previousFocusRef.current?.isConnected && previousFocusRef.current?.focus) {
        previousFocusRef.current.focus();
      }
    };
  }, [open, attemptClose]);

  if (!open) return null;

  return (
    <div
      className="adm-drawer-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) attemptClose();
      }}
    >
      <aside
        ref={panelRef}
        className={`adm-drawer-panel adm-drawer-${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div
          className="adm-drawer-handle"
          aria-hidden="true"
          onTouchStart={(e) => {
            dragStartYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchEnd={(e) => {
            const startY = dragStartYRef.current;
            const endY = e.changedTouches[0]?.clientY;
            dragStartYRef.current = null;
            if (startY !== null && endY !== undefined && endY - startY > 72) {
              attemptClose();
            }
          }}
        >
          <span />
        </div>

        <header className="adm-drawer-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            type="button"
            className="adm-icon-btn"
            aria-label={`Close ${title}`}
            onClick={attemptClose}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        {confirmDiscard && (
          <div className="adm-dirty-guard" role="alert">
            <span>You have unsaved changes. Discard and close?</span>
            <div className="adm-dirty-guard-actions">
              <button
                type="button"
                className="adm-mini-btn"
                onClick={() => setConfirmDiscard(false)}
              >
                Keep editing
              </button>
              <button
                type="button"
                className="adm-danger-ghost-btn"
                onClick={() => {
                  setConfirmDiscard(false);
                  onClose();
                }}
              >
                Discard
              </button>
            </div>
          </div>
        )}

        <div className="adm-drawer-body">{children}</div>
        {footer && <footer className="adm-drawer-foot">{footer}</footer>}
      </aside>
    </div>
  );
}
