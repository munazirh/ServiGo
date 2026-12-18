import { useEffect, useId, useRef, useState } from "react";
import { BUSINESS_CONFIG } from "../config/business";
import { COPY } from "../copy";
import { validateStrongPasswordClient } from "../utils/passwordPolicy";
import {
  ApiHttpError,
  loginCustomer,
  registerCustomer,
  requestEmailOtp,
  resetCustomerPassword,
  verifyEmailOtp,
} from "../shared/services/api";
import type { AuthUser, SessionState } from "../types";
import {
  getRememberedIdentifier,
  saveAuthSession,
  setRememberedIdentifier,
} from "../utils/session";
import { BrandLogo } from "./BrandLogo";
import { GearLoader } from "./loading";
import { NativeDialog } from "./NativeDialog";

type LoginPanelProps = {
  open: boolean;
  onAuthenticated: (session: SessionState) => void;
  onClose: () => void;
  onNotify?: (msg: string, isError?: boolean) => void;
};

type ForgotStep = "email" | "otp" | "password" | "done";

function LoginIcon({
  type,
}: {
  type: "mail" | "lock" | "eye" | "eyeOff" | "arrow" | "shield" | "user" | "phone";
}) {
  const paths = {
    mail: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m3 7 9 6 9-6" />
      </>
    ),
    lock: (
      <>
        <rect x="4" y="10" width="16" height="11" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      </>
    ),
    eye: (
      <>
        <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    eyeOff: (
      <>
        <path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6 0-10-7-10-7a18.4 18.4 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A10.8 10.8 0 0 1 12 4c6 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19" />
        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
        <path d="M2 2l20 20" />
      </>
    ),
    arrow: <path d="M5 12h14M14 7l5 5-5 5" />,
    shield: (
      <>
        <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />
        <path d="m9 12 2 2 4-5" />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </>
    ),
    phone: (
      <path d="M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2c-3-1.3-5.7-4-7-7l2-2-2-5Z" />
    ),
  };
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[type]}
    </svg>
  );
}

function formatFriendlyAuthError(err: unknown, fallback: string): string {
  if (err instanceof ApiHttpError) {
    if (err.code === "EMAIL_NOT_CONFIGURED" || err.code === "EMAIL_SEND_FAILED") {
      return "Verification email could not be sent right now. Please try again in a moment.";
    }
    if (err.status === 429) {
      const wait = err.retryAfterSec;
      return wait
        ? `Too many attempts. Please wait ${wait} seconds and try again.`
        : err.message;
    }
    if (err.code === "INVALID_OTP") {
      return "Invalid or expired verification code. You can request a new code below.";
    }
  }
  return err instanceof Error ? err.message : fallback;
}

function SixDigitOtpInput({
  digits,
  onChange,
  disabled,
  autoFocus,
  labelId,
}: {
  digits: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  labelId: string;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (!autoFocus) return;
    const t = window.setTimeout(() => refs.current[0]?.focus(), 40);
    return () => window.clearTimeout(t);
  }, [autoFocus]);

  const handleDigitChange = (idx: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (clean.length > 1) {
      const filled = [...digits];
      clean
        .slice(0, 6)
        .split("")
        .forEach((ch, offset) => {
          if (idx + offset < 6) filled[idx + offset] = ch;
        });
      onChange(filled);
      const nextFocus = Math.min(5, idx + clean.length);
      refs.current[nextFocus]?.focus();
      return;
    }
    const next = [...digits];
    next[idx] = clean;
    onChange(next);
    if (clean && idx < 5) {
      refs.current[idx + 1]?.focus();
    }
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[idx] && idx > 0) {
      e.preventDefault();
      const next = [...digits];
      next[idx - 1] = "";
      onChange(next);
      refs.current[idx - 1]?.focus();
    } else if (e.key === "ArrowLeft" && idx > 0) {
      e.preventDefault();
      refs.current[idx - 1]?.focus();
    } else if (e.key === "ArrowRight" && idx < 5) {
      e.preventDefault();
      refs.current[idx + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = Array.from({ length: 6 }, (_, i) => pasted[i] || "");
    onChange(next);
    const focusIdx = Math.min(5, pasted.length - 1);
    refs.current[Math.max(0, focusIdx)]?.focus();
  };

  return (
    <div className="otp-digit-grid" role="group" aria-labelledby={labelId}>
      {digits.map((d, idx) => (
        <input
          key={idx}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          autoComplete={idx === 0 ? "one-time-code" : "off"}
          aria-label={`Verification digit ${idx + 1} of 6`}
          className="otp-digit-box"
          disabled={disabled}
          value={d}
          onChange={(e) => handleDigitChange(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
        />
      ))}
    </div>
  );
}

export default function LoginPanel({
  open,
  onAuthenticated,
  onClose,
  onNotify,
}: LoginPanelProps) {
  const titleId = useId();
  const otpGroupLabelId = useId();
  const newPwdInputRef = useRef<HTMLInputElement | null>(null);

  const [identifier, setIdentifier] = useState(() => getRememberedIdentifier());
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [infoMessage, setInfoMessage] = useState("");

  // Email OTP state (shared cleanly between signup verification & forgot-password recovery)
  const [signupVerifyEmail, setSignupVerifyEmail] = useState<string | null>(null);
  const [otpDigits, setOtpDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [cooldownLeft, setCooldownLeft] = useState<number>(0);

  const [forgot, setForgot] = useState(false);
  const [forgotStep, setForgotStep] = useState<ForgotStep>("email");
  const [resetEmail, setResetEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetConfirmPassword, setResetConfirmPassword] = useState("");

  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [accepted, setAccepted] = useState(true);
  const [legalDoc, setLegalDoc] = useState<"terms" | "privacy" | null>(null);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const t = window.setInterval(() => {
      setCooldownLeft((c) => (c > 1 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldownLeft]);

  useEffect(() => {
    if (forgot && forgotStep === "password") {
      const t = window.setTimeout(() => newPwdInputRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }
  }, [forgot, forgotStep]);

  const otpCode = otpDigits.join("");

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setInfoMessage("");

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier || !password) {
      setError("Please enter your registered email or mobile number and password.");
      return;
    }

    try {
      setLoading(true);
      const data = await loginCustomer(trimmedIdentifier, password);
      if (!data.token || !data.user) {
        setError("Invalid server response.");
        return;
      }
      if (remember) {
        setRememberedIdentifier(trimmedIdentifier);
      } else {
        setRememberedIdentifier("");
      }
      const session = saveAuthSession(data.token, data.user);
      onNotify?.(`Welcome back, ${data.user.name}!`);
      onAuthenticated(session);
    } catch (err) {
      if (err instanceof ApiHttpError && err.code === "EMAIL_NOT_VERIFIED") {
        const unverifiedEmail = String(
          err.details?.email || (trimmedIdentifier.includes("@") ? trimmedIdentifier : "")
        ).toLowerCase();
        if (unverifiedEmail) {
          setSignupVerifyEmail(unverifiedEmail);
          setOtpDigits(["", "", "", "", "", ""]);
          setInfoMessage("Verify your email address to activate your account.");
          setError("");
          return;
        }
      }
      setError(formatFriendlyAuthError(err, "Unable to sign in."));
    } finally {
      setLoading(false);
    }
  };

  const register = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setInfoMessage("");

    const phoneDigits = phone.replace(/\D/g, "").slice(-10);
    if (name.trim().length < 2 || phoneDigits.length !== 10) {
      setError("Please enter your full name and a valid 10-digit mobile number.");
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    const pwdPolicyErr = validateStrongPasswordClient(password, {
      email: cleanEmail,
      phone: phoneDigits,
    });
    if (pwdPolicyErr) {
      setError(pwdPolicyErr);
      return;
    }
    if (password !== confirmPassword) {
      setError("Both passwords must match.");
      return;
    }
    if (!accepted) {
      setError("Please accept the Terms of Service and Privacy Policy to continue.");
      return;
    }

    try {
      setLoading(true);
      const data = await registerCustomer({
        name: name.trim(),
        email: cleanEmail,
        phone: `+91${phoneDigits}`,
        password,
      });

      if (data.requiresEmailVerification) {
        setSignupVerifyEmail(data.email || cleanEmail);
        setOtpDigits(["", "", "", "", "", ""]);
        setCooldownLeft(data.cooldownSeconds || 60);
        setInfoMessage(data.message);
        return;
      }

      if (data.token && data.user) {
        const userObj: AuthUser = {
          ...data.user,
          _id: data.user._id || data.user.id,
        };
        const session = saveAuthSession(data.token, userObj);
        onNotify?.("Account created successfully!");
        onAuthenticated(session);
      }
    } catch (err) {
      setError(formatFriendlyAuthError(err, "Registration failed."));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifySignupOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!signupVerifyEmail || otpCode.length !== 6) {
      setError("Enter all 6 digits from your verification email.");
      return;
    }
    setError("");
    try {
      setLoading(true);
      const data = await verifyEmailOtp(signupVerifyEmail, "signup_verify", otpCode);
      if (data.token && data.user) {
        const session = saveAuthSession(data.token, data.user);
        setSignupVerifyEmail(null);
        onNotify?.("Email verified! Welcome to ServiGo.");
        onAuthenticated(session);
        return;
      }
      setError("Could not complete verification. Please try again.");
    } catch (err) {
      setError(formatFriendlyAuthError(err, "Invalid or expired code."));
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async (targetEmail: string, purpose: "signup_verify" | "password_reset") => {
    setError("");
    try {
      setLoading(true);
      const res = await requestEmailOtp(targetEmail, purpose);
      setCooldownLeft(res.cooldownSeconds || 60);
      setOtpDigits(["", "", "", "", "", ""]);
      setInfoMessage(res.message);
    } catch (err) {
      if (err instanceof ApiHttpError && err.retryAfterSec) {
        setCooldownLeft(err.retryAfterSec);
      }
      setError(formatFriendlyAuthError(err, "Unable to resend verification code."));
    } finally {
      setLoading(false);
    }
  };

  const handleRequestResetOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanEmail = resetEmail.trim().toLowerCase();
    if (!cleanEmail.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    setError("");
    try {
      setLoading(true);
      const res = await requestEmailOtp(cleanEmail, "password_reset");
      setResetEmail(cleanEmail);
      setOtpDigits(["", "", "", "", "", ""]);
      setCooldownLeft(res.cooldownSeconds || 60);
      setInfoMessage(res.message);
      setForgotStep("otp");
    } catch (err) {
      if (err instanceof ApiHttpError && err.retryAfterSec) {
        setCooldownLeft(err.retryAfterSec);
      }
      setError(formatFriendlyAuthError(err, "Could not request verification code."));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyResetOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (otpCode.length !== 6) {
      setError("Enter the 6-digit verification code sent to your email.");
      return;
    }
    setError("");
    try {
      setLoading(true);
      const res = await verifyEmailOtp(resetEmail, "password_reset", otpCode);
      if (!res.resetToken) {
        setError("Invalid or expired code. Request a new code to continue.");
        return;
      }
      setResetToken(res.resetToken);
      setInfoMessage("");
      setForgotStep("password");
    } catch (err) {
      setError(formatFriendlyAuthError(err, "Invalid or expired code."));
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    if (resetNewPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    const resetPwdErr = validateStrongPasswordClient(resetNewPassword, { email: resetEmail });
    if (resetPwdErr) {
      setError(resetPwdErr);
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setError("Both passwords must match.");
      return;
    }
    try {
      setLoading(true);
      await resetCustomerPassword(resetEmail, resetToken, resetNewPassword);
      setForgotStep("done");
      setResetToken("");
      onNotify?.("Password updated. Please sign in with your new password.");
    } catch (err) {
      setError(formatFriendlyAuthError(err, "Unable to reset password."));
    } finally {
      setLoading(false);
    }
  };

  const headingCopy = signupVerifyEmail
    ? "Verify your email."
    : forgot
      ? forgotStep === "done"
        ? "Password updated."
        : "Reset your password."
      : mode === "register"
        ? "Create your ServiGo account."
        : "Welcome to better care.";

  const subCopy = signupVerifyEmail
    ? `Enter the 6-digit code sent to ${signupVerifyEmail}.`
    : forgot
      ? forgotStep === "email"
        ? "Enter your account email and we will send a 6-digit verification code."
        : forgotStep === "otp"
          ? `Check ${resetEmail} for a 6-digit code valid for 10 minutes.`
          : forgotStep === "password"
            ? "Choose a strong new password (minimum 8 characters)."
            : "Your password has been changed securely."
      : mode === "register"
        ? "Create your customer account to book trusted home repairs."
        : "Sign in with your email or 10-digit mobile number.";

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      className="center-modal"
    >
      <div className="login-modal">
        <section className="login-visual">
          <img
            src="/assets/servigo-technician.png"
            alt="ServiGo verified appliance expert"
          />
          <div className="login-visual-shade" />
          <div className="login-logo">
            <span className="login-logo-mark">
              <BrandLogo variant="symbol" tone="light" size="md" decorative />
            </span>
            <div>
              <b>ServiGo</b>
              <small>Repair. Track. Relax.</small>
            </div>
          </div>
          <div className="login-visual-copy">
            <span>TRUSTED HOME CARE</span>
            <p className="login-visual-headline">
              Expert care,
              <br />
              <em>made effortless.</em>
            </p>
            <p>
              Book verified appliance experts, track every visit and manage
              services in one seamless experience.
            </p>
          </div>
          <div className="login-proof">
            <div>
              <b>
                {BUSINESS_CONFIG.verifiedClaims.showAggregateRating
                  ? BUSINESS_CONFIG.verifiedClaims.aggregateRatingValue
                  : "ID Verified"}
              </b>
              <span>
                {BUSINESS_CONFIG.verifiedClaims.showAggregateRating
                  ? "Customer rating"
                  : "Trained experts"}
              </span>
            </div>
            <div>
              <b>
                {BUSINESS_CONFIG.verifiedClaims.showCompletedJobsClaim
                  ? BUSINESS_CONFIG.verifiedClaims.completedJobsClaimValue
                  : "Upfront"}
              </b>
              <span>
                {BUSINESS_CONFIG.verifiedClaims.showCompletedJobsClaim
                  ? "Services completed"
                  : "Clear pricing"}
              </span>
            </div>
            <div>
              <b>
                {BUSINESS_CONFIG.verifiedClaims.showWarrantyClaim
                  ? `${BUSINESS_CONFIG.verifiedClaims.warrantyDays} days`
                  : "Live"}
              </b>
              <span>
                {BUSINESS_CONFIG.verifiedClaims.showWarrantyClaim
                  ? "Service warranty"
                  : "Visit tracking"}
              </span>
            </div>
          </div>
        </section>

        <section className="login-form-panel">
          <button
            type="button"
            className="login-close"
            onClick={onClose}
            aria-label="Close sign in"
          >
            ×
          </button>
          <div className="mobile-login-logo">
            <span className="mobile-login-logo-mark">
              <BrandLogo variant="symbol" tone="dark" size="md" decorative />
            </span>
            <div>
              <b>ServiGo</b>
              <small>Repair. Track. Relax.</small>
            </div>
          </div>

          <div className="auth-card-premium">
            <div className="auth-secure">
              <LoginIcon type="shield" />{" "}
              {signupVerifyEmail || forgot
                ? "EMAIL VERIFICATION"
                : mode === "register"
                  ? "SECURE REGISTRATION"
                  : "SECURE MEMBER ACCESS"}
            </div>

            <h2 id={titleId} className="auth-modal-heading">
              {headingCopy}
            </h2>

            <p>{subCopy}</p>

            {!forgot && !signupVerifyEmail && (
              <div className="auth-mode-tabs">
                <button
                  type="button"
                  className={mode === "login" ? "active" : ""}
                  onClick={() => {
                    setMode("login");
                    setError("");
                  }}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  className={mode === "register" ? "active" : ""}
                  onClick={() => {
                    setMode("register");
                    setError("");
                    setInfoMessage("");
                  }}
                >
                  Create account
                </button>
              </div>
            )}

            {infoMessage && (
              <div className="auth-info-banner" role="status" aria-live="polite">
                {infoMessage}
              </div>
            )}

            {signupVerifyEmail ? (
              <form onSubmit={handleVerifySignupOtp}>
                <label id={otpGroupLabelId}>6-digit email verification code</label>
                <SixDigitOtpInput
                  digits={otpDigits}
                  onChange={setOtpDigits}
                  disabled={loading}
                  autoFocus
                  labelId={otpGroupLabelId}
                />

                <div className="auth-otp-meta">
                  <button
                    type="button"
                    className="auth-link-btn"
                    disabled={loading || cooldownLeft > 0}
                    onClick={() => void handleResendOtp(signupVerifyEmail, "signup_verify")}
                  >
                    {cooldownLeft > 0 ? `Resend code in ${cooldownLeft}s` : "Send a new code"}
                  </button>
                  <button
                    type="button"
                    className="auth-link-btn"
                    onClick={() => {
                      setSignupVerifyEmail(null);
                      setError("");
                      setInfoMessage("");
                    }}
                  >
                    Wrong email?
                  </button>
                </div>

                {error && (
                  <div className="auth-error-premium" role="alert" aria-live="assertive">
                    {error}
                  </div>
                )}

                <button
                  className="auth-submit"
                  type="submit"
                  disabled={loading || otpCode.length !== 6}
                >
                  {loading ? (
                    <>
                      <GearLoader size="sm" inline /> Verifying code...
                    </>
                  ) : (
                    <>
                      Verify &amp; continue <LoginIcon type="arrow" />
                    </>
                  )}
                </button>
              </form>
            ) : forgot ? (
              forgotStep === "done" ? (
                <div className="reset-success">
                  <span>
                    <LoginIcon type="shield" />
                  </span>
                  <h3>Password updated</h3>
                  <p>Your password has been changed. Sign in with your new password.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setForgot(false);
                      setForgotStep("email");
                      setResetNewPassword("");
                      setResetConfirmPassword("");
                      setError("");
                      setInfoMessage("");
                    }}
                  >
                    Return to sign in
                  </button>
                </div>
              ) : forgotStep === "email" ? (
                <form onSubmit={handleRequestResetOtp}>
                  <label htmlFor="reset-email">Account email address</label>
                  <div className="auth-field">
                    <LoginIcon type="mail" />
                    <input
                      id="reset-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      spellCheck={false}
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder={COPY.placeholders.emailSample}
                      required
                    />
                  </div>

                  {error && (
                    <div className="auth-error-premium" role="alert" aria-live="assertive">
                      {error}
                    </div>
                  )}

                  <button className="auth-submit" type="submit" disabled={loading}>
                    {loading ? (
                      <>
                        <GearLoader size="sm" inline /> Sending code...
                      </>
                    ) : (
                      <>
                        Send verification code <LoginIcon type="arrow" />
                      </>
                    )}
                  </button>
                  <button
                    className="back-login"
                    type="button"
                    onClick={() => {
                      setForgot(false);
                      setError("");
                      setInfoMessage("");
                    }}
                  >
                    Back to sign in
                  </button>
                </form>
              ) : forgotStep === "otp" ? (
                <form onSubmit={handleVerifyResetOtp}>
                  <label id={otpGroupLabelId}>6-digit email verification code</label>
                  <SixDigitOtpInput
                    digits={otpDigits}
                    onChange={setOtpDigits}
                    disabled={loading}
                    autoFocus
                    labelId={otpGroupLabelId}
                  />

                  <div className="auth-otp-meta">
                    <button
                      type="button"
                      className="auth-link-btn"
                      disabled={loading || cooldownLeft > 0}
                      onClick={() => void handleResendOtp(resetEmail, "password_reset")}
                    >
                      {cooldownLeft > 0 ? `Resend code in ${cooldownLeft}s` : "Send a new code"}
                    </button>
                    <button
                      type="button"
                      className="auth-link-btn"
                      onClick={() => {
                        setForgotStep("email");
                        setError("");
                        setInfoMessage("");
                      }}
                    >
                      Wrong email?
                    </button>
                  </div>

                  {error && (
                    <div className="auth-error-premium" role="alert" aria-live="assertive">
                      {error}
                    </div>
                  )}

                  <button
                    className="auth-submit"
                    type="submit"
                    disabled={loading || otpCode.length !== 6}
                  >
                    {loading ? (
                      <>
                        <GearLoader size="sm" inline /> Verifying code...
                      </>
                    ) : (
                      <>
                        Verify code <LoginIcon type="arrow" />
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <form onSubmit={handlePasswordReset}>
                  <label htmlFor="reset-new-password">New password</label>
                  <div className="auth-field">
                    <LoginIcon type="lock" />
                    <input
                      ref={newPwdInputRef}
                      id="reset-new-password"
                      name="new-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={8}
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder={COPY.placeholders.passwordMin8}
                      required
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      <LoginIcon type={showPassword ? "eyeOff" : "eye"} />
                    </button>
                  </div>

                  <label htmlFor="reset-confirm-password">Confirm new password</label>
                  <div className="auth-field">
                    <LoginIcon type="lock" />
                    <input
                      id="reset-confirm-password"
                      name="confirm-new-password"
                      type={showConfirmPassword ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={8}
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                      placeholder={COPY.placeholders.passwordConfirm}
                      required
                    />
                    <button
                      type="button"
                      aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                      aria-pressed={showConfirmPassword}
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    >
                      <LoginIcon type={showConfirmPassword ? "eyeOff" : "eye"} />
                    </button>
                  </div>

                  <div className="password-strength">
                    <span className={resetNewPassword.length >= 6 ? "active" : ""} />
                    <span className={resetNewPassword.length >= 8 ? "active" : ""} />
                    <span
                      className={
                        resetNewPassword.length >= 10 && /\d/.test(resetNewPassword)
                          ? "active"
                          : ""
                      }
                    />
                    <small>
                      {resetNewPassword.length >= 10 && /\d/.test(resetNewPassword)
                        ? "Strong password"
                        : "Use 8+ characters with letters & numbers"}
                    </small>
                  </div>

                  {error && (
                    <div className="auth-error-premium" role="alert" aria-live="assertive">
                      {error}
                    </div>
                  )}

                  <button className="auth-submit" type="submit" disabled={loading}>
                    {loading ? (
                      <>
                        <GearLoader size="sm" inline /> Updating password...
                      </>
                    ) : (
                      <>
                        Update password <LoginIcon type="arrow" />
                      </>
                    )}
                  </button>
                </form>
              )
            ) : mode === "register" ? (
              <form onSubmit={register} className="register-form">
                <div className="register-row">
                  <div>
                    <label htmlFor="reg-name">Full name</label>
                    <div className="auth-field">
                      <LoginIcon type="user" />
                      <input
                        id="reg-name"
                        name="name"
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={COPY.placeholders.fullName}
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="reg-phone">Mobile number (+91)</label>
                    <div className="auth-field">
                      <LoginIcon type="phone" />
                      <input
                        id="reg-phone"
                        name="phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        value={phone}
                        onChange={(e) =>
                          setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))
                        }
                        placeholder={COPY.placeholders.mobile10}
                        required
                      />
                    </div>
                  </div>
                </div>

                <label htmlFor="reg-email">Email address</label>
                <div className="auth-field">
                  <LoginIcon type="mail" />
                  <input
                    id="reg-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    spellCheck={false}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={COPY.placeholders.emailSample}
                    required
                  />
                </div>

                <div className="register-row">
                  <div>
                    <label htmlFor="reg-password">Create password</label>
                    <div className="auth-field">
                      <LoginIcon type="lock" />
                      <input
                        id="reg-password"
                        name="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={COPY.placeholders.passwordMin8}
                        required
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        aria-pressed={showPassword}
                        onClick={() => setShowPassword(!showPassword)}
                      >
                        <LoginIcon type={showPassword ? "eyeOff" : "eye"} />
                      </button>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="reg-confirm">Confirm password</label>
                    <div className="auth-field">
                      <LoginIcon type="lock" />
                      <input
                        id="reg-confirm"
                        name="confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={COPY.placeholders.passwordConfirm}
                        required
                      />
                      <button
                        type="button"
                        aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                        aria-pressed={showConfirmPassword}
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      >
                        <LoginIcon type={showConfirmPassword ? "eyeOff" : "eye"} />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="password-strength">
                  <span className={password.length >= 6 ? "active" : ""} />
                  <span className={password.length >= 8 ? "active" : ""} />
                  <span
                    className={
                      password.length >= 10 && /\d/.test(password) ? "active" : ""
                    }
                  />
                  <small>
                    {password.length >= 10 && /\d/.test(password)
                      ? "Strong password"
                      : "Use 8+ characters with a number"}
                  </small>
                </div>

                <div className="terms-check">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={accepted}
                    aria-label="Agree to Terms of Service and Privacy Policy"
                    className={`terms-checkbox-btn ${accepted ? "checked" : ""}`}
                    onClick={() => setAccepted(!accepted)}
                  >
                    <span className={accepted ? "terms-box checked" : "terms-box"}>
                      {accepted ? "✓" : ""}
                    </span>
                  </button>
                  <span>
                    I agree to the{" "}
                    <button
                      type="button"
                      className="terms-link-btn"
                      onClick={() => setLegalDoc(legalDoc === "terms" ? null : "terms")}
                    >
                      Terms of Service
                    </button>{" "}
                    and{" "}
                    <button
                      type="button"
                      className="terms-link-btn"
                      onClick={() => setLegalDoc(legalDoc === "privacy" ? null : "privacy")}
                    >
                      Privacy Policy
                    </button>
                    .
                  </span>
                </div>

                {error && (
                  <div className="auth-error-premium" role="alert" aria-live="assertive">
                    {error}
                  </div>
                )}

                <button className="auth-submit" type="submit" disabled={loading}>
                  {loading ? (
                    <>
                      <GearLoader size="sm" inline /> Securing your account...
                    </>
                  ) : (
                    <>
                      Create customer account <LoginIcon type="arrow" />
                    </>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={signIn}>
                <label htmlFor="login-identifier">Email or mobile number</label>
                <div className="auth-field">
                  <LoginIcon type="mail" />
                  <input
                    id="login-identifier"
                    name="username"
                    type="text"
                    inputMode="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={COPY.placeholders.loginIdentifier}
                    required
                  />
                </div>

                <label htmlFor="login-password">Password</label>
                <div className="auth-field">
                  <LoginIcon type="lock" />
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={COPY.placeholders.passwordEnter}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                  >
                    <LoginIcon type={showPassword ? "eyeOff" : "eye"} />
                  </button>
                </div>

                <div className="auth-options">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={remember}
                    className="remember-toggle-btn"
                    onClick={() => setRemember(!remember)}
                  >
                    <span className={remember ? "remember-box checked" : "remember-box"}>
                      {remember ? "✓" : ""}
                    </span>
                    <span>Keep email remembered</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForgot(true);
                      setForgotStep("email");
                      setResetEmail(identifier.includes("@") ? identifier.trim() : "");
                      setError("");
                      setInfoMessage("");
                    }}
                  >
                    Forgot password?
                  </button>
                </div>

                {error && (
                  <div className="auth-error-premium" role="alert" aria-live="assertive">
                    {error}
                  </div>
                )}

                <button className="auth-submit" type="submit" disabled={loading}>
                  {loading ? (
                    <>
                      <GearLoader size="sm" inline /> Verifying your access...
                    </>
                  ) : (
                    <>
                      Sign in securely <LoginIcon type="arrow" />
                    </>
                  )}
                </button>
              </form>
            )}

            <div className="login-assurance">
              <span>
                <LoginIcon type="shield" />
              </span>
              <div>
                <b>Your data stays private</b>
                <small>256-bit encrypted · Your account stays safe</small>
              </div>
            </div>
            <div className="auth-footer">
              <span>
                By continuing, you agree to ServiGo&apos;s{" "}
                <button
                  type="button"
                  className="terms-link-btn"
                  onClick={() => setLegalDoc(legalDoc === "terms" ? null : "terms")}
                >
                  Terms
                </button>{" "}
                &amp;{" "}
                <button
                  type="button"
                  className="terms-link-btn"
                  onClick={() => setLegalDoc(legalDoc === "privacy" ? null : "privacy")}
                >
                  Privacy Policy
                </button>
                .
              </span>
            </div>
            {legalDoc && (
              <div
                className="policy-box"
                role="region"
                aria-label={legalDoc === "terms" ? "Terms of Service" : "Privacy Policy"}
              >
                <div>
                  <b>{legalDoc === "terms" ? "Terms of Service" : "Privacy Policy"}</b>
                  <button type="button" onClick={() => setLegalDoc(null)} aria-label="Close policy">
                    Close
                  </button>
                </div>
                <p>
                  {legalDoc === "terms"
                    ? "ServiGo connects you with verified appliance experts with upfront pricing and a 30-day service warranty on completed repairs. Cancellations are free before a technician is dispatched."
                    : "Your phone number, address, and booking details are encrypted and shared only with your assigned ServiGo technician and support team to complete your visit."}
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </NativeDialog>
  );
}
