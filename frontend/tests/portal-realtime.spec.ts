import { expect, test } from "@playwright/test";

test.describe("Multi-role real-time portal & isolation suite", () => {
  test("customer bundle isolation & server-verified role guard block localStorage tampering", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "customer", "Runs under customer storageState");

    const forbiddenChunks: string[] = [];
    page.on("response", (res) => {
      const url = res.url();
      if (/\.(js|css)(\?|$)/.test(url) && /AdminPortal|DashboardScreen|ChartCard|TechnicianPortal|SupportPortal/i.test(url)) {
        forbiddenChunks.push(url);
      }
    });

    // Tamper localStorage user.role to admin before loading
    await page.addInitScript(() => {
      try {
        const raw = localStorage.getItem("user");
        if (raw) {
          const parsed = JSON.parse(raw);
          localStorage.setItem("user", JSON.stringify({ ...parsed, role: "admin" }));
        }
      } catch {
        // ignore parse errors
      }
    });

    await page.goto("/#/admin/dashboard", { waitUntil: "networkidle" });

    // /api/customer/me authoritative server role overrides back to customer portal
    await expect(page.locator(".cust-main")).toBeVisible({ timeout: 12000 });
    await expect(page.locator(".adm-shell")).toHaveCount(0);
    expect(page.url()).toContain("#/customer/");
    expect(forbiddenChunks).toEqual([]);
  });

  test("customer 4-step booking wizard & responsive 412x915 layout stay zero-overflow", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "customer", "Runs under customer storageState");

    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto("/#/customer/home", { waitUntil: "networkidle" });

    await page.locator("button:has-text('Book a technician')").first().click();
    const wizard = page.locator(".cust-wizard-panel");
    await expect(wizard).toBeVisible({ timeout: 8000 });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // Step 1 -> Step 2 (Address)
    await wizard.locator("button:has-text('Continue')").click();
    await expect(wizard.locator("h2, b, label").filter({ hasText: /Address|House|Street/i }).first()).toBeVisible();

    // Cancel without mutating online/local database
    await wizard.locator("button[aria-label='Close booking wizard'], button:has-text('Cancel')").first().click();
    await expect(wizard).toHaveCount(0);
  });

  test("live Socket.IO notifications update customer and admin portals without page refresh", async ({
    browser,
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "customer", "Runs multi-context test once on customer project");

    // Get customer auth token from current storageState context
    await page.goto("/#/customer/bookings", { waitUntil: "networkidle" });
    await expect(page.locator(".cust-live-dot")).toContainText(/Live|Connecting/i, { timeout: 10000 });

    const customerToken = await page.evaluate(() => localStorage.getItem("token"));
    expect(customerToken).toBeTruthy();

    // Open second isolated browser context logged in as Admin
    const adminCtx = await browser.newContext({ storageState: ".auth/admin.json" });
    const adminPage = await adminCtx.newPage();
    await adminPage.goto("/#/admin/dashboard", { waitUntil: "networkidle" });
    const adminToken = await adminPage.evaluate(() => localStorage.getItem("token"));
    expect(adminToken).toBeTruthy();

    // Look up one active service + technician for isolated test booking, then cancel at end
    const servicesRes = await page.request.get("/api/services");
    const servicesList = (await servicesRes.json()) as { _id: string; name: string }[];
    expect(servicesList.length).toBeGreaterThan(0);

    const providersRes = await adminPage.request.get("/api/admin/providers", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const providersList = (await providersRes.json()) as { _id: string; isApproved: boolean; isBlocked?: boolean }[];
    const approvedTech = providersList.find((p) => p.isApproved && !p.isBlocked);

    const createRes = await page.request.post("/api/bookings", {
      headers: { Authorization: `Bearer ${customerToken}` },
      data: {
        serviceId: servicesList[0]._id,
        location: "ZZ TEST - delete me, Main Road Godda",
        date: "2027-02-20",
        time: "11:00",
        paymentMethod: "cash",
      },
    });
    expect(createRes.status()).toBe(201);
    const createdBooking = (await createRes.json()) as { _id: string; serviceName: string };

    // Assert BOTH Customer & Admin receive live notification toasts without reloading
    await expect(page.locator(".servigo-toast")).toContainText(/Booking Confirmed/i, { timeout: 8000 });
    await expect(adminPage.locator(".servigo-toast")).toContainText(/New Booking Placed/i, { timeout: 8000 });

    if (approvedTech) {
      const assignRes = await adminPage.request.patch(
        `/api/admin/bookings/${createdBooking._id}/assign`,
        {
          headers: { Authorization: `Bearer ${adminToken}` },
          data: { technicianId: approvedTech._id },
        }
      );
      expect(assignRes.ok()).toBeTruthy();
      await expect(page.locator(".servigo-toast")).toContainText(/Technician Assigned/i, {
        timeout: 8000,
      });
    }

    // Cancel the ZZ TEST booking so local DB remains clean
    const cancelRes = await adminPage.request.patch(
      `/api/admin/bookings/${createdBooking._id}/status`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
        data: { status: "cancelled", reason: "ZZ TEST cleanup" },
      }
    );
    expect(cancelRes.ok()).toBeTruthy();

    await adminCtx.close();
  });

  test("technician and support portals render all routes with zero overflow and console errors", async ({
    page,
  }, testInfo) => {
    const role = testInfo.project.name;
    test.skip(role !== "technician" && role !== "support", "Runs under technician and support storageState");

    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const hashRoutes =
      role === "technician"
        ? ["#/technician/today", "#/technician/jobs", "#/technician/earnings", "#/technician/profile"]
        : [
            "#/support/bookings",
            "#/support/phone-booking",
            "#/support/technicians",
            "#/support/customers",
            "#/support/tickets",
            "#/support/account",
          ];
    const markerSelector = role === "technician" ? ".tech-main" : "#admin-main-content";

    for (const vp of [
      { width: 360, height: 740 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      for (const h of hashRoutes) {
        await page.goto(`/${h}`, { waitUntil: "networkidle" });
        await expect(page.locator(markerSelector)).toBeVisible({ timeout: 10000 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow, `${role} ${h} @ ${vp.width}`).toBeLessThanOrEqual(0);
      }
    }
    expect(consoleErrors).toEqual([]);
  });
});
