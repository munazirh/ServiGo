const COMMON_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "password",
  "password1",
  "password123",
  "qwerty123",
  "abc12345",
  "servigo123",
  "admin123",
  "welcome1",
  "welcome123",
  "letmein1",
  "iloveyou",
  "11111111",
  "00000000",
]);

export function validateStrongPasswordClient(
  password: string,
  user: { email?: string; phone?: string } = {}
): string | null {
  const pwd = String(password || "");
  if (pwd.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (pwd.length > 128) {
    return "Password must be 128 characters or fewer.";
  }
  const lower = pwd.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) {
    return "This password is too common. Please choose a stronger password.";
  }
  const email = String(user.email || "").trim().toLowerCase();
  const localPart = email.split("@")[0] || "";
  if (email && (lower === email || (localPart.length >= 4 && lower === localPart))) {
    return "Password cannot match your email address.";
  }
  const phoneDigits = String(user.phone || "").replace(/\D/g, "").slice(-10);
  if (phoneDigits.length === 10 && pwd.replace(/\D/g, "") === phoneDigits) {
    return "Password cannot match your mobile number.";
  }
  return null;
}

export const UPI_REF_REGEX = /^[A-Za-z0-9]{8,30}$/;
