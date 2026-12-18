import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const CUSTOMER_USER = {
  _id: "cust_ui_001",
  id: "cust_ui_001",
  name: "Test Customer",
  email: "cust@test.servigo.local",
  phone: "+919000000001",
  role: "customer",
  emailVerified: true,
};

const TECH_USER = {
  _id: "tech_ui_001",
  id: "tech_ui_001",
  name: "Test Technician",
  email: "tech@test.servigo.local",
  phone: "+919000000002",
  role: "technician",
  isApproved: true,
  emailVerified: true,
};

const ADMIN_USER = {
  _id: "adm_ui_001",
  id: "adm_ui_001",
  name: "Test Admin",
  email: "admin@test.servigo.local",
  phone: "+919000000003",
  role: "admin",
  isApproved: true,
  emailVerified: true,
};

async function installMockSession(page: Page, user: typeof CUSTOMER_USER | typeof TECH_USER | typeof ADMIN_USER) {
  await page.route("**/socket.io/**", (route) => route.abort());
  await page.routeWebSocket("**/socket.io/**", (ws) => ws.close());
  await page.addInitScript((u) => {
    localStorage.setItem("token", "mock.jwt.token.value");
    localStorage.setItem("user", JSON.stringify(u));
    localStorage.setItem("servigo-login-seen", "1");
    // Mock window.Razorpay Checkout constructor for deterministic UI testing
    (window as unknown as { Razorpay: unknown }).Razorpay = function MockRazorpay(opts: {
      order_id: string;
      handler: (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => void;
    }) {
      return {
        open() {
          window.setTimeout(() => {
            opts.handler({
              razorpay_order_id: opts.order_id,
              razorpay_payment_id: "pay_mock_ui_12345",
              razorpay_signature: "mock_sig_hex_1234567890",
            });
          }, 40);
        },
        on() {},
      };
    };
  }, user);
}

async function assertZeroOverflow(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

async function assertCleanAxe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .disableRules(["color-contrast"])
    .analyze();
  const criticalOrSerious = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious"
  );
  expect(criticalOrSerious).toEqual([]);
}

test.describe("Payments + Variable Pricing UI & A11y Flows", () => {
  test("Public Pay-Link checkout renders amount, verifies Razorpay Checkout cleanly, and fits 360px", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "guest", "Uses isolated mocked APIs under guest project");

    let paid = false;
    await installMockSession(page, CUSTOMER_USER);
    await page.addInitScript(() => {
      localStorage.removeItem("token");
      localStorage.removeItem("user");
    });

    await page.route("**/api/**", async (route) => {
      const url = route.request().url();
      const method = route.request().method();
      if (url.includes("/api/pay-links/tok_demo_123/verify") && method === "POST") {
        paid = true;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            message: "Payment verification recorded.",
            state: "succeeded",
            payment: {
              id: "pay_1",
              _id: "pay_1",
              booking: "bk_1",
              customer: "cust_ui_001",
              purpose: "visit_due",
              method: "online_upi",
              amountPaise: 50000,
              currency: "INR",
              status: "succeeded",
              needsReview: false,
              dueVersion: 1,
              razorpay: { orderId: "order_mock_1", paymentId: "pay_mock_ui_12345" },
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          }),
        });
      }
      if (url.includes("/api/pay-links/tok_demo_123")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            payment: {
              id: "pay_1",
              _id: "pay_1",
              booking: "bk_1",
              customer: "cust_ui_001",
              purpose: "visit_due",
              method: "online_upi",
              amountPaise: 50000,
              currency: "INR",
              status: paid ? "succeeded" : "pending",
              needsReview: false,
              dueVersion: 1,
              razorpay: { orderId: "order_mock_1", paymentId: paid ? "pay_mock_ui_12345" : "" },
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            booking: {
              id: "bk_1",
              serviceName: "AC Full Servicing",
              date: "2027-06-20",
              time: "11:00",
              status: "assigned",
              paymentState: paid ? "paid" : "unpaid",
            },
            orderId: "order_mock_1",
            keyId: "rzp_test_ui_key",
            onlineAvailable: true,
          }),
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    });

    await assertZeroOverflow(page, 360, 740);
    await page.goto("/#/pay/tok_demo_123", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "AC Full Servicing" })).toBeVisible();
    await expect(page.locator(".sg-paylink-amount")).toContainText("500");

    await page.getByRole("button", { name: /Pay ₹500 via Razorpay/i }).click();
    await expect(page.getByText(/Payment confirmed/i)).toBeVisible({ timeout: 5000 });
    await assertZeroOverflow(page, 360, 740);
    await assertCleanAxe(page);
  });

  test("Customer booking detail handles variable pricing approval, cash code confirm & online payment", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "guest", "Uses isolated mocked APIs under guest project");
    await installMockSession(page, CUSTOMER_USER);

    let extraApproved = false;
    let cashConfirmed = false;
    let onlinePaid = false;

    const makeSummary = () => {
      const extras = extraApproved ? 45000 : 0;
      const payable = 100000 + extras;
      const paid = (cashConfirmed ? 50000 : 0) + (onlinePaid ? 95000 : 0);
      const due = Math.max(0, payable - paid);
      return {
        bookingId: "bk_cust_99",
        status: "assigned",
        paymentMethod: "cash",
        paymentStatus: due === 0 ? "paid" : "pending",
        paymentState: due === 0 ? "paid" : paid > 0 ? "partially_paid" : "unpaid",
        dueVersion: 2,
        isLegacy: false,
        finalAmountConfirmedAt: null,
        onlineAvailable: true,
        qrEnabled: false,
        cashCodeEnabled: true,
        requirePaidBeforeComplete: true,
        charges: [
          {
            chargeId: "c1",
            type: "base_service",
            name: "AC Full Servicing",
            amountPaise: 100000,
            status: "applied",
          },
          {
            chargeId: "c2",
            type: "part",
            name: "AC Capacitor 35uF",
            amountPaise: 45000,
            reason: "Replaced faulty capacitor",
            status: extraApproved ? "applied" : "pending_customer_approval",
          },
        ],
        totals: {
          basePaise: 100000,
          extrasPaise: extras,
          discountsPaise: 0,
          payablePaise: payable,
          paidPaise: paid,
          pendingPaise: cashConfirmed ? 0 : 50000,
          duePaise: due,
          overpaidPaise: 0,
          refundedPaise: 0,
        },
        payments: [
          {
            id: "pay_cash_1",
            _id: "pay_cash_1",
            booking: "bk_cust_99",
            customer: "cust_ui_001",
            purpose: "visit_due",
            method: "cash",
            amountPaise: 50000,
            currency: "INR",
            status: cashConfirmed ? "succeeded" : "verifying",
            needsReview: false,
            dueVersion: 2,
            cash: {
              confirmedByCustomer: cashConfirmed,
              confirmCode: cashConfirmed ? undefined : "4821",
            },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          ...(onlinePaid
            ? [
                {
                  id: "pay_onl_1",
                  _id: "pay_onl_1",
                  booking: "bk_cust_99",
                  customer: "cust_ui_001",
                  purpose: "extra_due",
                  method: "online_upi",
                  amountPaise: 95000,
                  currency: "INR",
                  status: "succeeded",
                  needsReview: false,
                  dueVersion: 2,
                  razorpay: { orderId: "ord_1", paymentId: "pay_mock_ui_12345" },
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                },
              ]
            : []),
        ],
        nextAction: "approve_charge",
      };
    };

    const makeBooking = () => {
      const s = makeSummary();
      return {
        _id: "bk_cust_99",
        serviceName: "AC Full Servicing",
        category: "ac",
        location: "Main Road, Godda",
        date: "2027-06-25",
        time: "11:00",
        price: s.totals.payablePaise / 100,
        paymentMethod: "cash",
        paymentStatus: s.paymentStatus,
        paymentState: s.paymentState,
        totals: s.totals,
        charges: s.charges,
        status: "assigned",
      };
    };

    await page.route("**/api/**", async (route) => {
      const url = route.request().url();
      const method = route.request().method();
      if (url.includes("/api/customer/me")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: CUSTOMER_USER }) });
      }
      if (url.includes("/api/services")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
      }
      if (url.includes("/api/products")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
      }
      if (url.includes("/api/notifications")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
      }
      if (url.includes("/api/tickets/me")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
      }
      if (url.includes("/api/bookings/me")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([makeBooking()]) });
      }
      if (url.includes("/api/bookings/bk_cust_99/payment-summary")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(makeSummary()) });
      }
      if (url.includes("/api/bookings/bk_cust_99/charges/c2/respond") && method === "POST") {
        extraApproved = true;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ message: "Approved", totals: makeSummary().totals, paymentState: makeSummary().paymentState }),
        });
      }
      if (url.includes("/api/bookings/bk_cust_99/payments/pay_cash_1/confirm-cash") && method === "POST") {
        cashConfirmed = true;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ message: "Confirmed", totals: makeSummary().totals, paymentState: makeSummary().paymentState }),
        });
      }
      if (url.includes("/api/bookings/bk_cust_99/payments/online") && method === "POST") {
        return route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            payment: { id: "pay_onl_1", _id: "pay_onl_1" },
            orderId: "ord_due_1",
            keyId: "rzp_test_ui",
            amountPaise: makeSummary().totals.duePaise,
            currency: "INR",
          }),
        });
      }
      if (url.includes("/api/payments/pay_onl_1/verify") && method === "POST") {
        onlinePaid = true;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            message: "Verified",
            state: "succeeded",
            payment: { id: "pay_onl_1", _id: "pay_onl_1", status: "succeeded" },
            totals: makeSummary().totals,
            booking: makeBooking(),
          }),
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/customer/bookings/bk_cust_99", { waitUntil: "networkidle" });

    await expect(page.getByText(/Extra work approval needed/i)).toBeVisible({ timeout: 8000 });
    await expect(page.locator(".sg-cash-code-pill")).toContainText("4821");

    await page.getByRole("button", { name: /Approve \(\+₹450\)/i }).click();
    await expect(page.getByText(/Extra work approval needed/i)).toHaveCount(0);

    await page.getByRole("button", { name: /Yes, I paid ₹500/i }).click();
    await expect(page.locator(".sg-cash-code-pill")).toHaveCount(0);

    await page.getByRole("button", { name: /Pay ₹950 online/i }).click();
    await expect(page.getByText(/Fully settled/i)).toBeVisible({ timeout: 5000 });
    await assertZeroOverflow(page, 360, 740);
    await assertCleanAxe(page);
  });

  test("Technician portal billing panel locks Complete until due settled", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "guest", "Uses isolated mocked APIs under guest project");

    // 1. Technician flow check
    await installMockSession(page, TECH_USER);
    await page.route("**/api/**", async (route) => {
      const url = route.request().url();
      if (url.includes("/api/customer/me")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: TECH_USER }) });
      }
      if (url.includes("/api/notifications")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
      }
      if (url.includes("/api/technician/cash-summary")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            collectedPaise: 250000,
            settledPaise: 100000,
            cashInHandPaise: 150000,
            collectedCount: 3,
            settlements: [],
            recentCash: [],
          }),
        });
      }
      if (url.includes("/api/technician/dashboard")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            profile: { name: "Test Tech", email: TECH_USER.email, phone: TECH_USER.phone, skills: ["AC"], city: "Godda", availability: { monday: true } },
            stats: { activeJobs: 1, completedJobs: 2, totalEarnings: 2500 },
            assignedJobs: [
              {
                _id: "bk_tech_1",
                serviceName: "AC Full Servicing",
                category: "ac",
                location: "Station Road",
                date: "2027-06-25",
                time: "12:00",
                price: 1000,
                paymentMethod: "cash",
                paymentStatus: "pending",
                paymentState: "unpaid",
                charges: [{ chargeId: "b1", type: "base_service", name: "AC Full Servicing", amountPaise: 100000, status: "applied" }],
                totals: { basePaise: 100000, extrasPaise: 0, discountsPaise: 0, payablePaise: 100000, paidPaise: 0, pendingPaise: 0, duePaise: 100000, overpaidPaise: 0, refundedPaise: 0 },
                status: "assigned",
                technicianAction: "accepted",
              },
            ],
            historyJobs: [],
          }),
        });
      }
      if (url.includes("/api/bookings/bk_tech_1/payment-summary")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            bookingId: "bk_tech_1",
            status: "assigned",
            paymentMethod: "cash",
            paymentStatus: "pending",
            paymentState: "unpaid",
            dueVersion: 1,
            isLegacy: false,
            finalAmountConfirmedAt: null,
            charges: [{ chargeId: "b1", type: "base_service", name: "AC Full Servicing", amountPaise: 100000, status: "applied" }],
            totals: { basePaise: 100000, extrasPaise: 0, discountsPaise: 0, payablePaise: 100000, paidPaise: 0, pendingPaise: 0, duePaise: 100000, overpaidPaise: 0, refundedPaise: 0 },
            payments: [],
            nextAction: "pay_due",
            onlineAvailable: true,
            qrEnabled: false,
            cashCodeEnabled: true,
            requirePaidBeforeComplete: true,
          }),
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    });

    await assertZeroOverflow(page, 360, 740);
    await page.goto("/#/technician/today", { waitUntil: "networkidle" });
    await expect(page.getByText(/Billing & payment/i)).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole("button", { name: /Complete job/i })).toBeDisabled();
    await expect(page.getByText(/Collect & verify ₹1,000 due first/i)).toBeVisible();
    await assertZeroOverflow(page, 360, 740);
    await page.screenshot({
      path: "C:/Users/ashut/.gemini/antigravity/brain/bd4e42b3-f50c-47f0-b6cd-349e849f72f3/scratch/verify_tech_billing_360.png",
      fullPage: true,
    });
    await assertCleanAxe(page);
  });

  test("Admin Payments & Ledger screen renders ledger, reconciliation queue & cash settlements across 768/1440px", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "guest", "Uses isolated mocked APIs under guest project");

    await installMockSession(page, ADMIN_USER);
    await page.route("**/api/**", async (route) => {
      const url = route.request().url();
      if (url.includes("/api/customer/me")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: ADMIN_USER }) });
      }
      if (url.includes("/api/admin/payments/reconciliation")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            gateway: { configured: true, webhookConfigured: true, qrEnabled: false },
            summaryByStatus: [],
            flagged: [],
            pendingOnline: [],
            recentWebhooks: [],
          }),
        });
      }
      if (url.includes("/api/admin/technicians/cash-ledger")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            items: [{ technicianId: "tech_ui_001", name: "Test Tech", phone: "+919000000002", city: "Godda", collectedPaise: 250000, settledPaise: 100000, cashInHandPaise: 150000, cashPaymentsCount: 3, lastSettledAt: null }],
            totalCashInHandPaise: 150000,
            settlements: [],
          }),
        });
      }
      if (url.includes("/api/admin/payments")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            items: [
              {
                id: "pay_adm_1",
                _id: "pay_adm_1",
                booking: "bk_1",
                customer: "cust_1",
                purpose: "prepaid",
                method: "online_upi",
                amountPaise: 100000,
                currency: "INR",
                status: "succeeded",
                needsReview: false,
                dueVersion: 1,
                razorpay: { orderId: "order_abc", paymentId: "pay_xyz" },
                bookingInfo: { id: "bk_1", serviceName: "AC Full Servicing" },
                customerInfo: { id: "cust_1", name: "Test Customer", phone: "+919000000001" },
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
            total: 1,
            page: 1,
            limit: 20,
            totalPages: 1,
          }),
        });
      }
      if (url.includes("/api/admin/dashboard") || url.includes("/api/admin/analytics")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/#/admin/payments", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Payments & Ledger" })).toBeVisible({ timeout: 8000 });
    await expect(page.getByText("AC Full Servicing")).toBeVisible();
    await page.screenshot({
      path: "C:/Users/ashut/.gemini/antigravity/brain/bd4e42b3-f50c-47f0-b6cd-349e849f72f3/scratch/verify_admin_payments_1440.png",
    });
    await page.getByRole("tab", { name: /Technician cash & settlements/i }).click();
    await expect(page.getByText(/Total cash with technicians/i)).toBeVisible();
    await assertZeroOverflow(page, 768, 1024);
    await assertZeroOverflow(page, 1440, 900);
    await assertCleanAxe(page);
  });

  test("Admin Booking Drawer displays unified compact Billing & payments card with real buttons", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "guest", "Uses isolated mocked APIs under guest project");
    await installMockSession(page, ADMIN_USER);

    const sampleBooking = {
      _id: "bk_drawer_1",
      serviceName: "AC Installation",
      category: "ac",
      location: "Godda Sector 1",
      date: "2027-06-25",
      time: "16:00",
      price: 1599,
      paymentMethod: "upi",
      paymentStatus: "paid",
      paymentVerifiedAt: new Date().toISOString(),
      paymentState: "paid",
      status: "pending",
      user: { _id: "u1", name: "SAK", phone: "+911234567894", email: "sak@servigo.me" },
    };

    await page.route("**/api/**", async (route) => {
      const url = route.request().url();
      if (url.includes("/api/customer/me")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: ADMIN_USER }) });
      }
      if (url.includes("/api/admin/bookings/bk_drawer_1")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ booking: sampleBooking, audits: [] }) });
      }
      if (url.includes("/api/bookings/bk_drawer_1/payment-summary")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            bookingId: "bk_drawer_1",
            status: "pending",
            paymentMethod: "upi",
            paymentStatus: "paid",
            paymentState: "paid",
            dueVersion: 2,
            isLegacy: false,
            finalAmountConfirmedAt: null,
            onlineAvailable: true,
            qrEnabled: false,
            cashCodeEnabled: true,
            requirePaidBeforeComplete: true,
            charges: [
              { chargeId: "c1", type: "base_service", name: "AC Installation", amountPaise: 109900, status: "applied" },
              { chargeId: "c2", type: "part", name: "Copper piping 1.5m", amountPaise: 50000, reason: "Extra length needed", status: "applied" },
            ],
            totals: { basePaise: 109900, extrasPaise: 50000, discountsPaise: 0, payablePaise: 159900, paidPaise: 159900, pendingPaise: 0, duePaise: 0, overpaidPaise: 0, refundedPaise: 0 },
            payments: [
              { id: "p1", _id: "p1", booking: "bk_drawer_1", customer: "u1", purpose: "manual", method: "manual", amountPaise: 159900, currency: "INR", status: "succeeded", needsReview: false, dueVersion: 2, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
            ],
            nextAction: "confirm_final_amount",
          }),
        });
      }
      if (url.includes("/api/admin/bookings")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([sampleBooking]) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    });

    await page.setViewportSize({ width: 430, height: 900 });
    await page.goto("/#/admin/bookings?id=bk_drawer_1", { waitUntil: "networkidle" });
    const billingHeading = page.getByRole("heading", { name: "Billing & payments" });
    await expect(billingHeading).toBeVisible({ timeout: 8000 });
    await billingHeading.scrollIntoViewIfNeeded();
    const addChargeBtn = page.getByRole("button", { name: "+ Add charge" });
    await expect(addChargeBtn).toBeVisible();
    const box = await addChargeBtn.boundingBox();
    expect(box?.height || 0).toBeGreaterThanOrEqual(40);
    await page.screenshot({
      path: "C:/Users/ashut/.gemini/antigravity/brain/bd4e42b3-f50c-47f0-b6cd-349e849f72f3/scratch/verify_admin_drawer_430.png",
    });
    await assertCleanAxe(page);
  });
});
