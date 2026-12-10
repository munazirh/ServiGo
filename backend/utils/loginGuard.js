const attempts = new Map();

function getSettings() {
  const maxAttempts = Number(process.env.MAX_LOGIN_ATTEMPTS || 8);
  const lockoutMs = Number(process.env.LOGIN_LOCKOUT_MS || 15 * 60 * 1000);
  return { maxAttempts, lockoutMs };
}

function checkLoginAllowed(identifier) {
  const key = String(identifier || "").trim().toLowerCase();
  if (!key) return { allowed: true };
  const entry = attempts.get(key);
  if (!entry) return { allowed: true };
  if (entry.lockUntil && Date.now() < entry.lockUntil) {
    const retryAfterSec = Math.ceil((entry.lockUntil - Date.now()) / 1000);
    return { allowed: false, retryAfterSec };
  }
  if (entry.lockUntil && Date.now() >= entry.lockUntil) {
    attempts.delete(key);
  }
  return { allowed: true };
}

function recordFailedLogin(identifier) {
  const key = String(identifier || "").trim().toLowerCase();
  if (!key) return;
  const { maxAttempts, lockoutMs } = getSettings();
  const prev = attempts.get(key) || { count: 0, lockUntil: 0 };
  const nextCount = prev.count + 1;
  attempts.set(key, {
    count: nextCount,
    lockUntil: nextCount >= maxAttempts ? Date.now() + lockoutMs : 0,
  });
}

function clearLoginFailures(identifier) {
  const key = String(identifier || "").trim().toLowerCase();
  if (key) attempts.delete(key);
}

module.exports = {
  checkLoginAllowed,
  recordFailedLogin,
  clearLoginFailures,
};
