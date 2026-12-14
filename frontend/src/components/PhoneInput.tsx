import { useId, useState } from "react";
import { COPY } from "../copy";

interface PhoneInputProps {
  id?: string;
  label?: string;
  /** Stored or controlled 10-digit string (digits only) or +91 string; onChange always emits clean 10 digits */
  value: string;
  onChange: (digits10: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string;
  helperText?: string;
  className?: string;
}

export function formatPhoneDisplay(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(-10);
  if (d.length <= 5) return d;
  return `${d.slice(0, 5)} ${d.slice(5)}`;
}

export function PhoneInput({
  id,
  label,
  value,
  onChange,
  placeholder = COPY.placeholders.mobile10,
  required,
  disabled,
  error,
  helperText,
  className = "",
}: PhoneInputProps) {
  const autoId = useId();
  const fieldId = id || autoId;
  const errId = `${fieldId}-err`;
  const [focused, setFocused] = useState(false);

  const cleanDigits = value.replace(/\D/g, "").slice(-10);
  const displayValue = focused ? cleanDigits : formatPhoneDisplay(cleanDigits);

  return (
    <div className={`sg-phone-field ${error ? "has-error" : ""} ${className}`.trim()}>
      {label && (
        <label htmlFor={fieldId} className="sg-field-label">
          <span>{label}</span>
          {required && <span className="adm-req-star" aria-hidden="true">*</span>}
        </label>
      )}
      <div className="sg-phone-box">
        <span className="sg-phone-prefix" aria-hidden="true">+91</span>
        <input
          id={fieldId}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          maxLength={18}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errId : undefined}
          placeholder={placeholder}
          value={displayValue}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "");
            const next =
              digits.length > 10 && (digits.startsWith("91") || digits.startsWith("0"))
                ? digits.slice(-10)
                : digits.slice(0, 10);
            onChange(next);
          }}
        />
      </div>
      {error && (
        <small id={errId} className="sg-field-error" role="alert">
          {error}
        </small>
      )}
      {!error && helperText && <small className="sg-field-help">{helperText}</small>}
    </div>
  );
}
