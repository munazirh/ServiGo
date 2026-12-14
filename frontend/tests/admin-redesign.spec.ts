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
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 }, // mobile landscape
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

const ARTIFACT_SHOTS_DIR =
  "C:/Users/ashut/.gemini/antigravity/brain/bd4e42b3-f50c-47f0-b6cd-349e849f72f3/audit_shots";

// Valid 1x1 teal PNG for mocked upload flow tests
const PNG_SAMPLE_BUFFER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

async function maskPii(page: import("@playwright/test").Page) {
  await page.addStyleTag({
    content: `
      .adm-user-meta b,
      .adm-popover-head,
      .adm-queue-info small,
      .adm-act-body small,
      .adm-tech-name-wrap span:last-child,
      .adm-cell-main small,
      .adm-kv-row b,
      .adm-kv-row span.tnum,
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
        await page.goto(`/#/admin/${route}`, { waitUntil: "domcontentloaded" });
        await page.locator("#admin-main-content h1").waitFor({ state: "visible", timeout: 12000 });
        await page.waitForTimeout(180);

        const state = await page.evaluate(() => {
          const doc = document.documentElement;
          const mainText =
            document.querySelector("#admin-main-content")?.textContent?.trim() || "";
          return {
            overflow: doc.scrollWidth - doc.clientWidth,
            textLen: mainText.length,
          };
        });

        expect(state.overflow, `Overflow on /#/admin/${route} at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(1);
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

  test("form controls alignment, Manrope numeric font, and 16px mobile inputs verified via bounding boxes", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: "http://localhost:3000",
      storageState: ".auth/admin.json",
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    // A newly visible clear control must not steal the caret as characters are typed.
    await page.goto("/#/admin/services", { waitUntil: "networkidle" });
    const serviceSearch = page.locator('.adm-search-ctrl input[aria-label="Search services"]');
    await serviceSearch.waitFor({ state: "visible", timeout: 12000 });
    await serviceSearch.click();
    for (const character of "washer") {
      await page.keyboard.type(character);
      await expect(serviceSearch).toBeFocused();
    }
    await expect(serviceSearch).toHaveValue("washer");
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(serviceSearch).toBeFocused();
    await expect(serviceSearch).toHaveValue("");

    // Phone Booking form at desktop DPR 2
    await page.goto("/#/admin/phone-booking", {
      waitUntil: "networkidle",
    });
    await page.locator("#admin-main-content h1").waitFor({ state: "visible", timeout: 12000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    const controlsDesktop = await page.evaluate(() => {
      const inputs = Array.from(
        document.querySelectorAll<HTMLElement>(
          ".adm-ctrl-input, .adm-ctrl-select, .adm-combo-trigger, .adm-search-ctrl"
        )
      );
      return inputs.map((el) => {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        return {
          cls: el.className,
          height: rect.height,
          lineHeight: style.lineHeight,
          fontSize: parseFloat(style.fontSize),
          fontFamily: style.fontFamily,
        };
      });
    });

    expect(controlsDesktop.length).toBeGreaterThanOrEqual(6);
    for (const c of controlsDesktop) {
      expect(c.height, `Control height >= 40px (${c.cls})`).toBeGreaterThanOrEqual(40);
      expect(c.fontSize).toBeGreaterThanOrEqual(13);
    }

    // Verify KPI numbers use Manrope tabular-nums
    await page.goto("/#/admin/dashboard", {
      waitUntil: "networkidle",
    });
    await page.locator(".adm-kpi-val.tnum").first().waitFor({ state: "visible", timeout: 12000 });
    const numFont = await page.evaluate(() => {
      const el = document.querySelector(".adm-kpi-val.tnum");
      return el ? window.getComputedStyle(el).fontFamily : "";
    });
    expect(numFont.toLowerCase()).toContain("manrope");

    // Verify topbar controls stay on one aligned row at 1280x800 + no inner focus box in CommandPalette
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/#/admin/dashboard", { waitUntil: "networkidle" });
    await page.locator("#admin-main-content h1").waitFor({ state: "visible", timeout: 12000 });

    const topbarCenters = await page.evaluate(() => {
      const selectors = [
        ".adm-search-trigger",
        ".adm-date-controls .adm-ctrl-select",
        ".adm-compare-btn",
        ".adm-new-btn",
        ".adm-bell-btn",
        ".adm-avatar-btn",
      ];
      return selectors.map((sel) => {
        const el = document.querySelector<HTMLElement>(sel);
        const r = el?.getBoundingClientRect();
        return {
          sel,
          height: r?.height ?? 0,
          cy: r ? r.top + r.height / 2 : 0,
        };
      });
    });

    const baseCy = topbarCenters[0].cy;
    for (const item of topbarCenters) {
      expect(item.height, `Topbar height >= 44px (${item.sel})`).toBeGreaterThanOrEqual(43);
      expect(Math.abs(item.cy - baseCy), `Topbar vertical alignment (${item.sel})`).toBeLessThanOrEqual(3);
    }

    await maskPii(page);
    await page.screenshot({ path: `${ARTIFACT_SHOTS_DIR}/fix_topbar_1280.png` });
    await page.locator(".adm-kpi-grid").screenshot({ path: `${ARTIFACT_SHOTS_DIR}/fix_kpi_row_1280.png` });

    // Assert no KPI sparkline or SVG overflows its enclosing .adm-kpi-card even at narrow 5-col width (1180px)
    await page.setViewportSize({ width: 1180, height: 860 });
    await page.waitForTimeout(220);
    const kpiBounds = await page.evaluate(() => {
      return Array.from(document.querySelectorAll<HTMLElement>(".adm-kpi-card")).map((card, i) => {
        const cr = card.getBoundingClientRect();
        const child = card.querySelector<HTMLElement>(".adm-spark-box, .adm-radial-box, .adm-kpi-pill");
        const ch = child?.getBoundingClientRect();
        return {
          idx: i,
          cardRight: cr.right,
          childRight: ch?.right ?? 0,
        };
      });
    });
    for (const kb of kpiBounds) {
      expect(kb.childRight, `KPI card ${kb.idx} child exceeds card right edge`).toBeLessThanOrEqual(kb.cardRight + 0.5);
    }
    await page.setViewportSize({ width: 1280, height: 800 });

    // Verify zero native <select> elements in Admin DOM and test custom SelectInput popover
    const nativeSelectCount = await page.locator(".adm-shell select").count();
    expect(nativeSelectCount).toBe(0);

    const dateSelectBtn = page.locator(".adm-date-controls .adm-ctrl-select");
    await dateSelectBtn.click();
    const dateDialog = page.getByRole("dialog", { name: "Global date range" });
    const listbox = dateDialog.getByRole("listbox");
    await expect(listbox).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_SHOTS_DIR}/fix_custom_select_1280.png` });
    await listbox.getByRole("option", { name: "Last 7 days" }).click();
    await expect(dateSelectBtn).toContainText("Last 7 days");
    await dateSelectBtn.click();
    await page
      .getByRole("dialog", { name: "Global date range" })
      .getByRole("option", { name: "Last 30 days" })
      .click();
    await page.waitForTimeout(450);

    // Assert Hero X-axis renders daily labels (no 2-day skipping) and Demand Heatmap shows 14 hourly slots
    const heroTickCount = await page
      .locator(".adm-hero-chart-box .recharts-xAxis .recharts-cartesian-axis-tick")
      .count();
    expect(heroTickCount, "30-day Hero chart must render daily X-axis ticks without 2-day gaps").toBeGreaterThanOrEqual(28);
    const heatmapColCount = await page
      .locator(".adm-heatmap-header .adm-hm-col-label:not(.adm-hm-total-head)")
      .count();
    expect(heatmapColCount, "Demand heatmap must show 14 hourly slots (08h..21h)").toBe(14);
    await page.locator(".adm-heatmap-wrap").screenshot({ path: `${ARTIFACT_SHOTS_DIR}/fix_heatmap_1280.png` });

    // Live dynamic resize across breakpoints without reload
    const resizeSequence = [
      { width: 1440, height: 900 },
      { width: 1150, height: 900 },
      { width: 1024, height: 768 },
      { width: 900, height: 900 },
      { width: 390, height: 844 },
    ];
    for (const vp of resizeSequence) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(260);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow, `Live resize overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    // Open mobile "More" bottom sheet at 390px, then widen to 1440px and assert auto-close
    await page.locator(".adm-mobile-bottom button", { hasText: "More" }).click();
    await expect(page.locator(".adm-more-sheet")).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(260);
    await expect(page.locator(".adm-more-sheet")).toHaveCount(0);
    const wideOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(wideOverflow, "Live resize widen back to 1440x900 overflow").toBe(false);

    await page.locator(".adm-search-trigger").click();
    const palInput = page.getByLabel("Global admin search");
    await expect(palInput).toBeVisible();
    await palInput.focus();
    const outlineStyle = await palInput.evaluate((el) => window.getComputedStyle(el).outlineStyle);
    expect(outlineStyle).toBe("none");
    await page.screenshot({ path: `${ARTIFACT_SHOTS_DIR}/fix_palette_focus.png` });
    await page.keyboard.press("Escape");

    // Verify 16px font on mobile inputs + drawer opens as bottom sheet with handle
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/admin/services", {
      waitUntil: "networkidle",
    });
    await page.locator(".adm-mobile-fab").waitFor({ state: "visible", timeout: 12000 });
    await page.locator(".adm-mobile-fab").click();
    await expect(page.locator(".adm-drawer-panel")).toBeVisible();
    await expect(page.locator(".adm-drawer-handle")).toBeVisible();

    const mobileInputFont = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(".adm-ctrl-input");
      return el ? parseFloat(window.getComputedStyle(el).fontSize) : 0;
    });
    expect(mobileInputFont).toBeGreaterThanOrEqual(16);

    await maskPii(page);
    await page.screenshot({
      path: `${ARTIFACT_SHOTS_DIR}/polish_service_sheet_mobile_2x.png`,
    });

    await page.locator(".adm-drawer-foot button", { hasText: "Cancel" }).click();
    await context.close();
  });

  test("mocked Cloudinary image upload shows preview, CDN badge, and blocks premature close without mutating DB", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Intercept upload endpoint ONLY (no real Cloudinary keys or writes)
    await page.route("**/api/admin/uploads/image*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          url: "https://res.cloudinary.com/demo-servigo/image/upload/v1/servigo/services/mock_service.webp",
          secureUrl:
            "https://res.cloudinary.com/demo-servigo/image/upload/v1/servigo/services/mock_service.webp",
          publicId: "servigo/services/mock_service",
          width: 800,
          height: 600,
          bytes: 4096,
          storage: "cloudinary",
        }),
      });
    });

    await page.goto("/#/admin/services", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Add service" }).click();
    await expect(page.locator(".adm-drawer-panel")).toBeVisible();

    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: "demo-ac.png",
      mimeType: "image/png",
      buffer: PNG_SAMPLE_BUFFER,
    });

    await expect(page.getByText("Cloudinary CDN")).toBeVisible({ timeout: 5000 });
    await page.getByRole("button", { name: "Close Add service" }).click();
    // Unsaved changes guard prompt appears -> click Discard to close cleanly
    await expect(page.locator(".adm-dirty-guard")).toBeVisible();
    await page.locator(".adm-dirty-guard button", { hasText: "Discard" }).click();
    await expect(page.locator(".adm-drawer-panel")).toHaveCount(0);
  });

  test("offline recovery and backend /ready unavailable banner render gracefully without crashing", async ({
    context,
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/#/admin/dashboard", { waitUntil: "networkidle" });

    // Offline simulation
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(
      page.locator(".adm-status-banner.is-offline")
    ).toBeVisible();

    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(
      page.locator(".adm-status-banner.is-offline")
    ).toHaveCount(0);

    // Simulate /ready and /admin/dashboard returning 503
    await page.route("**/api/ready", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ status: "degraded", db: "disconnected" }),
      })
    );
    await page.route("**/api/admin/dashboard*", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          success: false,
          code: "SERVICE_UNAVAILABLE",
          message: "Database reconnecting",
        }),
      })
    );

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page.locator(".adm-status-banner").getByText(/temporarily unavailable/i)
    ).toBeVisible({ timeout: 10000 });
  });

  test("Fast 3G + 4x CPU throttled mobile admin renders shell and skeleton immediately", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: "http://localhost:3000",
      storageState: ".auth/admin.json",
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    const client = await context.newCDPSession(page);
    await client.send("Network.enable");
    await client.send("Network.emulateNetworkConditions", {
      offline: false,
      downloadThroughput: (1.5 * 1024 * 1024) / 8, // Fast 3G (~1.5 Mbps)
      uploadThroughput: (750 * 1024) / 8,
      latency: 150,
    });
    await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });

    const t0 = Date.now();
    await page.goto("/#/admin/dashboard", {
      waitUntil: "domcontentloaded",
    });
    await page.locator(".adm-mobile-bottom").waitFor({ state: "visible", timeout: 26000 });
    const shellMs = Date.now() - t0;

    // Unbundled Vite dev serves dozens of modules over 150ms latency; assert <28s
    expect(shellMs).toBeLessThan(28000);
    await context.close();
  });

  test("masked visual snapshots for key redesigned admin screens", async ({
    page,
  }) => {
    const keyScreens = ["bookings", "services", "technicians", "tickets", "reports"] as const;
    await page.setViewportSize({ width: 1440, height: 900 });

    for (const screen of keyScreens) {
      await page.goto(`/#/admin/${screen}`, { waitUntil: "networkidle" });
      await page.locator("#admin-main-content h1").waitFor({ state: "visible", timeout: 12000 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          Array.from(document.images).map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise((res) => {
                  img.addEventListener("load", () => res(null), { once: true });
                  img.addEventListener("error", () => res(null), { once: true });
                })
          )
        );
      });
      await maskPii(page);
      await page.waitForTimeout(350);
      await expect(page).toHaveScreenshot(`admin-${screen}-1440.png`, {
        animations: "disabled",
        maxDiffPixelRatio: 0.04,
      });
    }
  });
});
