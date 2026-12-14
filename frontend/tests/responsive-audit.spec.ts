import { expect, test, type Page } from "@playwright/test";

type RoleName = "guest" | "customer" | "technician" | "support" | "admin";

const ROLE_SCREENS: Record<RoleName, string[]> = {
  guest: ["home", "services", "bookings", "support", "account"],
  customer: ["home", "services", "bookings", "support", "account"],
  technician: ["today", "jobs", "earnings", "profile"],
  support: ["bookings", "phone-booking", "technicians", "customers", "tickets", "account"],
  admin: [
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
  ],
};

const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 844, height: 390 },
];

async function navigateTab(page: Page, tabName: string) {
  const navBtn = page
    .locator("nav.bottom-nav button")
    .filter({ hasText: tabName })
    .first();
  if (await navBtn.isVisible().catch(() => false)) {
    await navBtn.click();
    await page.waitForTimeout(250);
    return;
  }
  const drawerBtn = page.locator("#drawer-open");
  if (await drawerBtn.isVisible().catch(() => false)) {
    await drawerBtn.click();
    await page.waitForTimeout(200);
    const dItem = page
      .locator("#servigo-mobile-drawer .drawer-nav-item")
      .filter({ hasText: tabName })
      .first();
    if (await dItem.isVisible().catch(() => false)) {
      await dItem.click();
      await page.waitForTimeout(250);
    }
  }
}

test.describe("Role responsive overflow & console audit", () => {
  for (const vp of VIEWPORTS) {
    test(`all screens pass overflow, target-size, and console checks at ${vp.width}x${vp.height}`, async ({
      page,
    }, testInfo) => {
      const role = (testInfo.project.name as RoleName) || "guest";
      const screens = ROLE_SCREENS[role] || ROLE_SCREENS.guest;

      const consoleErrors: string[] = [];
      const failedRequests: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("response", (res) => {
        if (res.status() >= 400) {
          failedRequests.push(`${res.status()} ${new URL(res.url()).pathname}`);
        }
      });

      await page.setViewportSize(vp);
      await page.goto("/", { waitUntil: "domcontentloaded" });

      if (role === "guest") {
        const closeLogin = page
          .locator("dialog.native-sheet-dialog .login-close, dialog.native-sheet-dialog button[aria-label*='Close']")
          .first();
        if (await closeLogin.isVisible().catch(() => false)) {
          await closeLogin.click();
          await page.waitForTimeout(200);
        }
      }

      for (const screen of screens) {
        await page.keyboard.press("Escape").catch(() => {});
        if (role === "admin") {
          await page.goto(`/#/admin/${screen}`, { waitUntil: "domcontentloaded" });
          await page.locator("#admin-main-content h1").waitFor({ state: "visible", timeout: 12000 });
          await page.waitForTimeout(150);
        } else if (role === "support") {
          await page.goto(`/#/support/${screen}`, { waitUntil: "domcontentloaded" });
          await page.locator("#admin-main-content h1").waitFor({ state: "visible", timeout: 12000 });
          await page.waitForTimeout(150);
        } else if (role === "technician") {
          await page.goto(`/#/technician/${screen}`, { waitUntil: "domcontentloaded" });
          await page.locator(".tech-main").waitFor({ state: "visible", timeout: 12000 });
          await page.waitForTimeout(150);
        } else if (role === "guest" || role === "customer") {
          await page.goto(`/#/customer/${screen}`, { waitUntil: "domcontentloaded" });
          await page.locator(".cust-main").waitFor({ state: "visible", timeout: 12000 });
          await page.waitForTimeout(200);
        } else {
          await navigateTab(page, screen);
        }

        const audit = await page.evaluate(() => {
          const docEl = document.documentElement;
          const clientW = docEl.clientWidth;
          const scrollW = docEl.scrollWidth;

          const contentEl =
            document.querySelector("#admin-main-content") ||
            document.querySelector(".cust-main") ||
            document.querySelector(".tech-main") ||
            document.querySelector(".content");
          const contentLen = contentEl?.textContent?.trim().length ?? 0;

          const tinyControls: string[] = [];
          if (clientW < 768) {
            for (const el of Array.from(
              document.querySelectorAll("button, a, select, input")
            )) {
              const style = window.getComputedStyle(el);
              if (style.display === "none" || style.visibility === "hidden") continue;
              if (
                el instanceof HTMLInputElement &&
                (el.type === "checkbox" || el.type === "radio" || el.type === "file")
              ) {
                continue;
              }
              const rect = el.getBoundingClientRect();
              if (rect.width === 0 || rect.height === 0) continue;
              if (el.closest(".servigo-toast")) continue;
              if (rect.width < 44 || rect.height < 44) {
                const txt = (
                  el.textContent ||
                  el.getAttribute("aria-label") ||
                  ""
                )
                  .trim()
                  .slice(0, 24);
                tinyControls.push(`${el.tagName}:${txt}(${Math.round(rect.width)}x${Math.round(rect.height)})`);
              }
            }
          }

          const tinyText: string[] = [];
          if (clientW <= 768) {
            for (const el of Array.from(
              document.querySelectorAll(
                "p, small, label, button, input, select, td, th, li, span, b"
              )
            )) {
              const style = window.getComputedStyle(el);
              if (style.display === "none" || style.visibility === "hidden") continue;
              const rect = el.getBoundingClientRect();
              if (rect.width === 0 || rect.height === 0) continue;
              const fs = parseFloat(style.fontSize || "14");
              const directText = Array.from(el.childNodes)
                .filter((n) => n.nodeType === 3)
                .map((n) => (n.textContent || "").trim())
                .join("");
              if (directText && fs < 12) {
                tinyText.push(`${el.tagName}:${directText.slice(0, 18)}(${fs}px)`);
              }
            }
          }

          return { clientW, scrollW, contentLen, tinyControls, tinyText };
        });

        expect(
          audit.scrollW,
          `${role}/${screen}@${vp.width}: horizontal overflow (${audit.scrollW} > ${audit.clientW})`
        ).toBeLessThanOrEqual(audit.clientW + 1);
        expect(
          audit.contentLen,
          `${role}/${screen}@${vp.width}: rendered blank page`
        ).toBeGreaterThan(15);
        expect(
          audit.tinyControls,
          `${role}/${screen}@${vp.width}: sub-40px touch controls found`
        ).toEqual([]);
        expect(
          audit.tinyText,
          `${role}/${screen}@${vp.width}: sub-12px text nodes found`
        ).toEqual([]);
      }

      expect(consoleErrors, `${role}@${vp.width}: console errors`).toEqual([]);
      expect(failedRequests, `${role}@${vp.width}: HTTP >= 400 errors`).toEqual([]);
    });
  }
});
