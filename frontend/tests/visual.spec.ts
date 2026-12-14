import { expect, test } from "@playwright/test";

const SNAPSHOT_VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 1440, height: 900 },
];

test.describe("Role visual regression snapshots", () => {
  for (const vp of SNAPSHOT_VIEWPORTS) {
    test(`landing screen visual stability at ${vp.width}x${vp.height}`, async ({
      page,
    }, testInfo) => {
      const role = testInfo.project.name;

      await page.setViewportSize(vp);
      await page.goto("/", { waitUntil: "networkidle" });

      if (role === "guest") {
        const closeLogin = page
          .locator("dialog.native-sheet-dialog .login-close, dialog.native-sheet-dialog button[aria-label*='Close']")
          .first();
        if (await closeLogin.isVisible().catch(() => false)) {
          await closeLogin.click();
          await page.waitForTimeout(200);
        }
      }

      await page.evaluate(async () => {
        await document.fonts.ready;
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      await page.waitForTimeout(150);

      const mask =
        role === "admin" || role === "support"
          ? [
              page.locator(".adm-user-meta b"),
              page.locator(".adm-queue-info small"),
              page.locator(".adm-act-body small"),
              page.locator(".adm-tech-name-wrap span:last-child"),
              page.locator(".adm-popover-head"),
            ]
          : role === "technician"
            ? [
                page.locator(".tech-brand-copy b"),
                page.locator(".tech-hero-card h1"),
              ]
            : [
                page.locator(".cust-hero h1"),
                page.locator(".cust-notif-badge"),
                page.locator(".cust-search-bar input"),
              ];

      await expect(page).toHaveScreenshot(`${role}-landing-${vp.width}.png`, {
        animations: "disabled",
        mask,
        maxDiffPixelRatio: 0.03,
      });
    });
  }
});
