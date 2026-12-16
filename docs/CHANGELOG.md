# ServiGo Changelog

## 2026-12-16 — Payments Ledger, Razorpay Webhooks, Variable Pricing & Cash Settlements

- **Integer-Paise Ledger (`Payment`, `Booking.charges[]`, `Booking.totals`, `Booking.paymentState`)**:
  - Added server-authoritative `recomputeBookingTotals` engine (`backend/services/bookingLedgerService.js`) preserving legacy bookings without mass migration.
  - Added `WebhookEvent` (90-day TTL unique dedupe) and `CashSettlement` models + production-safe `create-indexes.js` registration.
- **Razorpay Gateway, Signed Webhooks & Background Reconciliation**:
  - Mounted `POST /api/webhooks/razorpay` with raw-body HMAC (`crypto.timingSafeEqual`) before JSON parsing; enforced forward-only `Payment` transitions, amount/currency mismatch holds (`on_hold`), late capture crediting, and lease-based stale reconciliation (`reconcileStalePayments`).
  - Gracefully disables online checkout if Razorpay keys are absent while keeping Cash on Visit functional.
- **Variable Pricing & Doorstep Cash Verification**:
  - Added `POST/DELETE /api/bookings/:id/charges*`, customer approve/decline workflow (`POST /api/bookings/:id/charges/:chargeId/respond`), and `POST /api/bookings/:id/final-amount/confirm`.
  - Enforced paid + confirmed-final-amount gate on completion (`409` on unpaid due; admin audited `overrideReason` support).
  - Added technician QR/Pay-Link (`POST /api/technician/bookings/:id/payments/online/link`), public `#/pay/:token`, cash 4-digit customer confirmation + disputes, and technician Cash-in-Hand + Admin settlements.
- **Frontend Portals & Real-Time Sync**:
  - Updated Customer Booking Wizard & Detail Ledger (`BookingPaymentLedgerCard`), Public Pay-Link checkout (`PublicPayLinkView`), Technician billing panel & Earnings cash-in-hand (`TechnicianJobPaymentsPanel`), and Admin/Support `PaymentsScreen` + Booking Drawer ledger (`BookingDrawerPaymentsPanel`) + live `payment:updated` / `booking:charges-updated` Socket events.

## 2026-12-14 — Backend hardening and API changes


## 1. Security Fixes (Before vs. After)

| Area | Before | After |
|---|---|---|
| Secret hygiene (`backend/render.yaml`) | Committed database credentials verbatim in YAML. | Removed credentials (`sync: false`); added gitignored `backend/.env.example` placeholder file. **Rotate DB password in MongoDB Atlas because the previous URI existed in earlier git commits.** |
| Password reset (`POST /api/customer/reset-password`) | Any unauthenticated caller could overwrite any user's password by phone number, including `admin`, `support`, and `technician`. | Added strict per-IP reset rate limiter (`5 / 15min`), Zod password policy (`>= 6` chars), and explicit `403` block on `admin`/`support`/`technician` accounts. Customer OTP verification remains an advised follow-up. |
| Service seed (`POST /api/services/seed`) | Unauthenticated public write route. | Protected with `auth` + `requireRole("admin")`. |
| Legacy login (`POST /api/auth/login`) | Compared plaintext `user.password !== password`, bypassed block/approval checks, returned raw `user` doc including `.password` hash. | Uses `bcrypt.compare`, checks `isBlocked` / `isApproved`, enforces lockout & rate limit, returns sanitized user without `.password`. |
| JWT Verification (`middleware/auth.js`) | Trusted JWT payload without verifying DB state; returned HTTP `400` on invalid tokens. | Verifies `Bearer <token>` cleanly (`401` on missing/invalid), queries DB projection for `role`, `isBlocked`, `isApproved` so suspended/blocked users lose access immediately. |
| Admin AuthZ Granularity | `support` agents had write access to `/admin/services*` catalog mutations. | Strictly scoped catalog writes, soft-deletes, analytics, dashboard, reports, search, activity, audit, user block, staff/provider mutations to `requireRole("admin")`; retained dispatch/ticket/caller-booking workflows for `support`. |
| Mass Assignment & Password Leaks | `PUT /admin/services/:id` & `PUT /products/:id` forwarded raw `req.body`; block & approval endpoints returned `.password` hashes. | Enforced explicit Zod allowlist schemas and `sanitizeUser()` response stripping across all endpoints. |
| Operator Injection & ReDoS | Raw query/body objects reached Mongoose filters; unescaped regex input allowed ReDoS. | Added recursive in-place `sanitizeMongo` key stripping (`$` / `.`) + Zod primitive validation + `escapeRegex()` utility. |
| Brute-Force & Abuse Controls | No rate limits, unbounded JSON payload, no `hpp`, upload accepted user extensions safely unchecked. | Added `express-rate-limit` (auth/reset/search/global), `1mb` JSON/urlencoded limits, `hpp`, `compression`, crypto-random upload filenames locked to verified MIME map + `X-Content-Type-Options: nosniff` + `Content-Disposition: attachment` for PDFs. |

---

## 2. Resilience & Observability Architecture
- **Entrypoint & Config (`index.js`, `config/env.js`)**: Fails fast at startup with readable Zod validation messages; separates Express factory (`app.js`) for clean testability and handles `SIGTERM`, `SIGINT`, `unhandledRejection`, and `uncaughtException` with server/DB draining before non-zero exit on crash.
- **Database Resilience (`config/db.js`, `middleware/resilience.js`)**: Pool timeouts (`serverSelectionTimeoutMS: 5000`, `socketTimeoutMS: 20000`, `maxPoolSize: 20`), `autoIndex: false` in production, disconnect/reconnect event listeners, `GET /health` & `GET /ready` probes, and graceful `503 DB_UNAVAILABLE` responses when Mongo is unreachable.
- **Error Envelope & Timeouts**: Central `asyncHandler`, request timeout guard (`25s`), malformed JSON `400 INVALID_JSON`, `413 PAYLOAD_TOO_LARGE`, standardized `{ success: false, code, message, details?, requestId }` responses without stack traces in production.
- **Structured Logging (`config/logger.js`)**: `pino` + `pino-http` assigning `x-request-id` per request and redacting `authorization`, `cookie`, `password`, `token`, `secret`, `aadhaarNumber`.

---

## 3. Database Schema Indexes (`scripts/create-indexes.js`)
> **Production Note (`autoIndex: false`)**: New indexes are defined in schema code and disabled at runtime in `NODE_ENV=production`. Apply them safely on the online database once approved:
> ```bash
> cd backend
> MONGO_URI="<online_uri>" node scripts/create-indexes.js --dry-run
> MONGO_URI="<online_uri>" node scripts/create-indexes.js --i-approve-online
> ```

- **Customer**: `email (unique)`, `phone (unique)`, `{ role: 1, isApproved: 1, isBlocked: 1, createdAt: -1 }`, `{ "technicianProfile.city": 1, role: 1 }`, `{ createdAt: -1 }`
- **Booking**: `{ status: 1, createdAt: -1 }`, `{ technician: 1, status: 1, createdAt: -1 }`, `{ user: 1, createdAt: -1 }`, `{ date: 1, status: 1 }`, `{ category: 1, createdAt: -1 }`, `{ paymentStatus: 1, createdAt: -1 }`, `{ createdAt: -1 }`
- **Service**: `{ isDeleted: 1, isActive: 1, category: 1, name: 1 }`, `{ isDeleted: 1, createdAt: -1 }` (adds `isDeleted`, `deletedAt`)
- **Product**: `{ isDeleted: 1, category: 1, stock: 1, createdAt: -1 }`, `{ isDeleted: 1, stock: 1 }` (adds `isDeleted`, `deletedAt`)
- **Ticket**: `{ createdBy: 1, status: 1 }`, `{ status: 1, priority: 1, createdAt: -1 }`, `{ createdAt: -1 }`
- **Notification**: `{ recipient: 1, isRead: 1, createdAt: -1 }`
- **AuditLog (new)**: `{ createdAt: -1 }`, `{ entity: 1, entityId: 1, createdAt: -1 }`, `{ actorId: 1, createdAt: -1 }`

---

## 4. Environment Variables (see `backend/.env.example`)
| Variable | Default | Notes |
|---|---|---|
| `MONGO_URI` | Required | MongoDB connection string |
| `JWT_SECRET` | Required (`>=16` chars) | JWT signing secret |
| `PORT` | `5000` | Server port |
| `NODE_ENV` | `development` | `development` \| `production` \| `test` |
| `CORS_ORIGINS` | `""` | Comma-separated extra origins |
| `FRONTEND_URL` | `https://servigo.me` | Rating link base URL |
| `LOG_LEVEL` | `info` | Pino log level |
| `REQUEST_TIMEOUT_MS` | `25000` | Per-request timeout guard |
| `MAX_LOGIN_ATTEMPTS` | `8` | Brute-force lockout threshold |
| `LOGIN_LOCKOUT_MS` | `900000` | Lockout duration (`15m`) |
| `ADMIN_DASHBOARD_CACHE_TTL_MS` | `45000` | Aggregation cache TTL |

---

## 5. Dependency & `npm audit` Review
- Non-breaking `npm audit fix` resolved **7 advisories** (`body-parser`, `mongodb` critical SRV/timeout advisories, `morgan`, `multer` DoS fixes, `path-to-regexp` ReDoS, and `proxy-addr` IP spoofing).
- Remaining advisory: `nodemailer` (`<=10.1.3` -> `10.6.6` is a major semver jump). Added transport hardening (`disableFileAccess: true, disableUrlAccess: true` in `utils/email.js`). Evaluate upgrading `nodemailer` to `v10+` in a dedicated release with SMTP smoke verification.

---

## 6. Verification Commands
```bash
cd backend
npm test           # Vitest + Supertest integration suite (uses local mongodb://127.0.0.1:27017/servigo_test)
npm run test:load  # Autocannon load smoke benchmark on local mongodb://127.0.0.1:27017/servigo_load_test
npm run indexes    # Sync indexes on local DB only (refuses non-localhost without --i-approve-online)
```

---

## 7. Production Deployment, Rollback & Monitoring Plan
1. **Before Deploying**:
   - Rotate the MongoDB Atlas password exposed previously in commit history (`backend/render.yaml`).
   - Run `node scripts/create-indexes.js --dry-run` against production URI, verify zero duplicate `email`/`phone` records, then apply with `--i-approve-online`.
   - Ensure `JWT_SECRET` (`>= 32` random chars) and `MONGO_URI` are set in Render environment variables.
2. **Deploy Order**: Deploy backend first (all existing frontend calls remain 100% backward compatible). Monitor `/health` and `/ready` (`200`).
3. **PM2 Note**: `backend/ecosystem.config.js` is configured (`fork`, `512M` memory restart, graceful shutdown timeouts). Configure external `pm2-logrotate` (`max_size 20M`, `retain 14`). Render uses `npm start`.
4. **Monitoring & Alerts**:
   - Point uptime monitors (BetterStack / UptimeRobot) at `/health` (30s) and `/ready` (alert on `>= 2` consecutive non-200 checks).
   - Enable MongoDB Atlas automated snapshots/continuous backups + alerts for Connections > 80%, Query Targeting scanned/returned > 100, and Disk Usage > 80%.
5. **Rollback**: Revert deployment to previous Render release or previous git commit (`git revert`); soft-delete fields (`isDeleted`) and `AuditLog` additions are purely additive and non-breaking.
6. **Optional Future Enhancements (Not Implemented Yet)**:
   - SMS/Email OTP verification token for `/api/customer/reset-password`.
   - Dedicated `Settings` collection & `/api/admin/settings` routes if workspace-wide SLA toggles move server-side.
   - Short-lived access token (`15m`) + HttpOnly `refreshToken` rotation for admin/support portals.

---

## 8. Role Guard, Additive Notifications & Real-Time Socket.IO Architecture

### Architecture Flow (DB Source of Truth)
```text
+--------------------+         HTTP API (POST/PATCH)          +--------------------------+
| Customer / Staff / | -------------------------------------> | Express 5 Controllers    |
| Technician App     |                                        | 1. Validate + Auth + DB  |
+--------------------+                                        | 2. Notification.create   |
         ^                                                    +------------+-------------+
         | Socket.IO (wss/polling fallback)                                |
         | Handshake JWT verified against MongoDB                          v
         | Auto-joined ONLY by server:                        +--------------------------+
         |  - user:<userId>                                   | utils/notify.js          |
         |  - role:admin / role:support (staff only)          |  - notifyUser()          |
+--------+-------------------------------------------+        |  - notifyRoles()         |
| backend/services/socketServer.js                   | <----- |  - forceLogoutUser()     |
| Max 5 sockets/user, 30 ev/10s rate limit, 10KB cap |        +--------------------------+
+----------------------------------------------------+
```

### New Additive REST Endpoints & Model Extensions
- `GET /api/customer/me`: Authoritative session role verifier (`auth` middleware -> `{ user, role }`). Prevents tampered `localStorage` role escalation.
- `Notification` schema (`models/Notification.js`): Added `entity: { kind, id }`, `deepLink`, and `readAt` additively.
- `GET /api/notifications?page&limit&unread`: Paginated owner-scoped notification feed with `unreadCount`.
- `GET /api/notifications/unread-count`: Fast unread badge counter for the authenticated user.
- `PATCH /api/notifications/read-all`: Marks all unread notifications belonging to `req.user.id` as read with `readAt`.

### Socket.IO Room & Event Matrix
| Event | Target Rooms | Emitted When | Key Payload |
| :--- | :--- | :--- | :--- |
| `notification:new` | `user:<id>` | DB `Notification` created for customer, staff, or technician | `{ id, _id, type, title, message, entity, deepLink, meta, createdAt }` |
| `booking:updated` | `user:<customerId>`, `role:admin`, `role:support`, `user:<techId>` (status changes) | Booking created, status updated, tech accept/reject/complete, caller desk booking | `{ bookingId, status, technicianAction?, booking? }` |
| `booking:assigned` | `user:<assignedTechId>` ONLY | Admin/Support assigns or reassigns a booking | `{ booking }` (includes customer/address ONLY for assigned tech) |
| `booking:unassigned` | `user:<prevTechId>` ONLY | Reassigned away, declined by tech, or cancelled | `{ bookingId, serviceName }` |
| `ticket:updated` | `user:<creatorId>`, `role:admin`, `role:support`, `user:<assigneeId>` | Ticket created, status/resolution updated, or staff assigned | `{ ticketId, status?, priority?, ticket? }` |
| `provider:updated` | `role:admin`, `role:support` | Technician approved or paused | `{ providerId, isApproved }` |
| `user:updated` | `role:admin` | Customer/user blocked or unblocked | `{ userId, isBlocked }` |
| `session:force-logout` | `user:<blockedUserId>` | Admin blocks user, pauses technician, or user resets password | `{ reason }` followed by server `socket.disconnect(true)` |
| `notifications:markRead` / `notifications:markAllRead` | Client -> Server | Customer/staff/tech marks notification(s) read over active socket | `{ id }` + callback `ack({ ok })` |

### Hosting & Scaling Notes (`Render` + Optional Redis)
- `backend/render.yaml` deploys as a persistent Node web service, supporting long-lived WebSocket upgrades alongside Express HTTP on the same port.
- Set `CORS_ORIGINS` (comma-separated) in production for exact Vercel/custom frontend origins (`servigo.me`, `www.servigo.me`).
- Single-instance Socket.IO works out of the box with zero extra infrastructure. If scaling to multiple backend replicas later, set `SOCKET_REDIS_URL` and install `@socket.io/redis-adapter` + `redis` to enable cross-instance broadcasting without changing application code.

---

## 9. Security Refinement & Email OTP Hardening (Phase 2: C1–C4, H1–H7, M1–M7)

### Breaking / Security Contract Changes (Before vs. After)

| Item | Before | After |
|---|---|---|
| **C1: Password Reset (`POST /api/customer/reset-password`)** | Accepted `{ phone, newPassword }` without verifying ownership. | Legacy phone reset payload rejected with **`410 RESET_CONTRACT_DEPRECATED`**. Requires `{ email, resetToken, newPassword }` obtained from `POST /api/auth/otp/request` (`password_reset`) -> `POST /api/auth/otp/verify`. Policy requires `>= 8` chars, rejects email/phone match & common passwords, revokes prior JWTs, and force-logs out active sockets. |
| **Signup Verification (`POST /api/customer/register` & `/login`)** | Immediate JWT issuance on signup without verifying email ownership. | New signups set `emailVerified: false` and send a 6-digit email OTP (`signup_verify`). Login returns `403 EMAIL_NOT_VERIFIED` until verified (`POST /api/auth/otp/verify`). Existing accounts (`emailVerified !== false`) remain grandfathered. |
| **C2: Product Fetch (`GET /api/products/:id`)** | Erroneously invoked `deleteFromCloudinaryBestEffort` during `GET`. | Removed Cloudinary deletion from `getProductById`; cleanup now runs only after a successful `updateProduct` image replacement or `deleteProduct`. |
| **C3: Booking Payment Lifecycle & Revenue Truth** | `POST /api/bookings` marked `upi`/`card` bookings `"paid"` upfront without payment verification; dashboard mixed unverified paid bookings with actual collections. | New customer & caller bookings always start `paymentStatus: "pending"`. `cash` becomes `"paid"` when the technician marks completion with `cashCollected: true`. `upi`/`card` becomes `"paid"` only via staff `PATCH /api/admin/bookings/:id/payment` (`paymentVerifiedBy`, `paymentVerifiedAt`). Dashboard exposes **`completedValue`**, **`collectedVerified`**, and **`markedPaidUnverified`** (legacy paid without `paymentVerifiedAt`). |
| **C4: Private Verification Docs & Production Storage** | Technician ID proofs saved to public `/uploads/` and exposed in `GET /api/admin/providers`; production image uploads silently fell back to ephemeral disk; full Aadhaar numbers stored/returned. | (a) Docs upload via `POST /api/admin/uploads/document` into Cloudinary `authenticated` (or private `backend/private_uploads/` in dev/test), list endpoints return only `{ hasIdProof, hasSkillCertificate, hasDocument }`, and `GET /api/admin/providers/:id/document-url` (`admin` only) issues short-lived signed URLs. (b) In `production`, unconfigured Cloudinary returns `503 IMAGE_STORAGE_NOT_CONFIGURED`. (c) Aadhaar stores/returns masked last 4 digits only (`XXXX-XXXX-1234`); dry-run cleaner provided in `scripts/mask-aadhaar-local.js`. |
| **H2: CORS Policy** | Open `/\.vercel\.app$/` wildcard allowed any third-party Vercel subdomain. | Wildcard removed; allows only exact `CORS_ORIGINS` origins and optional strict `CORS_PREVIEW_REGEX` env var (unset by default). |

### Aadhaar Legal / Compliance Note
> Storing full 12-digit Aadhaar numbers is subject to strict statutory restrictions under India's **Aadhaar (Targeted Delivery of Financial and Other Subsidies, Benefits and Services) Act, 2016** and **DPDP Act** rules (including Aadhaar Data Vault and UIDAI masking requirements). ServiGo now persists only the masked last 4 digits (`XXXX-XXXX-1234`), scrubs Aadhaar fields from `AuditLog` and `pino` logs, and isolates uploaded ID images behind authenticated signed access. **Consult qualified legal/compliance counsel before processing or retaining any Aadhaar records in production**, and run `scripts/mask-aadhaar-local.js` (first in dry-run mode) on any backup containing legacy unmasked values.

### Additional Resilience & Hardening Improvements (H1–H7, M1–M7)
- **H1 (`utils/loginGuard.js` + `models/LoginAttempt.js`)**: Replaced in-memory failure map with Mongo TTL-backed tracking keyed by `${identifier}|${ipHash}` + separate per-IP counters, using progressive delay backoff so brute-force attacks from one IP cannot lock out a legitimate customer signing in from another IP.
- **H3 (`IdempotencyRecord` + `utils/notify.js`)**: `POST /api/bookings` honors `Idempotency-Key` (`24h` TTL unique per `{ user, key }`, `409 IDEMPOTENCY_CONFLICT` on mismatched body), and wraps post-commit email/SMS/DB notifications so notification failures never abort booking commits.
- **H4 (`middleware/resilience.js`)**: Exempts streaming CSV exports (`/api/admin/bookings/export`, `/api/admin/reports/:type/export`) from `requestTimeout`, attaches `req.abortSignal` / `req.timedOut` to prevent double responses, and applies `.maxTimeMS(10000)` cleanly.
- **H5 (`csvCell`)**: Neutralizes formula injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`) with a leading `'` in both backend CSV streams and frontend `exportRowsToCsv`.
- **H6 (`passwordChangedAt` + `tokenVersion` + socket expiry)**: HTTP auth (`middleware/auth.js`) and Socket.IO handshakes reject tokens issued prior to a password change (`401 TOKEN_REVOKED`), and connected sockets schedule an automatic `exp` disconnect timer as well as instant `session:force-logout` on password reset.
- **H7 (`TRUST_PROXY`)**: Configurable `TRUST_PROXY` env var (default `1` for Render's proxy chain) verified with independent `X-Forwarded-For` rate-limit buckets.
- **M1 (`adminDashboardService.js`)**: Added `inflightDashboard` single-flight promise dedupe on cold cache misses. Multi-instance deployments require replacing the in-process `Map` with a shared cache (e.g., Redis).
- **M2 (`models/customer.js` + `scripts/check-phone-duplicates.js`)**: Canonicalized phones to `+91XXXXXXXXXX`, switched `phone` unique index to `sparse: true`, and added read-only duplicate detection script.
- **M3 / M4 / M5 / M6 / M7**: Added `healthCheckPath: /health` to `backend/render.yaml`; added `server.closeIdleConnections()` & timeout `closeAllConnections()` to graceful shutdown (`index.js`); extended Pino `redact` for `otp`, `code`, `codeHash`, `resetToken`, `newPassword`, `idProofUrl`, `skillCertificateUrl` and transparently rehashed logins from bcrypt cost 10 to **12**; annotated deprecated routes in `docs/api/admin-api.md`; added optional `?page&limit` pagination on `GET /api/bookings/me`.

### New Environment Variables (`backend/.env.example`)
| Variable | Default / Requirement | Purpose |
|---|---|---|
| `OTP_SECRET` | Required `>=32` chars in `production` | HMAC-SHA256 key for OTP & reset tokens |
| `OTP_RESET_ALLOWED_ROLES` | `customer,technician` | Allowed roles for public OTP reset (`admin`/`support` always blocked) |
| `EMAIL_PROVIDER` | `smtp` (`resend \| brevo \| smtp`) | Transactional OTP delivery provider |
| `EMAIL_FROM` | `ServiGo <noreply@servigo.me>` | Verified sender header |
| `RESEND_API_KEY` / `BREVO_API_KEY` | Optional (required per chosen provider) | Provider HTTPS API credentials |
| `CORS_PREVIEW_REGEX` | `""` (disabled by default) | Optional strict origin regex for preview domains |
| `TRUST_PROXY` | `"1"` | Express proxy hop configuration behind Render LB |

### New / Updated Indexes Pending Approval for Online DB
Run `node scripts/check-phone-duplicates.js` and `node scripts/create-indexes.js --dry-run` first, then apply with `--i-approve-online`:
- `Customer`: `phone: 1` (`unique: true, sparse: true`) — verify no existing collisions first via `check-phone-duplicates.js`.
- `Booking`: `{ status: 1, paymentStatus: 1, paymentVerifiedAt: 1, createdAt: -1 }`.
- `OtpToken` *(new)*: `{ email: 1, purpose: 1 }` (`unique: true`), `{ expiresAt: 1 }` (TTL `expireAfterSeconds: 0`), `{ ipHash: 1, lastSentAt: -1 }`.
- `LoginAttempt` *(new)*: `{ key: 1 }` (`unique: true`), `{ expiresAt: 1 }` (TTL `expireAfterSeconds: 0`).
- `IdempotencyRecord` *(new)*: `{ user: 1, key: 1 }` (`unique: true`), `{ expiresAt: 1 }` (TTL `expireAfterSeconds: 0`).

### Safe Rollout Order & Rollback
1. **Configure Env First**: On Render, set `OTP_SECRET` (>= 32 chars), `EMAIL_PROVIDER` (`resend` or `brevo`), `EMAIL_FROM`, provider API key, `CLOUDINARY_*` keys (mandatory for production uploads), `CORS_ORIGINS`, and `TRUST_PROXY=1`.
2. **Pre-Flight Checks**: Run `node scripts/check-phone-duplicates.js --i-approve-online` (read-only) and `node scripts/mask-aadhaar-local.js` cleanly on local backup first; resolve any duplicate legacy phones before syncing the sparse `phone` index via `node scripts/create-indexes.js --i-approve-online`.
3. **Deploy Backend, Then Frontend**: Deploy backend (`npm start`), verify `/health` and `/ready` (`200`), verify OTP email delivery on a test signup/reset, then deploy the updated Vite frontend (`LoginPanel` Email OTP + Admin payment/doc UIs).
4. **Rollback**: Because new schema fields (`emailVerified`, `passwordChangedAt`, `tokenVersion`, `paymentVerifiedAt`, `idProofPublicId`) are strictly additive and existing customers (`emailVerified !== false`) are grandfathered, rolling back the backend git release restores prior behavior cleanly (provided no client relies solely on the new `/api/auth/otp/*` endpoints while rolled back).

---

## 10. Final Verification Hardening & Rollout Runbook

### Exact Online Index & Migration Rollout Order
Always create an online database backup (Atlas snapshot / `mongodump`) before running write scripts:
1. **Phone Duplicate Pre-Check (Read-Only)**:
   ```bash
   node scripts/check-phone-duplicates.js --i-approve-online
   ```
   Verify `canonicalPhoneCollisions: 0` and `emailCollisions: 0`. If any duplicates exist, resolve them first (`create-indexes.js` automatically refuses to run when conflicts exist).
2. **Expected vs Existing Index Diff (Read-Only)**:
   ```bash
   node scripts/create-indexes.js --dry-run --i-approve-online
   ```
   Confirm `OtpToken` (`{ email: 1, purpose: 1 }` unique + `expiresAt` TTL `0s`), `IdempotencyRecord` (`expiresAt` TTL `0s`), `LoginAttempt` (`key` unique + `expiresAt` TTL `0s`), and `Customer` sparse unique `phone` appear as expected.
3. **Sync Schema Indexes**:
   ```bash
   node scripts/create-indexes.js --i-approve-online
   ```
   If an older non-sparse `phone_1` index exists, the script drops `phone_1` cleanly after confirming zero duplicate conflicts and recreates it with `sparse: true`.
4. **Private KYC Document Migration & Aadhaar Masking**:
   - Dry-run first:
     ```bash
     node scripts/migrate-kyc-to-private.js --i-approve-online
     node scripts/mask-aadhaar-local.js --i-approve-online
     ```
   - Apply after reviewing output:
     ```bash
     node scripts/migrate-kyc-to-private.js --apply --i-approve-online
     node scripts/mask-aadhaar-local.js --apply --i-approve-online
     ```
   - `migrate-kyc-to-private.js` prints legacy `/uploads/...` disk files to delete manually after verifying signed URLs; it never auto-deletes files.
5. **Post-Deploy `POST /api/admin/upload` Behavior**: Legacy `/api/admin/upload` now rejects PDF files and `docType`/`purpose` KYC fields with `410 LEGACY_DOC_UPLOAD_DISABLED` and keeps memory-buffered image validation only (Cloudinary in production, dev fallback local-only).

### Verifying `TRUST_PROXY` on Render (Production)
`GET /api/debug/ip` is mounted **only** when `NODE_ENV=development` and is absent (`404`) in `production`/`test`. On the live Render deployment, verify `TRUST_PROXY=1` without deploying debug endpoints:
1. Temporarily set a known test IP header via `curl`:
   ```bash
   for i in $(seq 1 16); do
     curl -s -o /dev/null -w "%{http_code}\n" -H "X-Forwarded-For: 198.51.100.77" https://<your-api-domain>/api/auth/otp/verify -H "Content-Type: application/json" -d '{"email":"x@example.com","purpose":"password_reset","code":"000000"}'
   done
   ```
2. Observe `429 OTP_VERIFY_RATE_LIMITED` only after `otpVerifyIpLimiter` triggers, while a concurrent request with a different client `X-Forwarded-For` IP (or normal browser session) still receives `400 INVALID_OTP` rather than sharing the Render proxy IP bucket. Also inspect Pino logs on Render for distinct `remoteAddress` client values.

### Password Hashing Performance & Optional Sentry Observability
- **`backend/utils/passwordHash.js`**: Uses native C++ `bcrypt` (libuv worker threads, `BCRYPT_COST = 12`, compatible with `$2a$`/`$2b$` hashes, with `bcryptjs` fallback + `MAX_CONCURRENT_BCRYPT = 24` concurrency guard) and sets `UV_THREADPOOL_SIZE=16` (`index.js`, `ecosystem.config.js`, `render.yaml`).
- **Optional Sentry (`backend/config/sentry.js`, `frontend/src/utils/sentry.ts`)**: Inactive unless `SENTRY_DSN` / `VITE_SENTRY_DSN` is set; automatically scrubs JWTs, OTPs, emails, phone numbers, addresses, and KYC document fields before sending. See [docs/deploy/monitoring.md](deploy/monitoring.md).

---

## 11. Integration & Polish Pass Additions (Additive Only)

| Area | File(s) | Additive Change |
|---|---|---|
| **UPI Transaction ID / UTR (`paymentReference`)** | `backend/models/Booking.js`, `backend/routes/bookingRoutes.js` | Added optional `paymentReference` (`^[A-Za-z0-9]{8,30}$`, uppercase-normalized) to `Booking` schema and `POST /api/bookings`. Added `PATCH /api/bookings/:id/payment-reference` (booking owner or `admin`/`support`; rejects `409 PAYMENT_ALREADY_VERIFIED` once `paymentStatus === "paid"` and `400` if `cancelled`). |
| **Technician Decline Reason (`declineReason`)** | `backend/models/Booking.js`, `backend/routes/technicianRoutes.js` | Added optional `declineReason` (`maxlength: 240`) on `Booking` and `PATCH /api/technician/bookings/:id/action` when `action === "reject"` (cleared on subsequent `"accept"`). |
| **Admin Account Creation Password Policy** | `backend/routes/adminRoutes.js` | Enforced `.min(8)` and `validateStrongPassword` on `POST /api/admin/providers` and `POST /api/admin/staff/support` so admin-provisioned passwords satisfy the same rules as public registration/OTP reset. |





## 2026-12-14 — QA and frontend polish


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


## 2026-12-11 — Frontend migration notes


As requested, no frontend code was modified during backend hardening. Once ready to wire the Admin UI to server-side pagination and aggregations, replace the following client-side computations in `frontend/src/admin/`:

1. **Dashboard Overview (`DashboardScreen.tsx`)**
   - Current: Fetches full `/admin/bookings`, `/admin/users`, `/admin/providers`, `/admin/services`, `/products`, and `/tickets-admin/all`, then buckets/computes revenue, deltas, donut, funnel, heatmap, and workload in `useMemo`.
   - Upgrade: Call `GET /api/admin/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD&compare=true`. Read `totals`, `deltas`, `timeSeries`, `statusBreakdown`, `funnel`, `topCategories`, `paymentSplit`, `needsAttention`, `unassignedToday`, `technicianWorkload`, and `demandHeatmap` directly from the cached backend aggregation response.

2. **Command Palette (`CommandPalette.tsx`) & Activity Feed**
   - Current: Filters loaded in-memory arrays client-side.
   - Upgrade: Query `GET /api/admin/search?q=<query>` (debounced 250ms, min 2 chars) and `GET /api/admin/activity?limit=20`.

3. **Bookings Table, Notes, Bulk Actions & CSV Export (`BookingsScreen.tsx`)**
   - Current: Client-side `@tanstack/react-table` pagination/filtering, session-only `internalNotes`, sequential per-row API loop on bulk assign/status, client Blob CSV builder.
   - Upgrade: Pass `?page&limit&status&technician&from&to&search&sort&order` to `GET /api/admin/bookings`; load timeline & audits via `GET /api/admin/bookings/:id`; persist dispatcher notes via `PATCH /api/admin/bookings/:id/notes`; dispatch bulk edits in one request via `POST /api/admin/bookings/bulk`; trigger streamed downloads from `GET /api/admin/bookings/export`.

4. **Services Soft Delete (`CatalogScreens.tsx`)**
   - Current: Delete button intentionally hidden for Services until backend support landed.
   - Upgrade: Enable `Delete` button with `ConfirmDialog` calling `DELETE /api/admin/services/:id` (soft delete).

5. **Customers 360 & Provider Detail (`PeopleScreens.tsx`, `TechniciansScreen.tsx`)**
   - Current: Matches customer bookings/tickets and technician stats from preloaded lists.
   - Upgrade: Load lazy per-drawer details from `GET /api/admin/users/:id/360` and `GET /api/admin/providers/:id`.

6. **Deep Reports (`ReportsScreen.tsx`)**
   - Current: Recomputes charts in browser from `/admin/bookings`.
   - Upgrade: Fetch `GET /api/admin/reports/{revenue|bookings|quality|technicians}?from=&to=&compare=true` per active tab and stream CSVs from `GET /api/admin/reports/:type/export`.


## 2026-12-14 — Repository structure work

- Recorded the pre-refactor baseline and evidence plan in the branch artifacts.
- Moved backend notifications and scripts into responsibility-based folders; backend tests pass 40/40 after each code move.
- Grouped architecture, setup, deployment, roadmap, and QA documentation under docs/.
