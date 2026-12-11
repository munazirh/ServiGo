# ServiGo Backend Hardening & Admin API Changes (`backend-changes.md`)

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
| `session:force-logout` | `user:<blockedUserId>` | Admin blocks user or pauses active technician | `{ reason }` followed by server `socket.disconnect(true)` |
| `notifications:markRead` / `notifications:markAllRead` | Client -> Server | Customer/staff/tech marks notification(s) read over active socket | `{ id }` + callback `ack({ ok })` |

### Hosting & Scaling Notes (`Render` + Optional Redis)
- `backend/render.yaml` deploys as a persistent Node web service, supporting long-lived WebSocket upgrades alongside Express HTTP on the same port.
- Set `CORS_ORIGINS` (comma-separated) in production for exact Vercel/custom frontend origins (`servigo.me`, `www.servigo.me`).
- Single-instance Socket.IO works out of the box with zero extra infrastructure. If scaling to multiple backend replicas later, set `SOCKET_REDIS_URL` and install `@socket.io/redis-adapter` + `redis` to enable cross-instance broadcasting without changing application code.

