import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icons";

export interface ThemedSelectOption {
  value: string;
  label: string;
  meta?: string;
  disabled?: boolean;
}

interface ThemedSelectProps {
  id?: string;
  label?: string;
  ariaLabel?: string;
  value: string;
  options: ThemedSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

function useIsMobileSelect(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 767px)").matches : false
  );
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(max-width: 767px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return isMobile;
}

export function ThemedSelect({
  id,
  label,
  ariaLabel,
  value,
  options,
  placeholder = "Select...",
  disabled = false,
  onChange,
}: ThemedSelectProps) {
  const autoId = useId();
  const controlId = id || autoId;
  const listId = `${controlId}-listbox`;
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const typeBufferRef = useRef("");
  const typeTimerRef = useRef<number | null>(null);
  const isMobileSheet = useIsMobileSelect();

  const selectedOption = options.find((o) => o.value === value) || options[0] || null;

  const closeAndFocusTrigger = useCallback(() => {
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const pickOption = useCallback(
    (opt: ThemedSelectOption) => {
      if (opt.disabled) return;
      onChange(opt.value);
      closeAndFocusTrigger();
    },
    [onChange, closeAndFocusTrigger]
  );

  useEffect(() => {
    if (!open) return;

    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        wrapRef.current &&
        !wrapRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeAndFocusTrigger();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => Math.min(options.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Home") {
        e.preventDefault();
        setActiveIdx(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setActiveIdx(Math.max(0, options.length - 1));
      } else if (e.key === "Enter" && options[activeIdx] && !options[activeIdx].disabled) {
        e.preventDefault();
        pickOption(options[activeIdx]);
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        typeBufferRef.current = `${typeBufferRef.current}${e.key.toLowerCase()}`;
        if (typeTimerRef.current) window.clearTimeout(typeTimerRef.current);
        typeTimerRef.current = window.setTimeout(() => {
          typeBufferRef.current = "";
        }, 500);
        const matchIdx = options.findIndex(
          (o) => !o.disabled && o.label.toLowerCase().startsWith(typeBufferRef.current)
        );
        if (matchIdx >= 0) setActiveIdx(matchIdx);
      }
    };

    const onResize = () => setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      if (typeTimerRef.current) window.clearTimeout(typeTimerRef.current);
    };
  }, [open, options, activeIdx, closeAndFocusTrigger, pickOption]);

  const toggleOpen = () => {
    if (disabled) return;
    if (!open) {
      const idx = Math.max(
        0,
        options.findIndex((o) => o.value === value)
      );
      setActiveIdx(idx);
    }
    setOpen((v) => !v);
  };

  const menuNode = open ? (
    <div
      ref={menuRef}
      className="sg-select-backdrop"
      role="presentation"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) closeAndFocusTrigger();
      }}
    >
      <div className="sg-select-menu" role="dialog" aria-label={ariaLabel || label || "Choose option"}>
        <div className="sg-select-sheet-bar">
          <span className="sg-select-sheet-handle" />
          <div className="sg-select-sheet-head">
            <b>{ariaLabel || label || "Choose option"}</b>
            <button
              type="button"
              className="sg-select-close"
              onClick={closeAndFocusTrigger}
              aria-label="Close options"
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        </div>
        <ul id={listId} className="sg-select-list" role="listbox">
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            return (
              <li key={`${opt.value}-${idx}`}>
                <button
                  id={`${listId}-opt-${idx}`}
                  type="button"
                  role="option"
                  disabled={opt.disabled}
                  aria-selected={isSelected}
                  className={`sg-select-opt ${idx === activeIdx ? "is-active" : ""} ${
                    isSelected ? "is-selected" : ""
                  }`}
                  onClick={() => pickOption(opt)}
                >
                  <span className="sg-select-opt-copy">
                    <b>{opt.label}</b>
                    {opt.meta && <small className="cust-tnum">{opt.meta}</small>}
                  </span>
                  {isSelected && <Icon name="check" size={15} />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  ) : null;

  return (
    <div
      ref={wrapRef}
      className="sg-select-wrap"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        ref={triggerRef}
        id={controlId}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || label}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && options[activeIdx] ? `${listId}-opt-${activeIdx}` : undefined}
        aria-expanded={open}
        className={`sg-select-btn ${open ? "is-open" : ""}`}
        onClick={toggleOpen}
      >
        <span className="sg-select-value">
          <span className="sg-select-val-label">{selectedOption?.label ?? placeholder}</span>
          {selectedOption?.meta && (
            <span className="sg-select-val-meta cust-tnum">{selectedOption.meta}</span>
          )}
        </span>
        <span className="sg-select-chevron" aria-hidden="true">
          <Icon name="chevron" size={15} />
        </span>
      </button>

      {open &&
        (isMobileSheet && typeof document !== "undefined"
          ? createPortal(menuNode, document.body)
          : menuNode)}
    </div>
  );
}
