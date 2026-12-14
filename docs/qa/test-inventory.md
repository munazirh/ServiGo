# ServiGo Exhaustive Test Inventory (`docs/qa/test-inventory.md`)

Complete catalog of backend endpoints, frontend screens/containers/actions across all 5 roles (`guest`, `customer`, `technician`, `support`, `admin`), and every form field with assigned `<ROLE>-<SCREEN>-<NNN>` Test Case IDs.

---

## 1. Backend Endpoint & RBAC Matrix (76 Router Endpoints + System Routes)

| ID | Method | Path | Allowed Roles | Source |
|---|---|---|---|---|
| API-SYS-001 | GET | `/health`, `/api/health` | Public | `backend/app.js` |
| API-SYS-002 | GET | `/ready`, `/api/ready` | Public | `backend/app.js` |
| API-SYS-003 | GET | `/uploads/:file` | Public static (no KYC files, `nosniff`) | `backend/app.js` |
| API-SYS-004 | GET | `/api/debug/ip` | Dev-only (`NODE_ENV=development`) | `backend/app.js` |
| API-AUTH-001 | POST | `/api/customer/register` | Public | `customerRoutes.js` |
| API-AUTH-002 | POST | `/api/technician/register` | Public -> disabled/403 (admin-only creation) | `customerRoutes.js` |
| API-AUTH-003 | POST | `/api/customer/login` | Public | `customerRoutes.js` |
| API-AUTH-004 | POST | `/api/auth/login` | Public | `authRoutes.js` |
| API-AUTH-005 | POST | `/api/customer/reset-password` | Deprecated/410 -> use Email OTP | `customerRoutes.js` |
| API-AUTH-006 | POST | `/api/auth/otp/request` | Public (`signup_verify` \| `password_reset`) | `authRoutes.js` |
| API-AUTH-007 | POST | `/api/auth/otp/verify` | Public | `authRoutes.js` |
| API-CUST-001 | GET | `/api/customer/me` | Authenticated | `customerRoutes.js` |
| API-CUST-002 | GET | `/api/customer/profile` | Authenticated (deprecated alias) | `customerRoutes.js` |
| API-CAT-001 | GET | `/api/services` | Public | `serviceRoutes.js` |
| API-CAT-002 | POST | `/api/services/seed` | Admin | `serviceRoutes.js` |
| API-CAT-003 | GET | `/api/products` | Public | `productRoutes.js` |
| API-CAT-004 | GET | `/api/products/:id` | Public | `productRoutes.js` |
| API-CAT-005 | POST | `/api/products/add` | Admin (deprecated alias) | `productRoutes.js` |
| API-CAT-006 | PUT | `/api/products/:id` | Admin | `productRoutes.js` |
| API-CAT-007 | DELETE | `/api/products/:id` | Admin | `productRoutes.js` |
| API-BOOK-001 | POST | `/api/bookings` | Authenticated (requires `Idempotency-Key`) | `bookingRoutes.js` |
| API-BOOK-002 | GET | `/api/bookings/me` | Authenticated | `bookingRoutes.js` |
| API-BOOK-003 | PATCH | `/api/bookings/:id/review` | Authenticated (owner completed booking) | `bookingRoutes.js` |
| API-BOOK-004 | PATCH | `/api/bookings/:id/payment-reference` | Authenticated (owner before verified paid) | `bookingRoutes.js` |
| API-BOOK-005 | PATCH | `/api/bookings/:id/status` | Authenticated (owner cancel \| staff transition) | `bookingRoutes.js` |
| API-NOTIF-001 | GET | `/api/notifications/me` | Authenticated | `notificationRoutes.js` |
| API-NOTIF-002 | GET | `/api/notifications` | Authenticated | `notificationRoutes.js` |
| API-NOTIF-003 | GET | `/api/notifications/unread-count` | Authenticated | `notificationRoutes.js` |
| API-NOTIF-004 | PATCH | `/api/notifications/read-all` | Authenticated | `notificationRoutes.js` |
| API-NOTIF-005 | PATCH | `/api/notifications/:id/read` | Authenticated | `notificationRoutes.js` |
| API-TCK-001 | POST | `/api/tickets` | Authenticated | `ticketRoutes.js` |
| API-TCK-002 | GET | `/api/tickets/my-tickets` | Authenticated | `ticketRoutes.js` |
| API-TCK-003 | GET | `/api/tickets/:id` | Authenticated (owner or admin/support) | `ticketRoutes.js` |
| API-TCK-004 | GET | `/api/tickets-admin/all` | Admin, Support (deprecated alias) | `ticketRoutes.js` |
| API-TCK-005 | PATCH | `/api/tickets-admin/:id/status` | Admin, Support | `ticketRoutes.js` |
| API-TCK-006 | PATCH | `/api/tickets-admin/:id/assign` | Admin, Support | `ticketRoutes.js` |
| API-TECH-001 | GET | `/api/technician/dashboard` | Technician | `technicianRoutes.js` |
| API-TECH-002 | PATCH | `/api/technician/services` | Technician | `technicianRoutes.js` |
| API-TECH-003 | PATCH | `/api/technician/availability` | Technician | `technicianRoutes.js` |
| API-TECH-004 | PATCH | `/api/technician/bookings/:id/action` | Technician | `technicianRoutes.js` |
| API-ADM-001 | GET | `/api/admin/dashboard` | Admin | `adminAnalyticsRoutes.js` |
| API-ADM-002 | GET | `/api/admin/reports/:type` | Admin | `adminAnalyticsRoutes.js` |
| API-ADM-003 | GET | `/api/admin/reports/:type/export` | Admin | `adminAnalyticsRoutes.js` |
| API-ADM-004 | GET | `/api/admin/activity` | Admin | `adminAnalyticsRoutes.js` |
| API-ADM-005 | GET | `/api/admin/audit` | Admin | `adminAnalyticsRoutes.js` |
| API-ADM-006 | GET | `/api/admin/search` | Admin | `adminAnalyticsRoutes.js` |
| API-ADM-007 | GET | `/api/admin/analytics` | Admin (deprecated alias) | `admin/analytics.js` |
| API-ADM-008 | POST | `/api/admin/uploads/image` | Admin | `admin/uploads.js` |
| API-ADM-009 | POST | `/api/admin/uploads/document` | Admin | `admin/uploads.js` |
| API-ADM-010 | POST | `/api/admin/upload` | Admin, Support (legacy) | `admin/uploads.js` |
| API-ADM-011 | GET | `/api/admin/services` | Admin, Support | `admin/services.js` |
| API-ADM-012 | POST | `/api/admin/services` | Admin | `admin/services.js` |
| API-ADM-013 | PUT | `/api/admin/services/:id` | Admin | `admin/services.js` |
| API-ADM-014 | PATCH | `/api/admin/services/:id/toggle` | Admin | `admin/services.js` |
| API-ADM-015 | DELETE | `/api/admin/services/:id` | Admin | `admin/services.js` |
| API-ADM-016 | PATCH | `/api/admin/services/:id/restore` | Admin | `admin/services.js` |
| API-ADM-017 | GET | `/api/admin/products` | Admin | `admin/products.js` |
| API-ADM-018 | PATCH | `/api/admin/products/:id/restore` | Admin | `admin/products.js` |
| API-ADM-019 | GET | `/api/admin/bookings` | Admin, Support | `admin/bookings.js` |
| API-ADM-020 | GET | `/api/admin/bookings/export` | Admin, Support | `admin/bookings.js` |
| API-ADM-021 | GET | `/api/admin/bookings/:id` | Admin, Support | `admin/bookings.js` |
| API-ADM-022 | PATCH | `/api/admin/bookings/:id/notes` | Admin, Support | `admin/bookings.js` |
| API-ADM-023 | PATCH | `/api/admin/bookings/:id/status` | Admin, Support | `admin/bookings.js` |
| API-ADM-024 | PATCH | `/api/admin/bookings/:id/payment` | Admin, Support | `admin/bookings.js` |
| API-ADM-025 | PATCH | `/api/admin/bookings/:id/assign` | Admin, Support | `admin/bookings.js` |
| API-ADM-026 | POST | `/api/admin/bookings/bulk` | Admin, Support | `admin/bookings.js` |
| API-ADM-027 | GET | `/api/admin/providers` | Admin, Support | `admin/technicians.js` |
| API-ADM-028 | POST | `/api/admin/providers` | Admin | `admin/technicians.js` |
| API-ADM-029 | GET | `/api/admin/providers/:id` | Admin | `admin/technicians.js` |
| API-ADM-030 | GET | `/api/admin/providers/:id/document-url` | Admin | `admin/technicians.js` |
| API-ADM-031 | GET | `/api/admin/providers/:id/document-file` | Signed HMAC URL | `admin/technicians.js` |
| API-ADM-032 | PATCH | `/api/admin/providers/:id/approval` | Admin | `admin/technicians.js` |
| API-ADM-033 | GET | `/api/admin/users` | Admin, Support | `admin/people.js` |
| API-ADM-034 | GET | `/api/admin/users/:id/360` | Admin, Support | `admin/people.js` |
| API-ADM-035 | PATCH | `/api/admin/users/:id/block` | Admin | `admin/people.js` |
| API-ADM-036 | POST | `/api/admin/staff/support` | Admin | `admin/people.js` |
| API-ADM-037 | GET | `/api/admin/support/customers/search` | Admin, Support | `admin/support.js` |
| API-ADM-038 | GET | `/api/admin/support/customers/profile` | Admin, Support | `admin/support.js` |
| API-ADM-039 | POST | `/api/admin/support/bookings/caller` | Admin, Support | `admin/support.js` |
| API-ADM-040 | GET | `/api/admin/tickets` | Admin, Support | `admin/tickets.js` |

---

## 2. Frontend Screen, Container & Field Inventory by Role

### A. Guest & Shared Auth (`LoginPanel.tsx`, `CustomerHome.tsx`, `CustomerServiceCatalog.tsx`, `CustomerSupport.tsx`)

| Case ID | Screen / Container | Field / Control | Type | Frontend + Backend Validation | Endpoint |
|---|---|---|---|---|---|
| GUEST-AUTH-001 | Sign In Dialog (`LoginPanel`) | Email or mobile number (`#login-identifier`) | `text` / `inputMode="email"` | Required, trimmed, matches email or 10-digit/+91 phone | `POST /api/customer/login` |
| GUEST-AUTH-002 | Sign In Dialog (`LoginPanel`) | Password (`#login-password`) + Show/Hide toggle | `password`/`text` | Required, checked via bcrypt/loginGuard | `POST /api/customer/login` |
| GUEST-AUTH-003 | Sign In Dialog (`LoginPanel`) | Keep email remembered + Sign in securely | checkbox btn + submit | Disabled while pending; single submit | `POST /api/customer/login` |
| GUEST-REG-001 | Create Account (`LoginPanel`) | Full name (`#reg-name`) | `text` | Required, trimmed min 2 chars, max 100 | `POST /api/customer/register` |
| GUEST-REG-002 | Create Account (`LoginPanel`) | Mobile number (`#reg-phone`) | `tel` / `inputMode="tel"` | Exact 10 digits (`+91` prepended) | `POST /api/customer/register` |
| GUEST-REG-003 | Create Account (`LoginPanel`) | Email address (`#reg-email`) | `email` | Valid normalized email | `POST /api/customer/register` |
| GUEST-REG-004 | Create Account (`LoginPanel`) | Create password (`#reg-password`) | `password`/`text` | Min 8 chars, strong password rules | `POST /api/customer/register` |
| GUEST-REG-005 | Create Account (`LoginPanel`) | Confirm password (`#reg-confirm`) | `password`/`text` | Matches password + Terms checkbox checked | `POST /api/customer/register` |
| GUEST-OTP-001 | Signup/Reset OTP (`LoginPanel`) | 6-digit OTP inputs (`SixDigitOtpInput`) | 6x `numeric` boxes | Paste 6 digits, auto-advance, backspace, max 5 attempts, 60s resend cooldown | `POST /api/auth/otp/verify`, `POST /api/auth/otp/request` |
| GUEST-RST-001 | Forgot Password (`LoginPanel`) | Reset Email (`#reset-email`) | `email` | Valid email; uniform 200 response on request; admin/support excluded | `POST /api/auth/otp/request` |
| GUEST-RST-002 | Forgot Password (`LoginPanel`) | New password (`#reset-new-password`) & Confirm | `password`/`text` | Strong >= 8 char policy + matches; revokes prior JWTs | `POST /api/customer/reset-password` / OTP complete |
| GUEST-HOME-001 | Customer Home | Home search bar + suggestions | `search` | Rotates prompt when visible/active, filters services client-side | `GET /api/services` |
| GUEST-HOME-002 | Customer Home | Brand filter (`#cust-brand-filter`) & marquee | `search` | Case-insensitive filter, marquee pauses when hidden/reduced motion | Client catalog |
| GUEST-CAT-001 | Service Catalog | Catalog search (`#cust-cat-search`) & Sort (`#cust-cat-sort`) & category pills | `search` + `select` + buttons | Filters active non-deleted services, sorts price/ETA/name | `GET /api/services`, `GET /api/products` |
| GUEST-CAT-002 | Service Detail Sheet/Modal | Book action -> redirects/opens auth for Guest | button | Preserves intended booking destination after login | UI routing -> `LoginPanel` |

### B. Customer Portal (`CustomerBookingWizard.tsx`, `CustomerBookings.tsx`, `CustomerSupport.tsx`, `CustomerAccount.tsx`, `CustomerNotificationsPanel.tsx`)

| Case ID | Screen / Container | Field / Control | Type | Frontend + Backend Validation | Endpoint |
|---|---|---|---|---|---|
| CUST-BOOK-001 | Booking Wizard Step 1 | Category (`#bw-cat`), Service (`#bw-srv`), Issue notes (`#bw-notes`) | `select`, `select`, `textarea` | Required active service; notes optional trimmed string | `GET /api/services` |
| CUST-BOOK-002 | Booking Wizard Step 2 | Full name (`#bw-name`), Mobile (`#bw-phone` `PhoneInput`), Address (`#bw-line1`), Subcity (`#bw-subcity`), Pincode (`#bw-pin`), Landmark (`#bw-landmark`), GPS button, Save address toggle | `text`, `tel`, `text`, `select`, `numeric(6)`, `text`, `checkbox` | Required name/10-digit phone/line1; 6-digit pincode; GPS denied handled calmly | Local draft + `POST /api/bookings` |
| CUST-BOOK-003 | Booking Wizard Step 3 | Date & time slot chips | buttons | Past slots disabled; unavailable slots greyed | `POST /api/bookings` |
| CUST-BOOK-004 | Booking Wizard Step 4 | Payment mode (`cash`/`upi`/`card`), UPI Transaction ID/UTR (`#bw-upi-ref`), Confirm booking | radio + `text(30)` + submit | Optional 8–30 alphanumeric UTR; `Idempotency-Key` prevents double create; price taken from server | `POST /api/bookings` |
| CUST-LIST-001 | My Bookings | Tabs (`Ongoing`, `Past`, `Cancelled`), Detail panel, Load more | tabs + button | Pagination (`page`/`limit`), stepper matches real backend statuses | `GET /api/bookings/me` |
| CUST-LIST-002 | My Bookings Detail | UPI reference inline edit | `text(30)` + Save | Validated `^[A-Za-z0-9_-]{8,30}$`; disabled once `paymentStatus === "paid"` | `PATCH /api/bookings/:id/payment-reference` |
| CUST-LIST-003 | Cancel Booking Dialog | Cancellation reason (`#cust-cancel-reason`) + ConfirmDialog | `text` + `ConfirmDialog` | Cancel button triggers status update; updates list + socket | `PATCH /api/bookings/:id/status` |
| CUST-LIST-004 | Review Dialog/Form | Rating stars (`1–5`) + review text (`#cust-review-note`) | rating + `textarea` | Allowed on completed bookings; sanitized | `PATCH /api/bookings/:id/review` |
| CUST-SUP-001 | Support Tab | Linked booking (`#cs-bk`), Category (`#cs-cat`), Priority (`#cs-prio`), Subject (`#cs-title`), Details (`#cs-desc`) | 3x `select`, `text`, `textarea` | Subject & description required; lists own tickets with status | `POST /api/tickets`, `GET /api/tickets/my-tickets` |
| CUST-SUP-002 | Support FAQs | FAQ search (`#cs-faq-q`), Call/WhatsApp links | `search` | Filters FAQ items client-side cleanly | Client UI |
| CUST-ACCT-001 | Account Saved Addresses | Label (`#ca-lbl`), Pincode (`#ca-pin`), Address (`#ca-l1`), City (`#ca-city`), State (`#ca-state`), Delete confirm, Sign out confirm | inputs + `ConfirmDialog` | 6-digit numeric pincode; persisted cleanly on device | Client storage / `GET /api/customer/me` |
| CUST-NOTIF-001 | Notifications Panel | List items, Mark read, Mark all read, Deep link tap | list + buttons | Unread count decrements; deep-link navigates cleanly | `GET /api/notifications`, `PATCH /api/notifications/*` |

### C. Technician Portal (`TechnicianPortalEntry.tsx`)

| Case ID | Screen / Container | Field / Control | Type | Frontend + Backend Validation | Endpoint |
|---|---|---|---|---|---|
| TECH-DASH-001 | Today / Jobs Tabs | Accept / Decline job buttons | buttons | Server enforces `assigned` precondition + ownership | `PATCH /api/technician/bookings/:id/action` |
| TECH-DECL-001 | Decline Job Drawer/Sheet | Reason chip + Decline note (`#tech-decline-note`, max 200 chars) | chips + `textarea(200)` | Persists `declineReason`, unassigns booking cleanly | `PATCH /api/technician/bookings/:id/action` |
| TECH-COMP-001 | Complete Job Dialog | Cash collected checkbox + Confirm complete | `checkbox` + button | Marks `completed` + updates cash `paymentStatus: "paid"` when checked | `PATCH /api/technician/bookings/:id/action` |
| TECH-EARN-001 | Earnings Tab | Earnings summary & transaction list | read-only view | Recomputed accurately from technician completed jobs | `GET /api/technician/dashboard` |
| TECH-PROF-001 | Profile Tab | Skills CSV (`#tech-skills-csv`), Working days checkboxes, Availability toggle | `text` + checkboxes + switch | Updates technician skills & weekly schedule | `PATCH /api/technician/services`, `PATCH /api/technician/availability` |

### D. Support & Admin Portals (`SupportPortalEntry.tsx`, `AdminWorkspace.tsx`, `frontend/src/admin/screens/*`)

| Case ID | Screen / Container | Field / Control | Type | Frontend + Backend Validation | Endpoint |
|---|---|---|---|---|---|
| SUP-NAV-001 | Support Capabilities | Hidden Admin modules (Dashboard, Services, Products, Staff, Reports) + 403 backend blocks | Capability gate + RBAC | Direct URL `#/support/services` or API `/api/admin/dashboard` blocked | `GET /api/admin/dashboard` -> 403 |
| ADM-SHELL-001 | Admin Shell / Topbar / Date Bar | Global Date Preset (`SelectInput`), Custom From/To dates, Compare toggle, Collapse sidebar, Notification drawer | `select`, `date`, buttons, `Drawer` | Date range syncs Dashboard/Reports; mobile mounts single `.adm-mobile-date-bar` | `GET /api/admin/dashboard`, `GET /api/notifications` |
| ADM-CMD-001 | Command Palette (`Ctrl+K`) | Global search (`adm-palette-input-row input`) + Quick actions | `input` + keyboard list | Debounced search across bookings/customers/providers/services/tickets | `GET /api/admin/search` |
| ADM-DASH-001 | Dashboard Overview | Needs attention chips, Performance Pulse toggle (Revenue/Bookings, Table view, CSV Export), Quick assign (`SelectInput`), Heatmap cells | toggles + `select` + buttons | Totals, deltas, funnel, workload, IST heatmap match raw data | `GET /api/admin/dashboard` |
| ADM-BOOK-001 | Bookings (Table/Board/Calendar) | Search (`SearchField`), Status chips, Tech filter (`SelectInput`), Sort headers, Pagination (`20/pg`), Checkboxes, Bulk assign/status (`ConfirmDialog`), Row CSV Export | search, selects, checkboxes, dialogs | Server-side pagination/sort/filter + transition preconditions + CSV formula neutralization | `GET /api/admin/bookings`, `POST /api/admin/bookings/bulk`, `GET /api/admin/bookings/export` |
| ADM-BOOK-002 | Booking Detail Drawer | Status `SelectInput`, Assign tech `Combobox`, Internal notes textarea, Verify UPI payment + view UTR `paymentReference`, Print/Export | drawer, `select`, `Combobox`, `textarea` | Atomic status/assign transitions; Verify paid sets `paymentVerifiedBy`/`At`; notes persist + AuditLog | `GET /api/admin/bookings/:id`, `PATCH /api/admin/bookings/:id/*` |
| ADM-PBOOK-001 | Phone Booking (Admin & Support) | Caller lookup (`SearchField` + pills), Phone (`tel`), Name, Email, Service (`Combobox`), Date (`date`), Time (`SelectInput`), Address, Payment (`SelectInput`) | search, text, `Combobox`, date, selects | Finds `+91`/10-digit callers, server computes price from Service.price | `GET /api/admin/support/customers/search`, `POST /api/admin/support/bookings/caller` |
| ADM-CAT-001 | Services Catalog | Search, Category chips, Inline price quick edit (`number`), Visibility switch, Checkbox bulk toggle, Drawer (`Name`, `Category`, `Price INR`, `ETA mins`, `Description`, `ImageUploader`), Archive/Restore `ConfirmDialog` | inputs, `SelectInput`, `NumberInput`, `ImageUploader`, dialogs | Active/hidden/deleted filters; Cloudinary mock & local upload fallback + validation (`<=5MB`, MIME magic bytes); archive preserves bookings | `GET/POST/PUT/PATCH/DELETE /api/admin/services*`, `POST /api/admin/uploads/image` |
| ADM-CAT-002 | Products Catalog | Search, Category chips, Low-stock badge, Stock stepper, Drawer (`Name`, `Category`, `Price INR`, `Stock units`, `Featured`, `ImageUploader`), Delete/Restore `ConfirmDialog` | inputs, `NumberInput`, checkbox, `ImageUploader`, dialogs | Stock `>= 0`; soft delete & restore | `GET /api/admin/products*`, `POST/PUT/DELETE /api/products*` |
| ADM-TECH-001 | Technicians Roster + Wizard | Status tabs, Search, Profile Drawer (signed KYC doc URL, approve/pause/suspend/reactivate `ConfirmDialog`), 4-Step Wizard (Basics `Name`/`PhoneInput`/`Email`/`Password` -> Skills & City/Exp -> Docs `Aadhaar`/`PAN`/file uploads `pdf/image` -> Review) | tabs, search, inputs, `PhoneInput`, `NumberInput`, file inputs, dialogs | Strong >= 8 char password enforced server-side; Aadhaar masked to last 4; private KYC doc signed URL only | `GET/POST /api/admin/providers`, `GET /api/admin/providers/:id/document-url`, `POST /api/admin/uploads/document`, `PATCH /api/admin/providers/:id/approval` |
| ADM-PEOPLE-001 | Customers + Customer 360 + Staff | Search, Role/Status filter, Customer 360 Drawer (lifetime spend, bookings, tickets, Aadhaar masked), Block/Unblock `ConfirmDialog`, Add Support Drawer (`Name`, `PhoneInput`, `Email`, `Password`) | search, drawer, inputs, `PhoneInput`, dialogs | Masked PII in snapshots; support creation enforces strong password | `GET /api/admin/users`, `GET /api/admin/users/:id/360`, `PATCH /api/admin/users/:id/block`, `POST /api/admin/staff/support` |
| ADM-TCK-001 | Tickets Split Inbox | Search, Status/Priority `SelectInput`, Thread detail, Status update, Assign agent/technician, Reply | search, selects, buttons/reply | Admin & support can triage tickets | `GET /api/admin/tickets`, `PATCH /api/tickets-admin/:id/*` |
| ADM-REP-001 | Reports & Exports | Tabs (Revenue, Bookings, Technicians, Customers, Catalog), Compare toggle, CSV Export | tabs, toggle, export | Revenue definitions (`Completed value`, `Collected (verified)`, `Marked paid (unverified)`), CSV formula escaping | `GET /api/admin/reports/:type`, `GET /api/admin/reports/:type/export` |
| ADM-ACCT-001 | Account & Sign Out | Account details, Sign out `ConfirmDialog` | button, `ConfirmDialog` | Cleanly clears token/session & emits logout | UI session |
