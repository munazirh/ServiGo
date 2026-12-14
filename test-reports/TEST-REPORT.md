# ServiGo Exhaustive QA Test Report

**Branch:** `dev`  
**Environment:** Local MongoDB `127.0.0.1:27017/servigo_test` (zero online DB writes), `NODE_ENV=test` in-memory OTP capture, mocked email/SMS/Cloudinary local fallback.  
**Fixture Seed (`backend/scripts/seed-test-fixtures.js`):** `1` admin, `2` support agents, `6` technicians, `25` customers, `15` services, `20` products, `300` bookings (120-day spread), `40` tickets, `5` notifications.

---

## Executive Summary

| Suite / Check | Scope | Result | Timing | Evidence |
|---|---|---|---|---|
| **Backend Integration & Security (`cd backend && npm test`)** | 6 Vitest suites (`admin.api`, `cloudinary.upload`, `exhaustive.qa`, `final.verification`, `refinement.security`, `socket.notifications`) running sequentially (`--no-file-parallelism`) | **6 / 6 files, 40 / 40 tests PASS (0 failed)** | 20.28s | `backend/tests/*.test.js` |
| **Granular QA Matrix (`test-reports/test-results.json`)** | RBAC (31 endpoints × 5 roles = 155 checks), Field/Injection/CSV/Math/Resilience API checks, Playwright multi-role E2E flows, and suite assertions | **189 / 189 cases PASS (0 failed)** | — | `test-reports/test-results.csv` |
| **API Contract Parity (`npm run check:contracts`)** | Frontend API surface vs backend routers + `Idempotency-Key` + central fetch checks | **63 / 63 calls matched vs 85 routes (PASS)** | < 1s | `frontend/scripts/api-contract-check.mjs` |
| **TypeScript / ESLint / Production Build** | Full React 19 + TS check, ESLint rules, Vite bundle build | **0 TypeScript errors, 0 ESLint errors (10 warnings), clean build** | 6.0s build | `frontend/package.json` |
| **Playwright E2E Matrix (`run-exhaustive-pw.mjs`)** | All 6 Playwright specs across 5 role projects (`guest`, `customer`, `technician`, `support`, `admin`) | **82 passed, 102 cross-role skipped, 0 failed** | 4.7m | `frontend/tests/*.spec.ts` |
| **Local Stress, Scale & Socket Benchmark** | Read/Write bursts, race tests, OTP flood, 20s soak, 2,000-row bookings scale, 500 concurrent WebSockets | **500/500 WebSockets, 0 slow queries (>100ms)** | 2m 11s | `test-reports/LOAD-TEST-REPORT.md` |

---

## Coverage by Role

- **Guest (`auth`, public home, search, brand catalog, email OTP signup & 3-step password reset):** Verified empty/invalid boundary blocks, Devanagari + XSS name sanitization, email OTP capture + wrong-code rejection + verified login, 3-step password reset (`Return to sign in`), zero axe-core WCAG 2.1 AA blockers, responsive `320px..1440px` zero horizontal overflow, and mobile Hero above-the-fold layout (`hero-after-360x740.png`).
- **Customer (`home`, `services`, `4-step wizard`, `bookings`, `support`, `account`, `notifications`):** Verified catalog filter/sort, 4-step booking wizard (note cap, `PhoneInput` `+91`/`0`/noise normalization, `Save address` checkbox visibility, double-click `Idempotency-Key` protection, optional UPI Ref/UTR), My Bookings detail + Cancel dialog dismissal, Support FAQ/ticket submission with Devanagari & escaped `<img src=x>`, Account saved addresses, offline/online resilience without session logout, `503` recovery / `401` forced logout, and axe WCAG 2.1 AA compliance.
- **Technician (`Today`, `Jobs`, `Earnings`, `Profile`):** Verified dashboard & profile rendering across `360..1440` viewports, Decline job reason modal open/dismissal, cash collection confirmation flow, zero axe WCAG 2.1 AA violations, and live room-isolated dispatch updates.
- **Support (`Bookings`, `Phone Booking`, `Technicians` read-only, `Customers`, `Tickets`, `Account`):** Verified capability route guard redirecting `#/support/services` -> `#/support/bookings`, Phone Booking `noValidate` inline field validation, RBAC 403 enforcement on admin-only write/catalog/report endpoints, and zero axe WCAG 2.1 AA violations.
- **Admin (`Dashboard`, `Bookings`, `Phone Booking`, `Services`, `Products`, `Technicians`, `Customers 360`, `Staff`, `Tickets`, `Reports`, `Account`):** Verified `Ctrl+K` Command Palette, Bookings Table/Drawer/Filter/CSV export, Services & Products `noValidate` validation + fake `.exe` MIME upload rejection + mocked Cloudinary flow, Technicians 4-step verification wizard validation, hash route history (`reload` + `goBack()`), Fast 3G mobile shell skeleton timing, masked visual snapshots, axe WCAG 2.1 AA compliance (`0` violations), and **3-context live Socket.IO isolation** (`cust1`, `tech1`, `tech2` open concurrently; job assigned to `tech1` never leaks to `tech2`).

---

## Defects Found & Fixed During QA

| Defect ID | Severity | Component / File | Root Cause | Fix & Verification |
|---|---|---|---|---|
| **DEFECT-001** | S2 (High) | `backend/routes/adminRoutes.js` (`PATCH /services/:id/restore`) | Restoring a soft-deleted service set `isDeleted: false` without restoring `isActive: true`, keeping restored services hidden from customers | Updated `$set` to `{ isDeleted: false, isActive: true, deletedAt: null }` and audit payload; verified in `exhaustive.qa.test.js` (`40/40 PASS`) |
| **DEFECT-002** | S3 (Med) | `frontend/src/portals/support/SupportPortalEntry.tsx` | Support visiting `#/support/services` rendered Bookings UI but left `window.location.hash` at `#/support/services` | Added `useEffect` calling `rawNavigate("bookings")` when `!SUPPORT_ALLOWED_ROUTES.has(rawRoute)`; verified in `SUP-NAV-001` |
| **DEFECT-003** | S3 (Med) | `frontend/src/components/PhoneInput.tsx` | `maxLength={11}` truncated pasted numbers like `+91 98765 43210` / `09876543210` before `onChange` could strip prefixes | Raised `maxLength={18}` and normalized `digits.startsWith("91" \| "0")` to trailing 10 digits; verified in `CUST-BOOK-001` |
| **DEFECT-004** | S3 (Med) | `frontend/src/styles/customer.css` | Wizard header/steps/footer lacked `flex-shrink: 0` and `.cust-wizard-body` lacked bottom spacing, clipping the Step 2 checkbox | Added `flex-shrink: 0` on fixed chrome + `min-height: 0; padding: 18px 18px 28px;` on `.cust-wizard-body` |
| **DEFECT-005** | S3 (Med) | `CatalogScreens.tsx`, `PeopleScreens.tsx`, `PhoneBookingScreen.tsx` | Admin drawer & phone-booking `<form>` tags lacked `noValidate`, allowing native browser tooltips to block `.adm-ctrl-error` | Added `noValidate` on all 4 forms; verified in `ADM-CAT-001`, `ADM-FLOW-001`, `SUP-NAV-001` |
| **DEFECT-006** | S3 (Med) | `frontend/src/portals/customer/CustomerBookingWizard.tsx` | Packing >140-char `issueNotes` into `address.addressLine2` exceeded the 180-char Zod schema limit, and confirmed screen displayed `"Pending verification"` | Added `maxLength={140}`, `.slice(0, 180)`, and updated customer payment wording to `"Paid"` / `"Pay on visit"` / `"Payment being confirmed"` |
| **DEFECT-007** | S3 (Med) | `frontend/src/portals/customer/CustomerPortal.tsx` | Hash navigation across `#/customer/*` kept `CustomerBookingWizard` / notification drawers mounted open | Reset `wizardState` & `notifOpen` in route-change `useEffect` |
| **DEFECT-008** | S2 (High) | `frontend/src/portals/customer/CustomerHome.tsx` | Horizontal scroll shelves (`.cust-hscroll`) lacked `tabIndex={0}`, failing axe-core WCAG 2.1 AA `scrollable-region-focusable` | Added `tabIndex={0}`, `role="region"`, and `aria-label` on all 3 shelves; `chaos-e2e-a11y.spec.ts` `0` violations |
| **DEFECT-009** | S2 (High) | `frontend/src/styles/admin.css` | `.adm-bell-badge` white text on `--orange` failed WCAG AA contrast (`< 4.5:1`) | Switched background to `--status-danger-fg` (`#b42318`); `chaos-e2e-a11y.spec.ts` `0` violations on admin |
| **DEFECT-010** | S4 (Low) | `backend/package.json`, `seed-test-fixtures.js`, `auth.setup.ts` | Parallel Vitest execution raced on shared `servigo_test` DB; equal service `createdAt` randomized grid order; cold setup hit 30s timeout | Configured `--no-file-parallelism` in `npm test`, staggered seeded `createdAt`, raised setup timeout to `60s` |

---

## Visual Improvements Verified (Before & After Screenshots)

- **GearLoader Redesign (`docs/loader-preview.html`):** Replaced dual cartoon gears + separate `[S]` tile (`test-reports/screenshots/loader-before-boot.png`) with a precision 8-tooth forest-green SVG gear + sweeping lime orbit arc, auto-inverting dark-surface tone, check completion state, frosted glass overlay (`loader-after-boot.png`, `loader-after-variants.png`), and `prefers-reduced-motion` static pulse fallback.
- **Customer Home Mobile Hero Optimization:** Generated dedicated `3:2` mobile WebP/JPEG variants (`servigo-technician-mobile-480.webp` at **9.2 KB**, `-720.webp` at **16.9 KB**) and desktop WebP (`-desktop-960.webp` at **78.8 KB**, vs original **1,600 KB** PNG) via `<picture>` + `fetchPriority="high"`. Primary CTAs now fit 100% above the fold on `360x740` and `390x844` (`hero-after-360x740.png` vs `hero-before-360x740.png`), while `1440x900` desktop layout remains visually identical (`hero-after-1440x900.png`).

### Measured Mobile & Desktop Hero Web Vitals (`test-reports/hero-perf-metrics.json`)

| Viewport | Loaded Asset | Natural Dimensions | Overflow X | CTA Bottom vs Fold | FCP | LCP | CLS |
|---|---|---|---|---|---|---|---|
| `320x568` | `servigo-technician-mobile-480.webp` | 320×213 | `false` | 595 / 568 (button visible on scroll, zero crop) | 248ms | 380ms | 0.0000 |
| `360x740` | `servigo-technician-mobile-480.webp` | 360×240 | `false` | 595 / 740 (**above fold**) | 288ms | 428ms | 0.0120 |
| `390x844` | `servigo-technician-mobile-480.webp` | 389×259 | `false` | 571 / 844 (**above fold**) | 280ms | 436ms | 0.0871 |
| `412x915` | `servigo-technician-mobile-480.webp` | 411×274 | `false` | 552 / 915 (**above fold**) | 284ms | 424ms | 0.0000 |
| `768x1024` | `servigo-technician-desktop-960.webp` | 960×1280 | `false` | 512 / 1024 | 268ms | 400ms | 0.0051 |
| `844x390` | `servigo-technician-desktop-960.webp` | 960×1280 | `false` | 514 / 390 | 240ms | 408ms | 0.0038 |
| `1440x900` | `servigo-technician-desktop-960.webp` | 960×1280 | `false` | 515 / 900 | 272ms | 376ms | 0.0003 |
