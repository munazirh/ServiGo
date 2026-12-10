import { expect, test } from "@playwright/test";

const ADMIN_ROUTES = [
  "dashboard",
  "bookings",
  "phone-booking",
  "services",
  "products",
  "technicians",
  "customers",
  "staff",
  "tickets",
  "reports",
  "account",
] as const;

const ADMIN_VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
] as const;

async function maskPii(page: import("@playwright/test").Page) {
  await page.addStyleTag({
    content: `
      .adm-user-meta b,
      .adm-popover-head,
      .adm-queue-info small,
      .adm-act-body small,
      .adm-tech-name-wrap span:last-child,
      .adm-cell-main small,
      .adm-kv-row .adm-mono,
      .adm-kv-row b,
      .adm-chip-subtle,
      .adm-caller-pill,
      .adm-inbox-sub,
      .adm-inbox-title,
      .adm-tech-card-copy h4,
      .adm-tech-card-copy small,
      .adm-data-table tbody td {
        color: transparent;
        text-shadow: 0 0 8px rgba(19, 35, 31, 0.35);
      }
    `,
  });
}

test.describe("Admin redesigned workspace comprehensive checks", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(
      testInfo.project.name !== "admin",
      "Admin-specific UI interactions and drawers run under the admin project only"
    );
  });

  for (const vp of ADMIN_VIEWPORTS) {
    test(`every admin sidebar route renders cleanly with zero overflow at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const failedHttp: string[] = [];

      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("pageerror", (err) => pageErrors.push(err.message));
      page.on("response", (res) => {
        if (res.status() >= 400 && !res.url().includes("favicon")) {
          failedHttp.push(`${res.status()} ${new URL(res.url()).pathname}`);
        }
      });

      await page.setViewportSize(vp);

      for (const route of ADMIN_ROUTES) {
        await page.goto(`/#/admin/${route}`, { waitUntil: "networkidle" });
        await page.locator("#admin-main-content").waitFor({ timeout: 10000 });
        await page.waitForTimeout(200);

        const state = await page.evaluate(() => {
          const doc = document.documentElement;
          const mainText =
            document.querySelector("#admin-main-content")?.textContent?.trim() || "";
          return {
            overflow: doc.scrollWidth - doc.clientWidth,
            textLen: mainText.length,
          };
        });

        expect(state.overflow, `Overflow on /#/admin/${route} at ${vp.width}`).toBeLessThanOrEqual(1);
        expect(state.textLen, `Blank screen on /#/admin/${route}`).toBeGreaterThan(20);
      }

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(failedHttp).toEqual([]);
    });
  }

  test("command palette, drawers, wizard, and confirm dialogs open and cancel safely (read-only)", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/#/admin/dashboard", { waitUntil: "networkidle" });

    // 1. Command Palette open + search + Esc
    await page.getByRole("button", { name: "Open global search and quick commands" }).click();
    await expect(page.getByLabel("Global admin search")).toBeVisible();
    await page.getByLabel("Global admin search").fill("Bookings");
    await page.keyboard.press("Escape");
    await expect(page.getByLabel("Global admin search")).toHaveCount(0);

    // 2. Bookings: Board & Calendar views + Booking Detail Drawer open -> Close
    await page.goto("/#/admin/bookings", { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: "Board" }).click();
    await expect(page.getByLabel("Booking Kanban board")).toBeVisible();
    await page.getByRole("tab", { name: "Calendar" }).click();
    await page.getByRole("tab", { name: "Table" }).click();

    const firstRow = page.locator(".adm-data-table tbody tr").first();
    if (await firstRow.isVisible().catch(() => false)) {
      await firstRow.click();
      await expect(page.locator(".adm-drawer-panel")).toBeVisible();
      await page.locator(".adm-drawer-foot button", { hasText: "Close" }).click();
      await expect(page.locator(".adm-drawer-panel")).toHaveCount(0);
    }

    // 3. Services: Add Service Drawer open -> Cancel
    await page.goto("/#/admin/services", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Add service" }).click();
    await expect(page.locator(".adm-drawer-panel")).toBeVisible();
    await page.locator(".adm-drawer-foot button", { hasText: "Cancel" }).click();

    // 4. Products: Add Product Drawer open -> Cancel
    await page.goto("/#/admin/products", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Add product" }).click();
    await expect(page.locator(".adm-drawer-panel")).toBeVisible();
    await page.locator(".adm-drawer-foot button", { hasText: "Cancel" }).click();

    // 5. Technicians: Verify & Add 4-Step Wizard Drawer open -> Cancel
    await page.goto("/#/admin/technicians", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Verify & add technician" }).click();
    await expect(page.getByLabel("Onboarding steps")).toBeVisible();
    await page.locator(".adm-drawer-foot button", { hasText: "Cancel" }).click();

    // 6. Staff: Add Support Agent Drawer open -> Cancel
    await page.goto("/#/admin/staff", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Add support agent" }).click();
    await expect(page.locator(".adm-drawer-panel")).toBeVisible();
    await page.locator(".adm-drawer-foot button", { hasText: "Cancel" }).click();

    // 7. Reports: Switch across all 4 analytical tabs
    await page.goto("/#/admin/reports", { waitUntil: "networkidle" });
    for (const tabName of ["Revenue", "Bookings", "Quality", "Technicians"]) {
      await page.getByRole("tab", { name: tabName }).click();
      await page.waitForTimeout(150);
    }

    // 8. Account: Open Sign Out ConfirmDialog -> Cancel (never sign out or mutate)
    await page.goto("/#/admin/account", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Sign out of ServiGo" }).click();
    await expect(page.getByRole("heading", { name: "Sign out of Admin Workspace?" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();

    expect(consoleErrors).toEqual([]);
  });

  test("masked visual snapshots for key redesigned admin screens", async ({
    page,
  }) => {
    const keyScreens = ["bookings", "services", "technicians", "tickets", "reports"] as const;
    await page.setViewportSize({ width: 1440, height: 900 });

    for (const screen of keyScreens) {
      await page.goto(`/#/admin/${screen}`, { waitUntil: "networkidle" });
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await maskPii(page);
      await page.waitForTimeout(150);
      await expect(page).toHaveScreenshot(`admin-${screen}-1440.png`, {
        animations: "disabled",
        maxDiffPixelRatio: 0.03,
      });
    }
  });
});
