import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../components/Icons";

function useIsMobileSheet(): boolean {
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

export type ControlSize = "compact" | "md" | "lg";

interface FieldWrapperProps {
  id?: string;
  label?: string;
  required?: boolean;
  helperText?: string;
  error?: string;
  success?: boolean;
  children: (controlId: string) => React.ReactNode;
}

export function FormField({
  id,
  label,
  required,
  helperText,
  error,
  success,
  children,
}: FieldWrapperProps) {
  const autoId = useId();
  const controlId = id || autoId;
  return (
    <div
      className={`adm-ctrl-field ${error ? "has-error" : success ? "has-success" : ""}`}
    >
      {label && (
        <label className="adm-ctrl-label" htmlFor={controlId}>
          <span>{label}</span>
          {required && (
            <abbr className="adm-req-star" title="Required">
              *
            </abbr>
          )}
        </label>
      )}
      {children(controlId)}
      {error ? (
        <span className="adm-ctrl-error" role="alert">
          <Icon name="shield" size={13} />
          <span>{error}</span>
        </span>
      ) : helperText ? (
        <span className="adm-ctrl-help">{helperText}</span>
      ) : null}
    </div>
  );
}

interface TextInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: string;
  helperText?: string;
  error?: string;
  success?: boolean;
  controlSize?: ControlSize;
}

export function TextInput({
  id,
  label,
  required,
  helperText,
  error,
  success,
  controlSize = "md",
  className = "",
  ...rest
}: TextInputProps) {
  return (
    <FormField
      id={id}
      label={label}
      required={required}
      helperText={helperText}
      error={error}
      success={success}
    >
      {(cid) => (
        <input
          id={cid}
          required={required}
          aria-invalid={Boolean(error) || undefined}
          className={`adm-ctrl-input sz-${controlSize} ${className}`}
          {...rest}
        />
      )}
    </FormField>
  );
}

interface NumberInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "size"> {
  label?: string;
  helperText?: string;
  error?: string;
  success?: boolean;
  currencyPrefix?: string;
  decimal?: boolean;
  controlSize?: ControlSize;
}

export function NumberInput({
  id,
  label,
  required,
  helperText,
  error,
  success,
  currencyPrefix,
  decimal = false,
  controlSize = "md",
  className = "",
  ...rest
}: NumberInputProps) {
  return (
    <FormField
      id={id}
      label={label}
      required={required}
      helperText={helperText}
      error={error}
      success={success}
    >
      {(cid) => (
        <div
          className={`adm-ctrl-affix-wrap sz-${controlSize} ${error ? "has-error" : ""}`}
        >
          {currencyPrefix && (
            <span className="adm-ctrl-prefix tnum" aria-hidden="true">
              {currencyPrefix}
            </span>
          )}
          <input
            id={cid}
            type="number"
            inputMode={decimal ? "decimal" : "numeric"}
            required={required}
            aria-invalid={Boolean(error) || undefined}
            className={`adm-ctrl-input is-num adm-inner-input ${className}`}
            {...rest}
          />
        </div>
      )}
    </FormField>
  );
}

interface ParsedSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

function extractSelectOptions(children: React.ReactNode): ParsedSelectOption[] {
  const list: ParsedSelectOption[] = [];
  const walk = (nodes: React.ReactNode) => {
    Children.forEach(nodes, (child) => {
      if (!isValidElement(child)) return;
      if (child.type === Fragment) {
        walk((child.props as { children?: React.ReactNode }).children);
        return;
      }
      if (child.type === "option") {
        const props = child.props as {
          value?: string | number;
          disabled?: boolean;
          children?: React.ReactNode;
        };
        const text = Children.toArray(props.children)
          .map((c) => (typeof c === "string" || typeof c === "number" ? String(c) : ""))
          .join("");
        const val = props.value !== undefined ? String(props.value) : text;
        list.push({ value: val, label: text, disabled: props.disabled });
      }
    });
  };
  walk(children);
  return list;
}

interface SelectInputProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  label?: string;
  helperText?: string;
  error?: string;
  success?: boolean;
  controlSize?: ControlSize;
  children: React.ReactNode;
}

export function SelectInput({
  id,
  label,
  required,
  helperText,
  error,
  success,
  controlSize = "md",
  className = "",
  value,
  defaultValue,
  disabled,
  onChange,
  "aria-label": ariaLabel,
  children,
}: SelectInputProps) {
  const options = useMemo(() => extractSelectOptions(children), [children]);
  const isControlled = value !== undefined;
  const [internalVal, setInternalVal] = useState<string>(() =>
    defaultValue !== undefined ? String(defaultValue) : options[0]?.value ?? ""
  );
  const currentVal = isControlled ? String(value) : internalVal;

  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const typeBufferRef = useRef("");
  const typeTimerRef = useRef<number | null>(null);
  const isMobileSheet = useIsMobileSheet();
  const listId = useId();

  const selectedOption =
    options.find((o) => o.value === currentVal) || options[0];

  const closeAndFocusTrigger = () => {
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const pickOption = (opt: ParsedSelectOption) => {
    if (opt.disabled) return;
    if (!isControlled) setInternalVal(opt.value);
    onChange?.({
      target: { value: opt.value },
      currentTarget: { value: opt.value },
    } as unknown as React.ChangeEvent<HTMLSelectElement>);
    closeAndFocusTrigger();
  };

  useEffect(() => {
    if (!open) return;
    const idx = Math.max(
      0,
      options.findIndex((o) => o.value === currentVal)
    );
    setActiveIdx(idx);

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
      } else if (e.key === "Tab" && isMobileSheet && menuRef.current) {
        const focusables = menuRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length > 0) {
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
  }, [open, currentVal, options, activeIdx, isMobileSheet]);

  return (
    <FormField
      id={id}
      label={label}
      required={required}
      helperText={helperText}
      error={error}
      success={success}
    >
      {(cid) => (
        <div
          ref={wrapRef}
          className={`adm-select-wrap sz-${controlSize}`}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            ref={triggerRef}
            id={cid}
            type="button"
            disabled={disabled}
            aria-label={ariaLabel || label}
            aria-invalid={Boolean(error) || undefined}
            aria-haspopup="listbox"
            aria-controls={open ? listId : undefined}
            aria-activedescendant={open && options[activeIdx] ? `${listId}-opt-${activeIdx}` : undefined}
            aria-expanded={open}
            className={`adm-ctrl-select adm-select-btn ${className}`}
            onClick={() => setOpen((v) => !v)}
          >
            <span className="adm-select-value">
              {selectedOption?.label ?? "Select..."}
            </span>
            <span className="adm-select-chevron" aria-hidden="true">
              <Icon name="chevron" size={15} />
            </span>
          </button>

          {open &&
            (() => {
              const menuNode = (
                <div
                  ref={menuRef}
                  className="adm-select-backdrop"
                  role="presentation"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (e.target === e.currentTarget) setOpen(false);
                  }}
                >
                  <div
                    className="adm-select-menu"
                    role="dialog"
                    aria-label={ariaLabel || label || "Options"}
                  >
                    <div className="adm-combo-sheet-bar">
                      <span className="adm-sheet-handle" />
                      <div className="adm-combo-sheet-head">
                        <b>{ariaLabel || label || "Choose option"}</b>
                        <button
                          type="button"
                          className="adm-mini-btn"
                          onClick={() => setOpen(false)}
                          aria-label="Close options"
                        >
                          <Icon name="close" size={15} />
                        </button>
                      </div>
                    </div>
                    <ul id={listId} className="adm-combo-list" role="listbox">
                      {options.map((opt, idx) => {
                        const isSelected = opt.value === currentVal;
                        return (
                          <li key={`${opt.value}-${idx}`}>
                            <button
                              id={`${listId}-opt-${idx}`}
                              type="button"
                              role="option"
                              disabled={opt.disabled}
                              aria-selected={isSelected}
                              className={`adm-combo-opt ${
                                idx === activeIdx ? "is-active" : ""
                              } ${isSelected ? "is-selected" : ""}`}
                              onClick={() => pickOption(opt)}
                            >
                              <span className="adm-combo-opt-copy">
                                <b>{opt.label}</b>
                              </span>
                              {isSelected && <Icon name="check" size={15} />}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              );
              return isMobileSheet && typeof document !== "undefined"
                ? createPortal(menuNode, document.body)
                : menuNode;
            })()}
        </div>
      )}
    </FormField>
  );
}

interface TextareaInputProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: string;
  error?: string;
  success?: boolean;
}

export function TextareaInput({
  id,
  label,
  required,
  helperText,
  error,
  success,
  className = "",
  rows = 3,
  ...rest
}: TextareaInputProps) {
  return (
    <FormField
      id={id}
      label={label}
      required={required}
      helperText={helperText}
      error={error}
      success={success}
    >
      {(cid) => (
        <textarea
          id={cid}
          rows={rows}
          required={required}
          aria-invalid={Boolean(error) || undefined}
          className={`adm-ctrl-textarea ${className}`}
          {...rest}
        />
      )}
    </FormField>
  );
}

interface SearchFieldProps {
  value: string;
  onChange: (next: string) => void;
  onDebouncedChange?: (next: string) => void;
  debounceMs?: number;
  placeholder?: string;
  ariaLabel?: string;
  controlSize?: ControlSize;
}

export function SearchField({
  value,
  onChange,
  onDebouncedChange,
  debounceMs = 300,
  placeholder = "Search...",
  ariaLabel = "Search",
  controlSize = "md",
}: SearchFieldProps) {
  const timerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const emitChange = (next: string) => {
    onChange(next);
    if (!onDebouncedChange) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      onDebouncedChange(next);
    }, debounceMs);
  };

  return (
    <div className={`adm-search-ctrl sz-${controlSize}`}>
      <span className="adm-search-ctrl-icon" aria-hidden="true">
        <Icon name="search" size={15} />
      </span>
      <input
        ref={inputRef}
        type="text"
        inputMode="search"
        autoComplete="off"
        spellCheck={false}
        className="adm-inner-input"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onChange={(e) => emitChange(e.target.value)}
      />
      <button
        type="button"
        className={`adm-search-clear-btn${value ? " is-visible" : ""}`}
        aria-label="Clear search"
        aria-hidden={!value}
        tabIndex={value ? 0 : -1}
        disabled={!value}
        onClick={() => {
          emitChange("");
          inputRef.current?.focus();
        }}
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

export interface ComboboxOption {
  value: string;
  label: string;
  sublabel?: string;
  keywords?: string;
  disabled?: boolean;
}

interface ComboboxProps {
  id?: string;
  label?: string;
  required?: boolean;
  helperText?: string;
  error?: string;
  value: string;
  options: ComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

export function Combobox({
  id,
  label,
  required,
  helperText,
  error,
  value,
  options,
  placeholder = "Choose option...",
  searchPlaceholder = "Type to filter...",
  emptyText = "No matching items found.",
  disabled = false,
  onChange,
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isMobileSheet = useIsMobileSheet();
  const comboListId = useId();

  const closeCombo = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  };

  const selected = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) =>
      `${o.label} ${o.sublabel || ""} ${o.keywords || ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    setActiveIdx(0);
    window.requestAnimationFrame(() => searchInputRef.current?.focus());

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        wrapRef.current &&
        !wrapRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeCombo(true);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const choose = (opt: ComboboxOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    closeCombo(true);
    setQuery("");
  };

  return (
    <FormField id={id} label={label} required={required} helperText={helperText} error={error}>
      {(cid) => (
        <div className="adm-combo-wrap" ref={wrapRef}>
          <button
            ref={triggerRef}
            id={cid}
            type="button"
            disabled={disabled}
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-controls={open ? comboListId : undefined}
            aria-activedescendant={
              open && filtered[activeIdx] ? `${comboListId}-opt-${activeIdx}` : undefined
            }
            className={`adm-combo-trigger ${selected ? "" : "is-placeholder"}`}
            onClick={() => setOpen((v) => !v)}
          >
            <span className="adm-combo-trigger-text">
              {selected ? selected.label : placeholder}
            </span>
            <span className="adm-select-chevron" aria-hidden="true">
              <Icon name="chevron" size={15} />
            </span>
          </button>

          {open &&
            (() => {
              const comboNode = (
                <div
                  ref={menuRef}
                  className="adm-combo-backdrop"
                  role="presentation"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (e.target === e.currentTarget) setOpen(false);
                  }}
                >
                  <div
                    className="adm-combo-menu"
                    role="dialog"
                    aria-label={label || placeholder}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setActiveIdx((i) => Math.max(0, i - 1));
                      } else if (e.key === "Home") {
                        e.preventDefault();
                        setActiveIdx(0);
                      } else if (e.key === "End") {
                        e.preventDefault();
                        setActiveIdx(Math.max(0, filtered.length - 1));
                      } else if (e.key === "Enter" && filtered[activeIdx]) {
                        e.preventDefault();
                        choose(filtered[activeIdx]);
                      } else if (e.key === "Tab" && isMobileSheet && menuRef.current) {
                        const focusables = menuRef.current.querySelectorAll<HTMLElement>(
                          'input:not([disabled]), button:not([disabled])'
                        );
                        if (focusables.length > 0) {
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
                      }
                    }}
                  >
                    <div className="adm-combo-sheet-bar">
                      <span className="adm-sheet-handle" />
                      <div className="adm-combo-sheet-head">
                        <b>{label || placeholder}</b>
                        <button
                          type="button"
                          className="adm-mini-btn"
                          onClick={() => closeCombo(true)}
                          aria-label="Close selector"
                        >
                          <Icon name="close" size={15} />
                        </button>
                      </div>
                    </div>
                    <div className="adm-combo-search">
                      <Icon name="search" size={14} />
                      <input
                        ref={searchInputRef}
                        type="search"
                        className="adm-inner-input"
                        placeholder={searchPlaceholder}
                        value={query}
                        onChange={(e) => {
                          setQuery(e.target.value);
                          setActiveIdx(0);
                        }}
                      />
                    </div>
                    <ul id={comboListId} className="adm-combo-list" role="listbox">
                      {filtered.length === 0 ? (
                        <li className="adm-combo-empty">{emptyText}</li>
                      ) : (
                        filtered.map((opt, idx) => (
                          <li key={opt.value}>
                            <button
                              id={`${comboListId}-opt-${idx}`}
                              type="button"
                              role="option"
                              disabled={opt.disabled}
                              aria-selected={opt.value === value}
                              className={`adm-combo-opt ${idx === activeIdx ? "is-active" : ""} ${
                                opt.value === value ? "is-selected" : ""
                              }`}
                              onClick={() => choose(opt)}
                            >
                              <span className="adm-combo-opt-copy">
                                <b>{opt.label}</b>
                                {opt.sublabel && <small>{opt.sublabel}</small>}
                              </span>
                              {opt.value === value && <Icon name="check" size={15} />}
                            </button>
                          </li>
                        ))
                      )}
                    </ul>
                  </div>
                </div>
              );
              return isMobileSheet && typeof document !== "undefined"
                ? createPortal(comboNode, document.body)
                : comboNode;
            })()}
        </div>
      )}
    </FormField>
  );
}
