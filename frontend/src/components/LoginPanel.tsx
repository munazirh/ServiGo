import { useId, useState } from "react";
import {
  loginCustomer,
  registerCustomer,
  registerTechnician,
  resetCustomerPassword,
} from "../services/api";
import type { AuthUser, SessionState } from "../types";
import {
  getRememberedIdentifier,
  saveAuthSession,
  setRememberedIdentifier,
} from "../utils/session";
import { NativeDialog } from "./NativeDialog";

type LoginPanelProps = {
  open: boolean;
  onAuthenticated: (session: SessionState) => void;
  onClose: () => void;
  onNotify?: (msg: string, isError?: boolean) => void;
};

function LoginIcon({
  type,
}: {
  type: "mail" | "lock" | "eye" | "arrow" | "shield" | "user" | "phone";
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

export default function LoginPanel({
  open,
  onAuthenticated,
  onClose,
  onNotify,
}: LoginPanelProps) {
  const titleId = useId();
  const [identifier, setIdentifier] = useState(() => getRememberedIdentifier());
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [infoMessage, setInfoMessage] = useState("");

  const [forgot, setForgot] = useState(false);
  const [resetPhone, setResetPhone] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetDone, setResetDone] = useState(false);

  const [mode, setMode] = useState<"login" | "register">("login");
  const [registerAs, setRegisterAs] = useState<"customer" | "technician">("customer");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [accepted, setAccepted] = useState(true);
  const [legalDoc, setLegalDoc] = useState<"terms" | "privacy" | null>(null);

  // Technician registration extra fields
  const [techCity, setTechCity] = useState("Godda");
  const [techExperience, setTechExperience] = useState("2");
  const [techSkills, setTechSkills] = useState("AC Repair, Fridge Repair");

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
      setError(err instanceof Error ? err.message : "Unable to sign in.");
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
    if (!email.trim().includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 6 || password !== confirmPassword) {
      setError("Password must be at least 6 characters and both passwords must match.");
      return;
    }
    if (!accepted) {
      setError("Please accept the Terms of Service and Privacy Policy to continue.");
      return;
    }

    try {
      setLoading(true);
      if (registerAs === "technician") {
        const skills = techSkills
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const res = await registerTechnician({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          phone: `+91${phoneDigits}`,
          password,
          city: techCity.trim(),
          experienceYears: Number(techExperience) || 0,
          skills,
        });
        setInfoMessage(
          res.message || "Technician application submitted. Waiting for admin approval."
        );
        onNotify?.("Technician application submitted for admin approval.");
        setMode("login");
        setIdentifier(email.trim().toLowerCase());
        setPassword("");
        return;
      }

      const data = await registerCustomer({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: `+91${phoneDigits}`,
        password,
      });

      if (data.token && data.user) {
        const userObj: AuthUser = {
          ...data.user,
          _id: data.user._id || data.user.id,
        };
        const session = saveAuthSession(data.token, userObj);
        onNotify?.("Account created successfully!");
        onAuthenticated(session);
      } else {
        setInfoMessage("Registered successfully. Please sign in.");
        setMode("login");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    const phoneDigits = resetPhone.replace(/\D/g, "").slice(-10);
    if (phoneDigits.length !== 10) {
      setError("Enter your registered 10-digit mobile number.");
      return;
    }
    if (resetNewPassword.length < 6) {
      setError("New password must be at least 6 characters.");
      return;
    }

    try {
      setLoading(true);
      await resetCustomerPassword(`+91${phoneDigits}`, resetNewPassword);
      setResetDone(true);
      onNotify?.("Password updated successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reset password.");
    } finally {
      setLoading(false);
    }
  };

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
            <span>S</span>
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
              <b>4.9</b>
              <span>Customer rating</span>
            </div>
            <div>
              <b>12k+</b>
              <span>Services completed</span>
            </div>
            <div>
              <b>30 days</b>
              <span>Service warranty</span>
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
            <span>S</span>
            <div>
              <b>ServiGo</b>
              <small>Repair. Track. Relax.</small>
            </div>
          </div>

          <div className="auth-card-premium">
            <div className="auth-secure">
              <LoginIcon type="shield" />{" "}
              {mode === "register"
                ? "SECURE REGISTRATION"
                : "SECURE MEMBER ACCESS"}
            </div>

            <h2 id={titleId} className="auth-modal-heading">
              {forgot
                ? "Reset your password."
                : mode === "register"
                ? "Create your ServiGo account."
                : "Welcome to better care."}
            </h2>

            <p>
              {forgot
                ? "Enter your registered mobile number and choose a new password."
                : mode === "register"
                ? "Join ServiGo as a customer or apply as a verified technician partner."
                : "Sign in with your email or 10-digit mobile number."}
            </p>

            {!forgot && (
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
              <div
                className="auth-error-premium"
                style={{
                  background: "#e8f5ef",
                  borderColor: "#a9d3c2",
                  color: "#0a6c5b",
                  marginTop: "10px",
                }}
              >
                {infoMessage}
              </div>
            )}

            {resetDone ? (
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
                    setResetDone(false);
                    setResetNewPassword("");
                    setError("");
                  }}
                >
                  Return to sign in
                </button>
              </div>
            ) : forgot ? (
              <form onSubmit={handlePasswordReset}>
                <label htmlFor="reset-phone">Registered mobile number</label>
                <div className="auth-field">
                  <LoginIcon type="phone" />
                  <input
                    id="reset-phone"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    value={resetPhone}
                    onChange={(e) =>
                      setResetPhone(e.target.value.replace(/\D/g, "").slice(0, 10))
                    }
                    placeholder="10-digit mobile number"
                    required
                  />
                </div>

                <label htmlFor="reset-new-password">New password</label>
                <div className="auth-field">
                  <LoginIcon type="lock" />
                  <input
                    id="reset-new-password"
                    name="new-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    minLength={6}
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    <LoginIcon type="eye" />
                  </button>
                </div>

                {error && <div className="auth-error-premium" role="alert">{error}</div>}

                <button className="auth-submit" type="submit" disabled={loading}>
                  {loading ? (
                    <>
                      <i /> Updating password...
                    </>
                  ) : (
                    <>
                      Update password <LoginIcon type="arrow" />
                    </>
                  )}
                </button>
                <button
                  className="back-login"
                  type="button"
                  onClick={() => {
                    setForgot(false);
                    setError("");
                  }}
                >
                  Back to sign in
                </button>
              </form>
            ) : mode === "register" ? (
              <form onSubmit={register} className="register-form">
                <div
                  className="segmented"
                  style={{
                    marginTop: "10px",
                    marginBottom: "6px",
                    gridTemplateColumns: "1fr 1fr",
                  }}
                >
                  <button
                    type="button"
                    className={registerAs === "customer" ? "active" : ""}
                    onClick={() => setRegisterAs("customer")}
                  >
                    Customer
                  </button>
                  <button
                    type="button"
                    className={registerAs === "technician" ? "active" : ""}
                    onClick={() => setRegisterAs("technician")}
                  >
                    Technician
                  </button>
                </div>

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
                        placeholder="Your full name"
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
                        placeholder="10-digit mobile"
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
                    placeholder="you@example.com"
                    required
                  />
                </div>

                {registerAs === "technician" && (
                  <div className="register-row">
                    <div>
                      <label htmlFor="reg-city">City</label>
                      <div className="auth-field">
                        <input
                          id="reg-city"
                          name="city"
                          value={techCity}
                          onChange={(e) => setTechCity(e.target.value)}
                          placeholder="Godda"
                          required
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="reg-exp">Experience (yrs)</label>
                      <div className="auth-field">
                        <input
                          id="reg-exp"
                          name="experience"
                          inputMode="numeric"
                          value={techExperience}
                          onChange={(e) =>
                            setTechExperience(e.target.value.replace(/\D/g, ""))
                          }
                          placeholder="2"
                        />
                      </div>
                    </div>
                    <div style={{ gridColumn: "1 / -1" }}>
                      <label htmlFor="reg-skills">Service specialties</label>
                      <div className="auth-field">
                        <input
                          id="reg-skills"
                          name="skills"
                          value={techSkills}
                          onChange={(e) => setTechSkills(e.target.value)}
                          placeholder="e.g. AC Repair, Fridge, Geyser"
                        />
                      </div>
                    </div>
                  </div>
                )}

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
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min 6 characters"
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="reg-confirm">Confirm password</label>
                    <div className="auth-field">
                      <LoginIcon type="lock" />
                      <input
                        id="reg-confirm"
                        name="confirm-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repeat password"
                        required
                      />
                    </div>
                  </div>
                </div>

                <div className="password-strength">
                  <span className={password.length >= 4 ? "active" : ""} />
                  <span className={password.length >= 6 ? "active" : ""} />
                  <span
                    className={
                      password.length >= 8 && /\d/.test(password) ? "active" : ""
                    }
                  />
                  <small>
                    {password.length >= 8 && /\d/.test(password)
                      ? "Strong password"
                      : "Use 6+ characters with a number"}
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

                {error && <div className="auth-error-premium" role="alert">{error}</div>}

                <button className="auth-submit" type="submit" disabled={loading}>
                  {loading ? (
                    <>
                      <i /> Securing your account...
                    </>
                  ) : (
                    <>
                      {registerAs === "technician"
                        ? "Apply as technician"
                        : "Create customer account"}{" "}
                      <LoginIcon type="arrow" />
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
                    placeholder="name@example.com or 10-digit phone"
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
                    placeholder="Enter your password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                  >
                    <LoginIcon type="eye" />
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
                      setError("");
                    }}
                  >
                    Forgot password?
                  </button>
                </div>

                {error && <div className="auth-error-premium" role="alert">{error}</div>}

                <button className="auth-submit" type="submit" disabled={loading}>
                  {loading ? (
                    <>
                      <i /> Verifying your access...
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
              <div className="policy-box" role="region" aria-label={legalDoc === "terms" ? "Terms of Service" : "Privacy Policy"}>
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
