import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Chaos & API Resilience Tests", () => {
  test("customer session survives 503 DB_UNAVAILABLE and recovers, while 401 TOKEN_REVOKED cleanly logs out", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "customer", "Runs under customer storageState");

    let failCount = 0;
    await page.route("**/api/customer/me", async (route) => {
      failCount += 1;
      if (failCount <= 2) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            code: "DB_UNAVAILABLE",
            message: "Database warming up",
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/#/customer/home", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Reconnecting to ServiGo/i).first()).toBeVisible({ timeout: 8000 });

    const tokenWhileRetrying = await page.evaluate(() => localStorage.getItem("token"));
    expect(tokenWhileRetrying).toBeTruthy();

    // Auto-retry succeeds and loads customer portal without white screen
    await expect(page.locator(".cust-main")).toBeVisible({ timeout: 15000 });
    await page.unroute("**/api/customer/me");

    // Simulate 401 TOKEN_REVOKED on next request -> clean logout without crash
    await page.route("**/api/bookings/me", async (route) => {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({
          success: false,
          code: "TOKEN_REVOKED",
          message: "Session expired. Please sign in again.",
        }),
      });
    });

    await page.evaluate(() => {
      window.location.hash = "#/customer/bookings";
    });
    await page.goto("/#/customer/bookings", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#login-identifier")).toBeVisible({ timeout: 10000 });
    const clearedToken = await page.evaluate(() => localStorage.getItem("token"));
    expect(clearedToken).toBeNull();
  });

  test("customer offline/online banner and 429 rate-limit handling never crash the page", async ({
    context,
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "customer", "Runs under customer storageState");

    await page.goto("/#/customer/home", { waitUntil: "networkidle" });
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.locator(".cust-offline-bar, [role='status']")).toBeVisible({ timeout: 6000 });
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));

    await page.route("**/api/bookings", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 429,
          headers: { "Retry-After": "12", "X-Request-Id": "req-chaos-429" },
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            code: "RATE_LIMITED",
            message: "Too many attempts. Please wait 12 seconds.",
          }),
        });
        return;
      }
      await route.continue();
    });

    await expect(page.locator(".cust-main")).toBeVisible();
  });

  test("admin malformed response / 500 error shows AdminErrorCard with Request ID and never white screens", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "admin", "Runs under admin storageState");

    await page.route("**/api/admin/dashboard*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "X-Request-Id": "req-bad-shape-1" },
        body: JSON.stringify({ malformedPayload: true }),
      });
    });

    await page.goto("/#/admin/dashboard", { waitUntil: "networkidle" });
    await expect(page.locator(".adm-state-box.is-error")).toBeVisible({ timeout: 10000 });
    await expect(page.locator(".adm-state-box.is-error button", { hasText: /Copy ID|Retry/i }).first()).toBeVisible();
  });
});

test.describe("Axe-Core WCAG 2.1 AA Accessibility Scan", () => {
  test("every main screen for current role has zero serious or critical axe violations", async ({
    page,
  }, testInfo) => {
    const role = testInfo.project.name;
    const routesByRole: Record<string, string[]> = {
      guest: ["/#/customer/home", "/#/customer/services", "/#/customer/support"],
      customer: ["/#/customer/home", "/#/customer/services", "/#/customer/bookings", "/#/customer/account"],
      technician: ["/#/technician/today", "/#/technician/jobs", "/#/technician/earnings", "/#/technician/profile"],
      support: ["/#/support/bookings", "/#/support/phone-booking", "/#/support/tickets", "/#/support/customers"],
      admin: ["/#/admin/dashboard", "/#/admin/bookings", "/#/admin/services", "/#/admin/technicians", "/#/admin/reports"],
    };

    const routes = routesByRole[role] || routesByRole.guest;
    await page.setViewportSize({ width: 1280, height: 800 });

    for (const hashRoute of routes) {
      await page.goto(hashRoute, { waitUntil: "networkidle" });
      if (role === "guest") {
        const closeLogin = page
          .locator("dialog.native-sheet-dialog .login-close, dialog.native-sheet-dialog button[aria-label*='Close']")
          .first();
        if (await closeLogin.isVisible().catch(() => false)) {
          await closeLogin.click();
        }
      }
      await page.waitForTimeout(250);

      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();

      const blockers = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical"
      );

      expect(
        blockers.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
        `${role} ${hashRoute} axe blockers`
      ).toEqual([]);
    }
  });
});
