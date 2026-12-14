# ServiGo QA & Polish Changelog (`CHANGELOG-TESTING.md`)

Changes made on branch `dev` during the exhaustive testing, defect-fix, Loader redesign, and mobile Hero optimization pass:

## Test Infrastructure & Fixtures (Local `servigo_test` Only)
- Added `backend/scripts/seed-test-fixtures.js`: deterministic local fixture generator (`servigo_test`, strictly guarded against non-local URIs) seeding `1` admin, `2` support, `6` technicians, `25` customers, `15` services, `20` products, `300` bookings across 120 days, `40` tickets, and `5` notifications.
- Added test-only (`NODE_ENV === "test"`) in-memory OTP capture hook (`backend/services/mailer.js` + `GET /api/__test/otp/:email` & `POST /api/__test/otp/clear` in `backend/app.js`).
- Added `backend/tests/exhaustive.qa.test.js`: 173 granular assertions covering 31-endpoint × 5-role RBAC matrix, field boundary/XSS/SQLi/NoSQL/CSV formula neutralization, OTP lockout, business transition parity, dashboard/report DB math verification, and crash resilience.
- Added `backend/scripts/load/exhaustive-load.js`: autocannon benchmark suite including read/write bursts, idempotent dedupe, atomic booking-assign race, OTP flood cooldown, 20s soak, 2,000-booking pagination/streaming export, 500 concurrent Socket.IO connections across 120 distinct users, reconnect storm, and MongoDB slow-query profiler check.
- Updated `backend/package.json` `test` script to `vitest run --no-file-parallelism` so Vitest suites sharing `servigo_test` run cleanly without fixture collisions.
- Expanded `frontend/tests/exhaustive-fields-e2e.spec.ts` covering email OTP signup + reset flows, Devanagari/injection inputs, booking wizard double-click idempotency, UPI Ref, `PhoneInput` pasted formats, admin drawer validation + `.exe` spoof rejection, Support route guard, Technician modals, Offline recovery, and 3-context real-time Socket.IO room isolation.

## Bugs Fixed
- **`backend/routes/adminRoutes.js`**: Fixed `PATCH /api/admin/services/:id/restore` to restore `isActive: true` alongside `isDeleted: false`.
- **`frontend/src/portals/support/SupportPortalEntry.tsx`**: Normalized disallowed hash URLs (e.g. `#/support/services`) back to `#/support/bookings`.
- **`frontend/src/components/PhoneInput.tsx`**: Fixed pasted `+91` / `0`-prefixed mobile truncation by raising `maxLength` to `18` and stripping country/trunk prefixes to the last 10 digits.
- **`frontend/src/styles/customer.css`**: Added `flex-shrink: 0` on booking wizard fixed chrome and bottom padding inside `.cust-wizard-body` to stop Step 2 footer clipping.
- **`CatalogScreens.tsx`, `PeopleScreens.tsx`, `PhoneBookingScreen.tsx`**: Added `noValidate` to drawer & phone-booking `<form>` elements so ServiGo's inline error messages render cleanly instead of native browser validation bubbles.
- **`frontend/src/portals/customer/CustomerBookingWizard.tsx`**: Capped free-form `issueNotes` (`maxLength={140}`) and clamped `addressLine2` (`<= 180` chars) to satisfy backend Zod limits, and aligned confirmation payment labels to customer-friendly strings (`"Paid"`, `"Pay on visit"`, `"Payment being confirmed"`).
- **`frontend/src/portals/customer/CustomerPortal.tsx`**: Auto-closed booking wizard and notification drawer upon route hash transitions.
- **`frontend/src/portals/customer/CustomerHome.tsx` & `frontend/src/styles/admin.css`**: Fixed two WCAG 2.1 AA axe-core blockers (`scrollable-region-focusable` on `.cust-hscroll` containers and `.adm-bell-badge` color contrast using `--status-danger-fg`).

## Visual Redesign & Media Optimization
- **GearLoader (`frontend/src/components/loading/GearLoader.tsx`, `loading.css`, `App.tsx`, `ui/index.tsx`, `Icons.tsx`, `docs/loader-preview.html`):** Redesigned into a single precision 8-tooth forest-green SVG gear with sweeping lime orbital arc, auto-inverting dark-surface tone, check completion glyph, translucent frosted-glass overlay, staged cold-start boot messages + Retry action, `prefers-reduced-motion` support, and removed unused legacy spinner code.
- **Customer Home Mobile Hero (`CustomerHome.tsx`, `customer.css`, `frontend/public/assets/servigo-technician-*`):** Added responsive `3:2` mobile crop (`480w`/`720w` WebP + JPG, `9.2–16.9 KB`) and compressed desktop WebP/JPG (`960w`, `78.8 KB`) via `<picture>` + `fetchPriority="high"` so mobile Hero + primary CTAs sit cleanly above the fold (`360x740`/`390x844`) with desktop `>= 768px` untouched.
