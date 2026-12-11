# Real-Time Notifications & Role Portal QA Checklist (`docs/realtime-test-checklist.md`)

Use this checklist for local/staging verification after backend or frontend portal deployments:

## 1. Automated Verification Commands
- **Backend Unit + Socket.IO Targeting Suite** (uses local `servigo_test` / `servigo_test_socket`, never production):
  ```bash
  cd backend
  npm test
  ```
- **Frontend TypeScript + Production Bundle Check**:
  ```bash
  cd frontend
  npm run typecheck
  npm run build
  ```
  Confirm `CustomerPortal-*.js` and `AdminPortalEntry-*.js` / `ChartCard-*.js` remain in separate lazy chunks.
- **Playwright Multi-Role & Real-Time Suite** (against local backend + Vite dev):
  ```bash
  cd frontend
  npx playwright test tests/portal-realtime.spec.ts tests/responsive-audit.spec.ts --project=guest --project=customer --project=technician --project=support
  npx playwright test tests/admin-redesign.spec.ts --project=admin
  ```

## 2. Manual Two-Browser Smoke Matrix
1. **Guest Experience**: Load `/` unauthenticated -> verify Customer Home loads without downloading Admin bundles; click **Book a technician** -> Login modal opens -> sign in as Customer -> Booking Wizard opens cleanly preserving intended service selection.
2. **Role Tampering Guard**: With Customer signed in, edit `localStorage.user.role = "admin"`, navigate to `#/admin/dashboard`, and refresh -> verify `/api/customer/me` restores `#/customer/home` immediately.
3. **Strict Dispatch Targeting**:
   - Browser 1: Customer (`#/customer/bookings`), confirms green `Live` badge.
   - Browser 2: Admin (`#/admin/bookings`), Browser 3: Technician A, Browser 4: Technician B.
   - Submit test booking from Customer -> verify Customer + Admin receive toast immediately; Tech A & Tech B receive nothing.
   - Assign test booking to Tech A -> verify **only** Tech A receives `New Job Assigned` + job appears live; Customer sees `Technician Assigned` and stepper updates; Tech B receives nothing.
   - Reassign to Tech B -> verify Tech A receives `booking:unassigned` and job disappears from Tech A queue; Tech B receives `booking:assigned`.
4. **Offline Persistence & Catch-Up**: Disconnect Tech A network (DevTools Offline), trigger assignment/status change, restore network -> verify socket indicator changes `Offline -> Reconnecting... -> Live` and notification + job state sync cleanly from DB.
5. **Account Block Force-Logout**: Block a test user from Admin -> verify active socket receives `session:force-logout`, disconnects immediately, and returns user to public home with login prompt.
