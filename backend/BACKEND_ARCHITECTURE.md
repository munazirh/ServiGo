# ServiGo Backend — Complete Architecture & Technical Reference

This document describes the complete, current architecture of the ServiGo backend (`ServiGo-main/backend`), including its runtime stack, security & resilience pipeline, Email OTP verification & password-reset subsystem, MongoDB schemas & indexes, real-time Socket.IO notification engine, Cloudinary/private KYC media pipeline, business state machines, API inventory, operational scripts, and automated tests.

---

## 1. System Overview & Tech Stack

The ServiGo backend is a modular **Node.js + Express 5** REST and WebSocket server backed by **MongoDB (Mongoose 9)** and configured for **Render** (`render.yaml`) or **PM2** (`ecosystem.config.js`).

| Layer | Package / Technology | Version | Role |
| :--- | :--- | :--- | :--- |
| **Runtime & Web Framework** | `express` | `^5.2.1` | HTTP routing, native async error forwarding |
| **Database ODM** | `mongoose` | `^9.1.6` | MongoDB schemas, `$facet` aggregations, TTL/compound indexes, streaming cursors |
| **Real-time Engine** | `socket.io` | `^4.8.4` | Authenticated WebSocket / polling notifications, room isolation, force-logout |
| **Validation & Env** | `zod` | `^4.6.7` | Startup env validation (`INVALID_ENV`) + strict `params`/`query`/`body` schemas |
| **Auth & Crypto** | `jsonwebtoken`, `bcryptjs`, Node `crypto` | `^9.0.3` / `^3.0.3` | JWT auth with token-version/password-change revocation, bcrypt (`cost 12` rehash), HMAC-SHA256 Email OTP |
| **Security & Perf** | `helmet`, `cors`, `hpp`, `compression`, `express-rate-limit` | `8.x / 2.x / 0.2 / 1.x` | Security headers, strict origin allowlist, HPP guard, gzip compression, rate limiting |
| **Logging** | `pino`, `pino-http` | `^10.4.0` / `^11.0.0` | Structured JSON logs, `X-Request-Id` tracing, sensitive field/OTP/KYC redaction |
| **Media & Uploads** | `multer`, `cloudinary` | `^2.1.0` / `^2.11.0` | Memory multipart uploads, magic-byte checks, Cloudinary public & `authenticated` private storage |
| **Email & Alerts** | `nodemailer`, Node `fetch` | `^8.0.1` | Provider-abstracted transactional & OTP email (`resend` \| `brevo` \| `smtp`) + optional SMS webhook |
| **Testing & Bench** | `vitest`, `supertest`, `socket.io-client`, `autocannon` | `5.x / 7.x / 4.x / 9.x` | Integration/security tests & local concurrency benchmark |

### High-Level Architecture Diagram

```mermaid
flowchart TB
    Client["Customers / Technicians / Support / Admin Clients"]

    subgraph Server["Node.js HTTP Server (index.js)"]
        direction TB
        MW["Express 5 Middleware Pipeline\n(trust proxy -> pino-http -> timeout [export-exempt] -> CORS -> helmet -> gzip -> JSON 1MB -> hpp -> sanitizeMongo)"]
        Probes["/health, /api/health, /ready, /api/ready"]
        Static["/uploads Public Catalog Media (nosniff, PDF attachment)"]
        Gate["/api Guard: apiLimiter + requireDbReady"]
        Routes["Domain Routers\n(auth + Email OTP, customer, services, bookings + idempotency, products, tickets, notifications, technician, admin, adminAnalytics)"]
        SIO["Socket.IO Server\n(JWT + Revocation + DB Handshake -> user:id, role:admin, role:support)"]
    end

    subgraph Data["Persistence & External Services"]
        Mongo["MongoDB Atlas / Local MongoDB\n(10 Collections + Compound/TTL Indexes)"]
        CloudPub["Cloudinary Public CDN\n(servigo/services, servigo/products, servigo/avatars)"]
        CloudPriv["Cloudinary Authenticated + Signed URLs\n(servigo/private/ids, servigo/private/certs)"]
        Mail["Email Provider (Resend / Brevo / SMTP)\n+ Optional SMS Webhook"]
        Redis["Optional Redis Adapter\n(SOCKET_REDIS_URL)"]
    end

    Client -->|HTTPS REST + JWT| MW
    Client <-->|WSS / Polling + JWT| SIO
    MW --> Probes
    MW --> Static
    MW --> Gate --> Routes
    Routes --> Mongo
    Routes --> CloudPub
    Routes --> CloudPriv
    Routes -->|DB-First Emit| SIO
    Routes -->|Timeout + Retry| Mail
    SIO -.->|Multi-Instance Sync| Redis
```

---

## 2. Directory & Module Structure

```text
backend/
├── index.js                             # Startup validation, upload/email readiness checks, graceful shutdown
├── app.js                               # Express 5 app factory (createApp), TRUST_PROXY, CORS, middleware & routes
├── .env.example                         # Safe placeholder environment variables template
├── ecosystem.config.js                  # PM2 process configuration
├── render.yaml                          # Render Web Service manifest (healthCheckPath: /health)
├── vitest.config.js                     # Vitest config
├── package.json                         # Dependencies & npm scripts
├── config/
│   ├── env.js                           # Zod env validator (OTP_SECRET min 32 chars in prod, email/proxy/CORS rules)
│   ├── db.js                            # Mongo pool, lifecycle events, assertLocalMongoUri safety guard
│   └── logger.js                        # Pino logger + extended redact paths + pino-http X-Request-Id
├── middleware/
│   ├── auth.js                          # JWT verification, passwordChangedAt/tokenVersion check, live Customer lookup
│   ├── requireRole.js                   # Generic RBAC guard factory requireRole(...roles)
│   ├── admin.js                         # Admin-only guard wrapper
│   ├── staff.js                         # requireRole("admin", "support")
│   ├── technician.js                    # requireRole("technician")
│   ├── resilience.js                    # AppError, asyncHandler, Retry-After header, timeout, limiters, errorHandler
│   └── validate.js                      # Zod request validator + ObjectId / Indian phone / pagination schemas
├── models/
│   ├── customer.js                      # Shared account model (emailVerified, passwordChangedAt, tokenVersion, +91 phone, masked Aadhaar)
│   ├── OtpToken.js                      # Email OTP hashes, attempt caps, resend tracking, single-use resetTokenHash & TTL
│   ├── IdempotencyRecord.js             # Request hash & cached booking response keyed by { user, key } with TTL
│   ├── LoginAttempt.js                  # Persistent brute-force / progressive backoff & OTP send counters with TTL
│   ├── Service.js                       # Repair service catalog + soft delete + imagePublicId
│   ├── Booking.js                       # Orders, server-side pricing, verified payment metadata, state & internalNotes
│   ├── product.js                       # Spare parts / products catalog + stock & soft delete
│   ├── Ticket.js                        # Support tickets, priority, assignment & resolution
│   ├── Notification.js                  # DB-first inbox messages with deepLink & readAt
│   └── AuditLog.js                      # Immutable admin/staff action ledger (sensitive fields scrubbed)
├── controllers/
│   ├── authController.js                # Legacy email login handler (/api/auth/login) with loginGuard + verification checks
│   ├── customerController.js            # Register (+ signup OTP), login (bcrypt 10->12 rehash), OTP-backed resetPassword
│   └── productController.js             # Product CRUD + soft delete + safe post-save Cloudinary cleanup (never on GET)
├── routes/
│   ├── authRoutes.js                    # /api/auth/login, /api/auth/otp/request, /api/auth/otp/verify
│   ├── customerRoutes.js                # /api/customer/* (register, login, reset-password, me, profile) & disabled /technician/register
│   ├── serviceRoutes.js                 # /api/services & admin-guarded /api/services/seed
│   ├── bookingRoutes.js                 # POST /bookings (idempotent, server pricing), GET /bookings/me (?page&limit), review, status
│   ├── productRoutes.js                 # /api/products/*
│   ├── notificationRoutes.js            # /api/notifications* (paginated, unread count, mark read)
│   ├── ticketRoutes.js                  # Customer tickets + /api/tickets-admin/* for staff
│   ├── technicianRoutes.js              # /api/technician/* dashboard, skills, availability, atomic job actions (+ cashCollected)
│   ├── adminRoutes.js                   # /api/admin/* CRUD, public/private uploads, signed doc URLs, payment verify, bookings, providers, users, support desk
│   └── adminAnalyticsRoutes.js          # /api/admin/dashboard, reports/:type, CSV export (formula-safe), activity, audit, search
├── services/
│   ├── otpService.js                    # HMAC-SHA256 6-digit OTP generation, cooldown/hourly caps, password policy validation
│   ├── mailer.js                        # Provider abstraction (resend | brevo | smtp), 8s timeout + retry, HTML/text templates
│   ├── adminDashboardService.js         # $facet aggregations, verified vs unverified revenue metrics, single-flight cache, IST buckets
│   ├── cloudinaryService.js             # Image & PDF magic bytes, public CDN + Cloudinary authenticated upload & signed URLs
│   └── socketServer.js                  # JWT + revocation handshake, token-expiry auto-disconnect, room isolation, Redis hook
├── utils/
│   ├── audit.js                         # recordAudit() scrubbing secrets & KYC numbers
│   ├── bookingTransitions.js            # Allowed booking status transition matrix
│   ├── email.js                         # Transactional booking/ticket notification email dispatcher (uses mailer.js)
│   ├── loginGuard.js                    # Persistent LoginAttempt brute-force guard (identifier+IP pair & per-IP limits)
│   ├── notify.js                        # Non-fatal DB-first Notification creator + Socket.IO emitter + SMS/Email alerts
│   └── sanitize.js                      # sanitizeUser, sanitizeProviderForList, maskAadhaar, csvCell, normalizePhone, IST helpers
├── scripts/
│   ├── ops/create-indexes.js                # Duplicate pre-check + schema index creation across all 10 models (--dry-run supported)
│   ├── ops/check-phone-duplicates.js        # Read-only dry-run detector for mixed phone formats / +91 collisions
│   ├── mask-aadhaar-local.js            # Local script (--apply optional) to mask legacy unmasked Aadhaar values to XXXX-XXXX-1234
│   ├── load-smoke.js                    # Autocannon concurrency benchmark against local servigo_load_test DB
│   └── migrate-images-to-cloudinary.js  # Uploads legacy local /uploads media to Cloudinary (--apply optional)
└── tests/
    ├── admin.api.test.js                # RBAC matrix, transitions, double-assign 409, soft delete, resilience, reports
    ├── cloudinary.upload.test.js        # Public upload + local dev fallback + magic bytes + 5MB/MIME caps + cleanup
    ├── socket.notifications.test.js     # Handshake auth, room isolation, offline DB inbox, force-logout
    └── refinement.security.test.js      # Email OTP end-to-end, C2/C3/C4, H1/H2/H3/H4/H5/H7, M1/M5/M7 hardening checks
```

---

## 3. Runtime Lifecycle, Env Validation & Deployment

### Startup Sequence (`index.js`)
1. Loads `.env` via `dotenv`.
2. Runs `validateEnv(process.env)` (`config/env.js`). Missing/invalid `MONGO_URI`, `JWT_SECRET` (<16 chars), `CORS_PREVIEW_REGEX`, or missing `OTP_SECRET` (<32 chars in `production`) aborts immediately with `INVALID_ENV`.
3. Logs readiness diagnostics without exposing secrets:
   - `isCloudinaryConfigured()` missing → logs **error** in `production` (uploads return `503 IMAGE_STORAGE_NOT_CONFIGURED`) or **warning** in dev/test (local fallback enabled).
   - `isEmailProviderConfigured()` missing → logs **warn** in `production` (OTP endpoints return `503 EMAIL_NOT_CONFIGURED`).
4. Connects MongoDB via `connectDatabase(cfg.MONGO_URI)` (`config/db.js`).
5. Builds Express via `createApp()`, starts listening on `cfg.PORT`, and initializes Socket.IO (`initSocketServer(server)`).
6. Configures `server.keepAliveTimeout = 65000` and `server.headersTimeout = 66000`.

### Graceful Shutdown (`index.js`)
Triggered idempotently by `SIGTERM`, `SIGINT`, `unhandledRejection`, or `uncaughtException`:
1. Starts an unref'd **10-second hard force-exit timer** (`server?.closeAllConnections?.()` then exit).
2. Calls `server?.closeIdleConnections?.()`.
3. Closes Socket.IO (`closeSocketServer()`), stops new HTTP requests (`server.close()`), and closes MongoDB (`closeDatabase()`).
4. Flushes Pino logs (`logger.flush()`) and exits (`0` for termination signals, `1` for fatal exceptions).

### Deployment Configs
- **Render (`render.yaml`)**: `healthCheckPath: /health`, `NODE_ENV=production`, `TRUST_PROXY="1"`, `EMAIL_PROVIDER=resend`, `EMAIL_FROM="ServiGo <noreply@servigo.me>"`.
- **PM2 (`ecosystem.config.js`)**: `fork` mode, `autorestart: true`, `max_memory_restart: "512M"`, `kill_timeout: 10000`.

---

## 4. Express 5 Middleware Pipeline & Resilience (`app.js` & `middleware/resilience.js`)

1. **Configurable Proxy Trust (`resolveTrustProxy`)**: Reads `TRUST_PROXY` (`"1"`, `"true"`, `"false"`, hop count, or CIDR/subnet) so `req.ip` and per-client rate limiting honor real `X-Forwarded-For` hops safely behind Render/proxies.
2. **Structured Request Logging (`requestLogger`)**: Generates or preserves `X-Request-Id` (`crypto.randomUUID()`), records method, URL, `remoteAddress`, status, `userId`, and `role`. `config/logger.js` redacts `authorization`, `cookie`, `password`, `newPassword`, `token`, `resetToken`, `otp`, `code`, `codeHash`, `aadhaarNumber`, `panNumber`, `idProofUrl`, `skillCertificateUrl`, `secret`, and `mongoUri`.
3. **Request Timeout (`requestTimeout`)**: Default `25000` ms (`REQUEST_TIMEOUT_MS`), creating an `AbortController` (`req.abortSignal`) and setting `req.timedOut = true` on timeout (`503 REQUEST_TIMEOUT`). Streaming CSV export routes (`/api/admin/bookings/export` and `/api/admin/reports/:type/export`) are **exempt** from the timeout cut-off, and `notFoundHandler` / `errorHandler` check `res.headersSent || req.timedOut` to never double-write responses.
4. **Strict CORS Allowlist (`buildCorsOriginChecker`)**: Allows requests with no `Origin`, `https://servigo.me`, `https://www.servigo.me`, `http://localhost:3000|5173`, `http://127.0.0.1:3000|5173`, and comma-separated `CORS_ORIGINS`. Wildcard `*.vercel.app` is **removed**; preview origins are permitted only when explicitly opted into via `CORS_PREVIEW_REGEX`. `allowedHeaders` includes `Idempotency-Key`.
5. **Security & Body Guards**: `helmet` (`crossOriginResourcePolicy: "cross-origin"`, `contentSecurityPolicy: false`), `compression()`, `express.json({ limit: "1mb" })`, `express.urlencoded({ extended: false, limit: "1mb" })`, `hpp()`, and in-place Express 5-safe `sanitizeMongo` (strips keys starting with `$` or containing `.`).
6. **Health & Readiness Probes** (unauthenticated, bypasses `requireDbReady`):
   - `GET /health` & `GET /api/health` → `200 { status: "ok", uptime }`
   - `GET /ready` & `GET /api/ready` → `200 { status: "ready", db: "connected" }` or `503 { status: "degraded", db: "disconnected" }`
7. **Static Public Catalog Media (`/uploads`)**: Sets `X-Content-Type-Options: nosniff`, `Cache-Control: public, max-age=86400, immutable`, `Content-Disposition: attachment` for `.pdf`, and `dotfiles: "deny"`. Private KYC documents are **never** stored in or served from `/uploads`.
8. **API Protection Gate (`/api`)**: Applies `apiLimiter` and `requireDbReady` (`503 DB_UNAVAILABLE`).

### Rate Limiting Profiles (`middleware/resilience.js`)

| Limiter | Window | Non-Test Max | Test Max | Applied To |
| :--- | :--- | :--- | :--- | :--- |
| `apiLimiter` | 1 min | `300` (`RATE_LIMIT_API_MAX`) | `5000` | All `/api/*` routes |
| `authLimiter` | 15 min | `25` | `200` | Login & customer registration |
| `resetLimiter` | 15 min | `15` | `100` | `/api/customer/reset-password` |
| `otpVerifyIpLimiter` | 15 min | `30` (`RATE_LIMIT_OTP_VERIFY_IP_MAX`) | `100` | `/api/auth/otp/verify` |
| `searchLimiter` | 1 min | `60` | `500` | `/api/admin/search` |
| `uploadLimiter` | 10 min | `40` | `200` | `/api/admin/uploads/image` & `/uploads/document` |

### Standardized Error Response & `Retry-After`
`errorHandler` returns uniform JSON with `requestId`, maps `ZodError`, `MulterError`, `CastError`, `11000`, `MongoNetworkError`, malformed JSON (`400`), oversized payloads (`413`), sets HTTP `Retry-After` whenever `err.retryAfterSec` is present (`AppError`), and omits stack traces in `production`.

---

## 5. Authentication, Email OTP & Brute-Force Hardening

### User Roles & Live Token Revocation (`middleware/auth.js`)
- Roles: `customer` (normalizes legacy `"user"`), `technician`, `support`, `admin`.
- Protected routes verify the JWT and re-fetch `Customer` from MongoDB to reject:
  - Deleted accounts (`401 USER_NOT_FOUND`)
  - Revoked JWTs where `verified.tv !== user.tokenVersion` OR `verified.iat < floor(passwordChangedAt / 1000)` (`401 TOKEN_REVOKED`)
  - Blocked/suspended accounts (`403 ACCOUNT_BLOCKED`)
  - Unapproved technicians (`403 TECHNICIAN_UNAPPROVED`)
- On successful password login (`controllers/customerController.js`), legacy bcrypt `$2a$/$2b$` hashes below cost `12` are transparently rehashed at **cost 12**.

### Persistent Login Guard (`utils/loginGuard.js` + `models/LoginAttempt.js`)
- Backed by MongoDB TTL collection `LoginAttempt` (`expiresAt` TTL index) so state survives server restarts and multi-instance deployments.
- Keys failed logins by **both** `pair:<identifier>|<hmac(ip)>` and per-IP `ip:<hmac(ip)>`:
  - Repeated failures from one attacker IP trigger progressive backoff (`1s`, `2s`, `4s`, `8s`, `16s`… then `LOGIN_LOCKOUT_MS` at `MAX_LOGIN_ATTEMPTS`) for that `{ identifier, ip }` pair while a legitimate user on a clean IP can still authenticate.

### Email-Only 6-Digit OTP Verification & Password Reset (`services/otpService.js` + `services/mailer.js`)
Phone-based password reset has been retired (`POST /api/customer/reset-password` returns `410 RESET_CONTRACT_DEPRECATED` when called with legacy `{ phone, newPassword }`).

- **Signup Verification**: `POST /api/customer/register` creates new accounts with `emailVerified: false`, sends a `signup_verify` 6-digit OTP email (valid `10m`), and requires verification before password login (existing accounts without `emailVerified: false` remain grandfathered). Unverified new accounts attempting login receive `403 EMAIL_NOT_VERIFIED` with an OTP resend prompt.
- **Anti-Enumeration & Crypto**: `POST /api/auth/otp/request` (`signup_verify` | `password_reset`) always runs equivalent `crypto.randomInt` + `HMAC-SHA256` hashing work (`OTP_SECRET`) and returns a uniform `200` message (`"If this email can receive a code, we sent one."`) with `{ cooldownSeconds: 60, expiresInSeconds: 600 }`. Public password reset is restricted by `OTP_RESET_ALLOWED_ROLES` (default `customer,technician`; `admin` and `support` are always blocked).
- **Rate Caps & Single Use**:
  - `60s` resend cooldown (`429 OTP_COOLDOWN` with `Retry-After`)
  - `5/hr` per email+purpose (`429 OTP_HOURLY_LIMIT`)
  - `20/hr` per IP (`429 OTP_IP_RATE_LIMITED`)
  - `30` verify attempts per `15m` per IP (`otpVerifyIpLimiter`) and max `5` wrong attempts per token (`crypto.timingSafeEqual` hash check).
- **Reset Token & Security Notice**: Verifying a `password_reset` OTP returns a single-use random `resetToken` (`10m` TTL, stored hashed in `OtpToken`). Submitting `POST /api/customer/reset-password` validates `validateStrongPassword()` (min 8 chars, not common/email/phone), updates password, bumps `tokenVersion`, sets `passwordChangedAt`, deletes `OtpToken` docs, calls `forceLogoutUser()`, logs an audit event, and dispatches a password-changed email notice.
- **Mailer Provider Abstraction (`services/mailer.js`)**: `EMAIL_PROVIDER = "resend" | "brevo" | "smtp"`. HTTPS API providers (`resend` / `brevo`) run via `fetchWithRetry()` (`8s` timeout, 1 retry); SMTP uses `nodemailer` with disabled local file/URL access. If email delivery fails, the just-created `OtpToken` is deleted and the API returns `503 EMAIL_SEND_FAILED`. Missing credentials in `production` return `503 EMAIL_NOT_CONFIGURED` (dev console preview runs only when `NODE_ENV=development`).

---

## 6. Database Layer, Schemas & Indexes

### MongoDB Configuration (`config/db.js`)
- Pool: `minPoolSize: 2`, `maxPoolSize: 20`, `serverSelectionTimeoutMS: 5000`, `socketTimeoutMS: 20000`, `autoIndex: !isProd`.
- Maintenance safety guard: `assertLocalMongoUri(uri, approveOnline)` refuses non-local hosts unless `--i-approve-online` is explicitly provided.

### Collections (10 Models)

1. **`Customer` (`models/customer.js`)**
   - `name`, `email` (`unique`, lowercase), `phone` (normalized to `+91XXXXXXXXXX` via `normalizePhone`, sparse unique index `{ phone: 1 }`), `password`, `role`, `isBlocked`, `isApproved`.
   - Verification & revocation fields: `emailVerified`, `emailVerifiedAt`, `passwordChangedAt`, `tokenVersion`.
   - `technicianProfile`: `skills[]`, `city`, `experienceYears`, `aadhaarNumber` (**schema setter automatically masks to `XXXX-XXXX-1234`**), `panNumber`, `idProofUrl`, `idProofPublicId`, `skillCertificateUrl`, `skillCertificatePublicId`, `documentsVerified`, `verificationNotes`, `availability`.
   - Indexes: `{ phone: 1 }` (unique, sparse), `{ role: 1, isApproved: 1, isBlocked: 1, createdAt: -1 }`, `{ "technicianProfile.city": 1, role: 1 }`, `{ createdAt: -1 }`.
2. **`OtpToken` (`models/OtpToken.js`)**
   - `email`, `purpose` (`signup_verify` | `password_reset`), `codeHash`, `expiresAt`, `attempts`, `maxAttempts: 5`, `consumedAt`, `resendCount`, `resendWindowStart`, `lastSentAt`, `ipHash`, `resetTokenHash`, `resetTokenExpiresAt`, `resetTokenConsumedAt`.
   - Indexes: `{ email: 1, purpose: 1 }` (unique), TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`), `{ ipHash: 1, lastSentAt: -1 }`.
3. **`IdempotencyRecord` (`models/IdempotencyRecord.js`)**
   - `user`, `key`, `requestHash`, `statusCode`, `responseBody`, `expiresAt`.
   - Indexes: `{ user: 1, key: 1 }` (unique), TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`).
4. **`LoginAttempt` (`models/LoginAttempt.js`)**
   - `key` (`unique`), `count`, `nextAllowedAt`, `expiresAt`.
   - Index: TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`).
5. **`Booking` (`models/Booking.js`)**
   - `user`, `service`, `technician`, `serviceName`, `category`, `location`, `address`, `date`, `time`, `price` (derived **exclusively server-side** from active `Service.price`).
   - Payment & verification: `paymentMethod` (`upi | card | cash`), `paymentStatus` (always starts `"pending"`), `paymentVerifiedBy`, `paymentVerifiedAt`, `paymentVerificationMethod` (`none | cash_collected | staff_verified`), `paymentNote`.
   - State & feedback: `status` (`pending | assigned | completed | cancelled`), `technicianAction`, `rating`, `review`, `internalNotes`.
   - Indexes: `{ status: 1, createdAt: -1 }`, `{ status: 1, paymentStatus: 1, paymentVerifiedAt: 1, createdAt: -1 }`, `{ technician: 1, status: 1, createdAt: -1 }`, `{ user: 1, createdAt: -1 }`, `{ date: 1, status: 1 }`, `{ category: 1, createdAt: -1 }`, `{ paymentStatus: 1, createdAt: -1 }`, `{ createdAt: -1 }`.
6. **`Service` (`models/Service.js`)**: `name`, `description`, `price`, `category`, `image`, `imagePublicId`, `etaMinutes`, `isActive`, `isDeleted`, `deletedAt`.
7. **`Product` (`models/product.js`)**: `name`, `description`, `price`, `category`, `stock`, `images[]`, `imagePublicId`, `isFeatured`, `isDeleted`, `deletedAt`.
8. **`Ticket` (`models/Ticket.js`)**: `title`, `description`, `category`, `priority`, `status`, `createdBy`, `assignedTo`, `resolvedBy`, `resolution`, `attachments[]`.
9. **`Notification` (`models/Notification.js`)**: `recipient`, `title`, `message`, `type`, `isRead`, `entity`, `deepLink`, `readAt`, `meta`.
10. **`AuditLog` (`models/AuditLog.js`)**: `actorId`, `actorRole`, `actorName`, `action`, `entity`, `entityId`, `before`, `after`, `meta` (sensitive keys redacted).

---

## 7. Real-Time Architecture & Notifications (`Socket.IO` + DB-First)

### Socket.IO Server (`services/socketServer.js`)
- **Transport**: `["websocket", "polling"]`, `pingInterval: 25000`, `pingTimeout: 20000`, `maxHttpBufferSize: 10KB`.
- **Handshake Security**: Verifies JWT, checks `isJwtRevokedByPasswordChange(verified, user)` (`TOKEN_REVOKED`), and rejects unknown, blocked, or unapproved technician accounts.
- **Session Expiry Auto-Disconnect**: Schedules a `setTimeout` from `verified.exp` so active sockets emit `session:force-logout` and disconnect automatically when the JWT expires.
- **Server-Controlled Rooms**: Clients cannot join arbitrary rooms (`user:<userId>`, `role:admin`, `role:support`).
- **Connection Limits & Force Logout**: Max `5` sockets/user (`session:replaced`), `30 events / 10s` per socket, and `forceLogoutUser(userId)` called on password reset, account block, or technician pause. Supports optional horizontal scaling via `SOCKET_REDIS_URL`.

### Non-Fatal DB-First Dispatch (`services/notify.js`)
- Post-commit notification writes (`Notification.create`), Socket.IO emissions, emails, and SMS webhooks are wrapped so notification/mail failures are logged cleanly and **never fail committed bookings** (`500` prevented).

---

## 8. Media, Cloudinary & Private KYC Document Pipeline

### Public Catalog Images (`POST /api/admin/uploads/image`)
- `admin` only (`uploadLimiter`, max `5MB`), checks extension + MIME (`jpeg`, `jpg`, `png`, `webp`, `avif`) + magic bytes (`verifyImageMagicBytes`).
- Uploads via Cloudinary `upload_stream` (`servigo/services`, `servigo/products`, `servigo/avatars`).
- **Production Policy**: Returns `503 IMAGE_STORAGE_NOT_CONFIGURED` in `production` if Cloudinary env vars are missing; local disk `/uploads` fallback runs only in `development` / `test`.
- **Deletion Policy**: Asset deletion (`deleteFromCloudinaryBestEffort`) runs **only** after successful `PUT`/`DELETE` saves; `productController.getProductById` never deletes assets.

### Private Technician KYC Documents (`POST /api/admin/uploads/document` & `GET /api/admin/providers/:id/document-url`)
- `POST /api/admin/uploads/document` (`admin` only, images + PDF validated via `verifyDocumentMagicBytes`) stores files via Cloudinary **`type: "authenticated"`** (`servigo/private/ids` | `servigo/private/certs`) in production, or gitignored `backend/private_uploads/` in development/test.
- Provider list & detail responses pass through `sanitizeProviderForList()` / `sanitizeUser()`, which mask `aadhaarNumber` (`XXXX-XXXX-1234`), strip raw `idProofUrl` / `skillCertificateUrl` / public IDs, and return boolean flags (`hasIdProof`, `hasSkillCertificate`, `hasDocument`).
- Admins retrieve short-lived (**120s TTL**) signed URLs on demand via `GET /api/admin/providers/:id/document-url?doc=idProof|certificate` (HMAC-SHA256 verified endpoint `/api/admin/providers/:id/document-file` for local/legacy files; audited on access).

---

## 9. Core Business Logic, Payments & Analytics Engine

### Booking Creation, Pricing & Idempotency (`routes/bookingRoutes.js`)
- Requires active, non-deleted `Service` (`isDeleted: { $ne: true }, isActive: true`); `price`, `serviceName`, and `category` always come from the DB `Service` document.
- Supports `Idempotency-Key` header (`<= 128` chars) backed by `IdempotencyRecord`: identical retries replay the original `201` booking; mismatched payload with the same key returns `409 IDEMPOTENCY_CONFLICT`.
- All new bookings initialize with `paymentStatus: "pending"` and `paymentVerificationMethod: "none"`.

### Verified Payment Lifecycle & Transitions (`utils/bookingTransitions.js`, `technicianRoutes.js`, `adminRoutes.js`)
- **State machine**: `pending -> assigned | cancelled`, `assigned -> completed | cancelled | pending`, terminal `completed` / `cancelled`. Atomic `findOneAndUpdate` preconditions prevent race conditions.
- **Cash bookings**: Marked `paymentStatus: "paid"` + `paymentVerificationMethod: "cash_collected"` **only** when the assigned technician completes the job with `cashCollected: true`.
- **UPI / Card bookings**: Verified by `admin` or `support` via `PATCH /api/admin/bookings/:id/payment` (`paymentVerificationMethod: "staff_verified"`, recording `paymentVerifiedBy`, `paymentVerifiedAt`, `paymentNote`, and an `AuditLog` entry).

### Admin Dashboard, Reports & CSV Exports (`services/adminDashboardService.js`)
- **Single-Flight Cache (`inflightDashboard`)**: Concurrent identical dashboard requests share one in-flight aggregation promise before writing the `ADMIN_DASHBOARD_CACHE_TTL_MS` (`45000` ms) cache (`dashboardCache`). Multi-instance deployments require a shared Redis cache.
- **Honest Revenue Definitions**: `$facet` aggregations (`maxTimeMS: 5000`, IST `Asia/Kolkata` daily buckets) report `completedValue` (completed bookings), `collectedVerified` (`paymentStatus: "paid"` with `paymentVerifiedAt != null`), and `markedPaidUnverified` (legacy paid bookings without verification timestamp).
- **CSV Formula Neutralization (`csvCell` in `utils/sanitize.js`)**: Prefixes any cell starting with `=`, `+`, `-`, `@`, tab, or CR (even after leading whitespace) with a single apostrophe `'`, and escapes quotes/newlines across streamed exports.

---

## 10. Complete API Endpoint Inventory

### Health & Public Catalog
| Method | Path | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/`, `/health`, `/api/health` | Public | Liveness probe (`status: "ok"`, uptime) |
| `GET` | `/ready`, `/api/ready` | Public | DB readiness probe (`200 ready` / `503 degraded`) |
| `GET` | `/api/services` | Public | Active, non-deleted services (`?category=`) |
| `POST` | `/api/services/seed` | `admin` | One-time sample service seeding |
| `GET` | `/api/products`, `/api/products/:id` | Public | Non-deleted product listing & detail |

### Authentication, Email OTP & Account
| Method | Path | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public (`authLimiter`) | Legacy email + password login |
| `POST` | `/api/auth/otp/request` | Public (IP + email cooldown/hourly caps) | Request 6-digit Email OTP (`signup_verify` \| `password_reset`); uniform `200` |
| `POST` | `/api/auth/otp/verify` | Public (`otpVerifyIpLimiter`) | Verify 6-digit OTP; issues JWT (signup) or single-use `resetToken` (reset) |
| `POST` | `/api/customer/register` | Public (`authLimiter`) | Register customer (`emailVerified: false`, normalized `+91` phone, sends signup OTP) |
| `POST` | `/api/technician/register` | Public | Disabled (`403 TECHNICIAN_SIGNUP_DISABLED`) |
| `POST` | `/api/customer/login` | Public (`authLimiter`) | Primary email/phone + password login (enforces `emailVerified !== false`, rehashes bcrypt cost 12) |
| `POST` | `/api/customer/reset-password` | Public (`resetLimiter`) | OTP `resetToken` password reset (`410 RESET_CONTRACT_DEPRECATED` for legacy phone payload) |
| `GET` | `/api/customer/me` | Authenticated | Sanitized user + normalized role |
| `GET` | `/api/customer/profile` | Authenticated | **Deprecated** basic `{ userId, role }` check (use `/api/customer/me`) |

### Customer Bookings, Tickets & Notifications
| Method | Path | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/bookings` | Authenticated | Create booking (server pricing, `Idempotency-Key`, starts `paymentStatus: "pending"`) |
| `GET` | `/api/bookings/me` | Authenticated | Customer bookings (legacy array up to 100, or `{ data, page, limit, total, totalPages }` with `?page&limit`) |
| `PATCH` | `/api/bookings/:id/review` | Authenticated | Rate & review own `completed` booking |
| `PATCH` | `/api/bookings/:id/status` | Auth / Staff | Customer cancels own `pending` booking; staff transitions per matrix |
| `POST` | `/api/tickets` | Authenticated | Raise support ticket |
| `GET` | `/api/tickets/my-tickets`, `/api/tickets/:id` | Authenticated | Customer tickets & detail |
| `GET` | `/api/notifications*` | Authenticated | List (`/notifications`, legacy `/notifications/me`), unread count, mark read/all read |

### Technician Portal (`/api/technician/*`)
*All routes require `auth` + `requireRole("technician")`.*
| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/technician/dashboard` | Profile, job counts, assigned & completed bookings |
| `PATCH` | `/api/technician/services` | Update `technicianProfile.skills[]` |
| `PATCH` | `/api/technician/availability` | Update weekly day availability |
| `PATCH` | `/api/technician/bookings/:id/action` | Atomic `accept`, `reject`, or `complete` (supports `cashCollected: true` for cash payments) |

### Admin & Support Desk (`/api/admin/*` & `/api/tickets-admin/*`)
*Staff = `admin` or `support`.*
| Method | Path | Role | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/admin/uploads/image` | `admin` | Public catalog/avatar upload (Cloudinary in prod; local `/uploads` fallback dev-only) |
| `POST` | `/api/admin/uploads/document` | `admin` | Private KYC document upload (`authenticated` Cloudinary or `private_uploads/`) |
| `POST` | `/api/admin/upload` | Staff | **Deprecated** legacy disk uploader |
| `GET` | `/api/admin/analytics` | `admin` | **Deprecated** legacy analytics summary (use `/api/admin/dashboard`) |
| `GET` | `/api/admin/dashboard` | `admin` | Single-flight cached IST metrics, verified vs unverified revenue, heatmap, workload |
| `GET` | `/api/admin/reports/:type` | `admin` | Reports (`revenue`, `bookings`, `quality`, `technicians`) |
| `GET` | `/api/admin/reports/:type/export` | `admin` | Streamed formula-safe CSV export |
| `GET` | `/api/admin/activity`, `/api/admin/audit` | `admin` | Activity feed & paginated `AuditLog` explorer |
| `GET` | `/api/admin/search` | `admin` | Bounded cross-entity search (`searchLimiter`) |
| `GET / POST / PUT / PATCH / DELETE` | `/api/admin/services...` | Staff (`GET`) / `admin` (writes) | Service CRUD, soft delete, `:id/restore`, toggle active |
| `GET / POST / PUT / DELETE / PATCH` | `/api/admin/products...`, `/api/products/*` | `admin` | Paginated products + `:id/restore`; `/api/products/add` marked deprecated |
| `GET` | `/api/admin/bookings` | Staff | Paginated/filtered bookings + live status counts |
| `GET` | `/api/admin/bookings/export` | Staff | Streamed formula-safe CSV export |
| `GET` | `/api/admin/bookings/:id` | Staff | Booking detail + `AuditLog` timeline |
| `PATCH` | `/api/admin/bookings/:id/notes` | Staff | Update `internalNotes` |
| `PATCH` | `/api/admin/bookings/:id/status` | Staff | Atomic transition update + non-fatal notifications |
| `PATCH` | `/api/admin/bookings/:id/payment` | Staff | Verify / mark digital or cash payment (`paymentVerifiedBy`, audited) |
| `PATCH` | `/api/admin/bookings/:id/assign` | Staff | Atomic technician assign/reassign + targeted socket notification |
| `POST` | `/api/admin/bookings/bulk` | Staff | Batch `assign` or `status` (max 50 bookings) |
| `GET` | `/api/admin/providers`, `/api/admin/providers/:id` | Staff / `admin` | Masked providers (`hasIdProof`, `hasSkillCertificate`, `hasDocument`) & 360 detail |
| `GET` | `/api/admin/providers/:id/document-url` | `admin` | Generate 120s short-lived signed URL for private KYC document |
| `GET` | `/api/admin/providers/:id/document-file` | Signed Sig | HMAC-SHA256 verified file stream for private/legacy local docs |
| `POST / PATCH` | `/api/admin/providers`, `/api/admin/providers/:id/approval` | `admin` | Onboard verified tech & approve/pause (`forceLogoutUser` on pause) |
| `GET / PATCH` | `/api/admin/users...`, `/api/admin/staff/support` | Staff / `admin` | User listing, Customer 360, block/unblock (`forceLogoutUser`), create support agent |
| `GET / POST` | `/api/admin/support/*` | Staff | Caller search/profile & phone desk booking |
| `GET / PATCH` | `/api/admin/tickets`, `/api/tickets-admin/*` | Staff | Paginated ticket inbox (`/api/tickets-admin/all` deprecated alias), assign & status update |

---

## 11. Operational Scripts, Configuration & Tests

### Environment Variables (`config/env.js` & `.env.example`)
- **Required**: `MONGO_URI`, `JWT_SECRET` (`>= 16` chars), `OTP_SECRET` (`>= 32` chars required in `production`).
- **Auth & Email OTP**: `OTP_RESET_ALLOWED_ROLES` (`customer,technician`), `EMAIL_PROVIDER` (`resend` | `brevo` | `smtp`), `EMAIL_FROM`, `RESEND_API_KEY`, `BREVO_API_KEY`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`.
- **Network, Limits & Cache**: `PORT`, `NODE_ENV`, `TRUST_PROXY` (`1`), `CORS_ORIGINS`, `CORS_PREVIEW_REGEX` (optional, empty by default), `FRONTEND_URL`, `LOG_LEVEL`, `REQUEST_TIMEOUT_MS` (`25000`), `MAX_LOGIN_ATTEMPTS` (`8`), `LOGIN_LOCKOUT_MS` (`900000`), `RATE_LIMIT_API_MAX`, `RATE_LIMIT_OTP_VERIFY_IP_MAX`, `ADMIN_DASHBOARD_CACHE_TTL_MS` (`45000`).
- **Storage & Scale**: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (required in `production` for uploads), `SMS_WEBHOOK_URL`, `SOCKET_REDIS_URL`.

### Maintenance & Benchmark Scripts (`backend/scripts/`)
Every script checks `assertLocalMongoUri()` and refuses online URIs unless `--i-approve-online` is explicitly passed:
- `npm run indexes` (`scripts/ops/create-indexes.js`): Supports `--dry-run` and syncs schema indexes across all 10 models (`Customer`, `Service`, `Booking`, `Product`, `Ticket`, `Notification`, `AuditLog`, `OtpToken`, `IdempotencyRecord`, `LoginAttempt`).
- `scripts/ops/check-phone-duplicates.js`: Read-only dry-run audit for mixed phone formats and `+91` collisions.
- `scripts/migrations/mask-aadhaar-local.js`: Dry-run by default (`--apply` to update) masking legacy Aadhaar strings to `XXXX-XXXX-1234`.
- `scripts/migrations/migrate-images-to-cloudinary.js`: Dry-run by default (`--apply` to upload legacy local `/uploads` images).
- `npm run test:load` (`scripts/load-smoke.js`): Seeds local `servigo_load_test` and runs `autocannon` benchmarks against `/api/admin/dashboard` and `/api/admin/bookings`.

### Automated Test Suite (`npm test` via Vitest — 4 Files, 26 Tests)
- `tests/admin.api.test.js`: RBAC matrix, `/api/services/seed`, legacy reset deprecation (`410`), Zod/upload/NoSQL guards, transitions & concurrent `409`, soft delete, IST analytics, resilience (`400` JSON, `503` DB down).
- `tests/cloudinary.upload.test.js`: Public CDN upload, dev local fallback, non-admin `403`, magic bytes, size/MIME limits, `publicId` cleanup.
- `tests/socket.notifications.test.js`: Handshake auth, room isolation, anti-join spoofing, offline DB inbox, socket rate limits, `session:force-logout`.
- `tests/refinement.security.test.js`: Email OTP end-to-end (`signup_verify` + `password_reset`), token revocation (`401 TOKEN_REVOKED`), `getProductById` non-deletion, booking payment verification split, private KYC doc signed URLs + Aadhaar masking, persistent `loginGuard` isolation, CORS allowlist, `Idempotency-Key` replay/conflict, CSV formula escaping, `TRUST_PROXY` `X-Forwarded-For` isolation, bcrypt cost-12 upgrade, and `GET /api/bookings/me` pagination.
