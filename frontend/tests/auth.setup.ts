import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test as setup } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = path.resolve(__dirname, "../.auth");
const PROOF_DIR =
  process.env.AUDIT_PROOF_DIR ||
  "C:/Users/ashut/.gemini/antigravity/brain/bd4e42b3-f50c-47f0-b6cd-349e849f72f3/audit_shots";

interface RoleSpec {
  role: "customer" | "technician" | "support" | "admin";
  emailEnv: string;
  passEnv: string;
  expectedHeading: RegExp;
  expectedMarker: RegExp;
}

const ROLES: RoleSpec[] = [
  {
    role: "customer",
    emailEnv: "ROLE_CUSTOMER_EMAIL",
    passEnv: "ROLE_CUSTOMER_PASSWORD",
    expectedHeading: /Good (morning|afternoon|evening),\s*[A-Za-z]+/i,
    expectedMarker: /What needs fixing today\?|Verified home services/i,
  },
  {
    role: "technician",
    emailEnv: "ROLE_TECHNICIAN_EMAIL",
    passEnv: "ROLE_TECHNICIAN_PASSWORD",
    expectedHeading: /active/i,
    expectedMarker: /Active queue|Total earnings|Assigned visits|No assigned jobs/i,
  },
  {
    role: "support",
    emailEnv: "ROLE_SUPPORT_EMAIL",
    passEnv: "ROLE_SUPPORT_PASSWORD",
    expectedHeading: /Bookings/i,
    expectedMarker: /Bookings|Search/i,
  },
  {
    role: "admin",
    emailEnv: "ROLE_ADMIN_EMAIL",
    passEnv: "ROLE_ADMIN_PASSWORD",
    expectedHeading: /Operations Overview/i,
    expectedMarker: /PERFORMANCE PULSE/i,
  },
];

for (const spec of ROLES) {
  setup(`authenticate as ${spec.role}`, async ({ page }) => {
    setup.setTimeout(60000);
    const email = process.env[spec.emailEnv];
    const password = process.env[spec.passEnv];
    if (!email || !password) {
      throw new Error(`Missing test credentials in env for ${spec.role}`);
    }

    fs.mkdirSync(AUTH_DIR, { recursive: true });
    fs.mkdirSync(PROOF_DIR, { recursive: true });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });

    // Clear any residual session and wait cleanly for login modal or guest header button
    await page.evaluate(() => {
      localStorage.clear();
    });
    await page.reload({ waitUntil: "networkidle" });

    const loginIdentifier = page.locator("#login-identifier");
    if (!(await loginIdentifier.isVisible())) {
      await page.getByRole("button", { name: /Sign in/i }).first().click();
    }

    await expect(loginIdentifier).toBeVisible({ timeout: 10000 });
    await loginIdentifier.fill(email);
    await page.locator("#login-password").fill(password);
    await page.locator("button.auth-submit").click();

    const headingLoc =
      spec.role === "admin" || spec.role === "support"
        ? page.locator("#admin-main-content h1")
        : spec.role === "customer"
          ? page.locator(".cust-hero h1")
          : page.locator(".tech-hero-card h1");
    const contentLoc =
      spec.role === "admin" || spec.role === "support"
        ? page.locator("#admin-main-content")
        : spec.role === "customer"
          ? page.locator(".cust-main")
          : page.locator(".tech-main");

    await expect(headingLoc).toContainText(spec.expectedHeading, {
      timeout: 15000,
    });
    await expect(contentLoc).toContainText(spec.expectedMarker, {
      timeout: 15000,
    });

    const tokenPresent = await page.evaluate(() => Boolean(localStorage.getItem("token")));
    expect(tokenPresent).toBeTruthy();

    await page.screenshot({
      path: path.join(PROOF_DIR, `step2_proof_${spec.role}.png`),
      fullPage: false,
    });

    await page.context().storageState({
      path: path.join(AUTH_DIR, `${spec.role}.json`),
    });
  });
}
